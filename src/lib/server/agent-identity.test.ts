import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
	approveClaim,
	declineClaim,
	findAttempt,
	randomUserCode,
	registerAnonymous,
	signAssertion,
	startClaim,
	verifyAssertion
} from './agent-identity';
import { getUserByOAuthToken, revokeClientForUser } from './oauth';
import { createTestDb, insertTestUser } from './test-db';
import { POST as postToken } from '../../routes/oauth/token/+server';
import { POST as postIdentity } from '../../routes/agent/identity/+server';
import { POST as postClaim } from '../../routes/agent/identity/claim/+server';

const origin = 'https://researcher.me';
const secret = 's'.repeat(40);
const user = { id: 'user-1', email: 'user-1@example.com' };

function setup() {
	const { db, sqlite } = createTestDb();
	insertTestUser(sqlite);
	const platform = { env: { DB: db, ENCRYPTION_KEY: secret } };
	return { db, sqlite, platform };
}

function tokenCall(platform: unknown, params: Record<string, string>) {
	return postToken({
		request: new Request(`${origin}/oauth/token`, {
			method: 'POST',
			headers: { 'content-type': 'application/x-www-form-urlencoded' },
			body: new URLSearchParams(params)
		}),
		platform,
		url: new URL(`${origin}/oauth/token`),
		getClientAddress: () => '203.0.113.7'
	} as never);
}

function jsonCall(handler: typeof postIdentity, path: string, platform: unknown, body: unknown) {
	return handler({
		request: new Request(`${origin}${path}`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body)
		}),
		platform,
		url: new URL(`${origin}${path}`),
		getClientAddress: () => '203.0.113.7'
	} as never);
}

const CLAIM = 'urn:workos:agent-auth:grant-type:claim';
const BEARER = 'urn:ietf:params:oauth:grant-type:jwt-bearer';

describe('agent identities', () => {
	test('user codes are six digits', () => {
		for (let i = 0; i < 50; i++) assert.match(randomUserCode(), /^\d{6}$/);
	});

	test('assertions verify only with the right key, origin and expiry', async () => {
		const now = Math.floor(Date.now() / 1000);
		const claims = { iss: origin, aud: origin, sub: 'reg_x', iat: now, exp: now + 60, registration_type: 'anonymous' as const };
		const token = await signAssertion(secret, claims);
		assert.equal((await verifyAssertion(secret, origin, token))?.sub, 'reg_x');
		assert.equal(await verifyAssertion('t'.repeat(40), origin, token), null);
		assert.equal(await verifyAssertion(secret, 'https://evil.example', token), null);
		const old = await signAssertion(secret, { ...claims, exp: now - 1 });
		assert.equal(await verifyAssertion(secret, origin, old), null);
		const [h, , s] = token.split('.');
		const forged = `${h}.${Buffer.from(JSON.stringify({ ...claims, sub: 'reg_y' })).toString('base64url')}.${s}`;
		assert.equal(await verifyAssertion(secret, origin, forged), null);
	});

	test('register, claim, approve and redeem end to end through the routes', async () => {
		const { db, platform } = setup();

		const registered = await (await jsonCall(postIdentity, '/agent/identity', platform, { type: 'anonymous' })).json();
		assert.equal(registered.registration_type, 'anonymous');
		assert.deepEqual(registered.pre_claim_scopes, []);
		assert.match(registered.claim_token, /^clm_/);

		// Before a claim the assertion buys nothing.
		const early = await tokenCall(platform, { grant_type: BEARER, assertion: registered.identity_assertion });
		assert.equal(early.status, 400);
		assert.equal((await early.json()).error, 'invalid_grant');

		const started = await (
			await jsonCall(postClaim, '/agent/identity/claim', platform, {
				claim_token: registered.claim_token,
				email: user.email
			})
		).json();
		assert.equal(started.status, 'initiated');
		const { user_code: userCode, verification_uri: verificationUri } = started.claim_attempt;
		const attemptId = new URL(verificationUri).searchParams.get('attempt')!;

		const pending = await tokenCall(platform, { grant_type: CLAIM, claim_token: registered.claim_token });
		assert.equal((await pending.json()).error, 'authorization_pending');
		const tooSoon = await tokenCall(platform, { grant_type: CLAIM, claim_token: registered.claim_token });
		assert.equal((await tooSoon.json()).error, 'slow_down');

		assert.deepEqual(await approveClaim(db, { attemptId, userCode, user, scope: ['mail:read'] }), { ok: true });

		const tokens = await (await tokenCall(platform, { grant_type: CLAIM, claim_token: registered.claim_token })).json();
		assert.equal(tokens.scope, 'mail:read');
		const auth = await getUserByOAuthToken(db, tokens.access_token);
		assert.equal(auth?.user.id, user.id);
		assert.equal(auth?.clientId, registered.registration_id);

		// One redemption only.
		const again = await tokenCall(platform, { grant_type: CLAIM, claim_token: registered.claim_token });
		assert.equal((await again.json()).error, 'invalid_grant');

		// The claimed assertion mints fresh tokens, narrowing but never widening scope.
		const fresh = await tokenCall(platform, { grant_type: BEARER, assertion: tokens.identity_assertion });
		assert.equal(fresh.status, 200);
		const wider = await tokenCall(platform, {
			grant_type: BEARER,
			assertion: tokens.identity_assertion,
			scope: 'mail:read mail:send'
		});
		assert.equal((await wider.json()).error, 'invalid_scope');
		// The pre-claim assertion stays useless.
		const stale = await tokenCall(platform, { grant_type: BEARER, assertion: registered.identity_assertion });
		assert.equal((await stale.json()).error, 'invalid_grant');

		// Refresh works with the registration id as client_id.
		const refreshed = await tokenCall(platform, {
			grant_type: 'refresh_token',
			refresh_token: tokens.refresh_token,
			client_id: registered.registration_id
		});
		assert.equal(refreshed.status, 200);

		// Disconnecting in Settings kills tokens and the assertion.
		await revokeClientForUser(db, user.id, registered.registration_id);
		assert.equal(await getUserByOAuthToken(db, tokens.access_token), null);
		const after = await tokenCall(platform, { grant_type: BEARER, assertion: tokens.identity_assertion });
		assert.equal((await after.json()).error, 'invalid_grant');
	});

	test('only the named account, with the right code, can approve; five misses lock the attempt', async () => {
		const { db, sqlite } = setup();
		insertTestUser(sqlite, 'user-2');
		const reg = await registerAnonymous(db, origin, secret);
		const started = await startClaim(db, origin, { claimToken: reg.claim_token, email: user.email });
		const attemptId = started.claim_attempt_id;
		const code = started.claim_attempt.user_code;

		const other = { id: 'user-2', email: 'user-2@example.com' };
		assert.deepEqual(await approveClaim(db, { attemptId, userCode: code, user: other, scope: ['mail:read'] }), {
			ok: false,
			reason: 'wrong_account'
		});

		const wrong = code === '000000' ? '111111' : '000000';
		for (let i = 1; i < 5; i++) {
			assert.equal((await approveClaim(db, { attemptId, userCode: wrong, user, scope: ['mail:read'] })).ok, false);
		}
		assert.deepEqual(await approveClaim(db, { attemptId, userCode: wrong, user, scope: ['mail:read'] }), {
			ok: false,
			reason: 'locked'
		});
		assert.equal(await findAttempt(db, attemptId), null);
		assert.deepEqual(await approveClaim(db, { attemptId, userCode: code, user, scope: ['mail:read'] }), {
			ok: false,
			reason: 'gone'
		});
	});

	test('a new attempt invalidates the old link, and declining denies the poll', async () => {
		const { db, platform } = setup();
		const reg = await registerAnonymous(db, origin, secret);
		const first = await startClaim(db, origin, { claimToken: reg.claim_token, email: user.email });
		const second = await startClaim(db, origin, { claimToken: reg.claim_token, email: user.email });
		assert.equal(await findAttempt(db, first.claim_attempt_id), null);
		assert.ok(await findAttempt(db, second.claim_attempt_id));

		await declineClaim(db, second.claim_attempt_id, user.email);
		const denied = await tokenCall(platform, { grant_type: CLAIM, claim_token: reg.claim_token });
		assert.equal((await denied.json()).error, 'access_denied');
	});

	test('unknown claim tokens and missing configuration fail cleanly', async () => {
		const { db, platform } = setup();
		const unknown = await tokenCall(platform, { grant_type: CLAIM, claim_token: 'clm_nope' });
		assert.equal((await unknown.json()).error, 'expired_token');

		const bad = await jsonCall(postClaim, '/agent/identity/claim', platform, { claim_token: 'clm_nope', email: user.email });
		assert.equal(bad.status, 400);
		assert.equal((await bad.json()).error, 'invalid_claim_token');

		const off = await jsonCall(postIdentity, '/agent/identity', { env: { DB: db } }, { type: 'anonymous' });
		assert.equal(off.status, 503);
		assert.equal((await off.json()).error, 'anonymous_not_enabled');

		const other = await jsonCall(postIdentity, '/agent/identity', platform, { type: 'service_auth' });
		assert.equal(other.status, 400);
	});
});
