import type { D1Database } from '@cloudflare/workers-types';
import { hashToken } from './crypto';
import { issueGrant, mcpResourceUri, normalizeScope, OAUTH_SCOPES, OAuthError, parseStoredScope, type OAuthScope, type TokenResponse } from './oauth';
import { configuredEncryptionKey } from './secret-box';

/**
 * Anonymous agent identities and the claim ceremony from auth.md
 * (workos.com/auth-md). Only the `anonymous` registration type is supported:
 * there is no trust in outside agent providers.
 *
 * 1. POST /agent/identity → registration id, claim token, identity assertion.
 *    The identity has no access to anything.
 * 2. POST /agent/identity/claim {claim_token, email} → a verification URL and a
 *    6-digit code for the agent to show the mailbox owner.
 * 3. The owner signs in as that email, types the code and picks scopes.
 * 4. The agent polls the token endpoint with the claim grant and, once
 *    approved, gets ordinary OAuth tokens plus a claimed identity assertion it
 *    can later exchange with the JWT-bearer grant.
 */

export const CLAIM_GRANT = 'urn:workos:agent-auth:grant-type:claim';
export const JWT_BEARER_GRANT = 'urn:ietf:params:oauth:grant-type:jwt-bearer';

export const CLAIM_WINDOW_MS = 24 * 60 * 60 * 1000;
export const ATTEMPT_TTL_MS = 10 * 60 * 1000;
export const POLL_INTERVAL_S = 5;
export const MAX_CODE_FAILURES = 5;
/** A claimed identity's assertion lives as long as a refresh token. */
export const CLAIMED_ASSERTION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const CLAIM_TOKEN_PREFIX = 'clm_';
const MAX_TOKEN_LENGTH = 512;

// ---- Small helpers ----------------------------------------------------------

function base64Url(bytes: Uint8Array): string {
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
	const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
	return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

function randomId(prefix: string, bytes = 16): string {
	return `${prefix}${base64Url(crypto.getRandomValues(new Uint8Array(bytes)))}`;
}

/** Six digits from a CSPRNG, without modulo bias. */
export function randomUserCode(): string {
	const limit = Math.floor(0x1_0000_0000 / 1_000_000) * 1_000_000;
	for (;;) {
		const [value] = crypto.getRandomValues(new Uint32Array(1));
		if (value < limit) return String(value % 1_000_000).padStart(6, '0');
	}
}

const iso = (ms: number) => new Date(ms).toISOString();

// ---- Identity assertion (HS256 JWT) -----------------------------------------

/**
 * Assertions are signed with a key derived from ENCRYPTION_KEY, so nothing in
 * the database is enough to mint one. Only this server verifies them.
 */
async function assertionKey(secret: string): Promise<CryptoKey> {
	const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'HKDF', false, ['deriveKey']);
	return crypto.subtle.deriveKey(
		{
			name: 'HKDF',
			hash: 'SHA-256',
			salt: new Uint8Array(0),
			info: new TextEncoder().encode('quickinbox agent identity assertion v1')
		},
		base,
		{ name: 'HMAC', hash: 'SHA-256', length: 256 },
		false,
		['sign', 'verify']
	);
}

export type AssertionClaims = {
	iss: string;
	aud: string;
	sub: string;
	iat: number;
	exp: number;
	registration_type: 'anonymous';
	email?: string;
	scope?: string;
};

export async function signAssertion(secret: string, claims: AssertionClaims): Promise<string> {
	const encode = (value: unknown) => base64Url(new TextEncoder().encode(JSON.stringify(value)));
	const body = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(claims)}`;
	const signature = await crypto.subtle.sign('HMAC', await assertionKey(secret), new TextEncoder().encode(body));
	return `${body}.${base64Url(new Uint8Array(signature))}`;
}

/** Returns the claims of a valid, unexpired assertion for this origin, or null. */
export async function verifyAssertion(secret: string, origin: string, token: string): Promise<AssertionClaims | null> {
	if (token.length > 4096) return null;
	const parts = token.split('.');
	if (parts.length !== 3) return null;
	try {
		const header = JSON.parse(new TextDecoder().decode(fromBase64Url(parts[0])));
		if (header.alg !== 'HS256') return null;
		const valid = await crypto.subtle.verify(
			'HMAC',
			await assertionKey(secret),
			fromBase64Url(parts[2]),
			new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
		);
		if (!valid) return null;
		const claims = JSON.parse(new TextDecoder().decode(fromBase64Url(parts[1]))) as AssertionClaims;
		if (claims.iss !== origin || claims.aud !== origin || typeof claims.sub !== 'string') return null;
		if (typeof claims.exp !== 'number' || claims.exp * 1000 <= Date.now()) return null;
		return claims;
	} catch {
		return null;
	}
}

export function agentSecret(env: { ENCRYPTION_KEY?: string } | undefined): string | null {
	return configuredEncryptionKey(env?.ENCRYPTION_KEY) ?? null;
}

// ---- Rows -------------------------------------------------------------------

type IdentityRow = {
	id: string;
	claim_expires_at: string;
	email: string | null;
	attempt_id: string | null;
	user_code_hash: string | null;
	attempt_expires_at: string | null;
	attempt_failures: number;
	last_polled_at: string | null;
	user_id: string | null;
	scope: string | null;
	claimed_at: string | null;
	redeemed_at: string | null;
	revoked_at: string | null;
};

const COLUMNS = `id, claim_expires_at, email, attempt_id, user_code_hash, attempt_expires_at, attempt_failures,
	last_polled_at, user_id, scope, claimed_at, redeemed_at, revoked_at`;

async function findByClaimToken(db: D1Database, claimToken: string): Promise<IdentityRow | null> {
	if (!claimToken.startsWith(CLAIM_TOKEN_PREFIX) || claimToken.length > MAX_TOKEN_LENGTH) return null;
	return db
		.prepare(`SELECT ${COLUMNS} FROM agent_identities WHERE claim_token_hash = ?`)
		.bind(await hashToken(claimToken))
		.first<IdentityRow>();
}

const expired = (at: string | null, now = Date.now()) => !at || Date.parse(at) <= now;

// ---- 1. Register ------------------------------------------------------------

export async function registerAnonymous(db: D1Database, origin: string, secret: string) {
	const now = Date.now();
	// Unclaimed identities past their window are worthless.
	await db
		.prepare('DELETE FROM agent_identities WHERE claimed_at IS NULL AND datetime(claim_expires_at) <= datetime(?)')
		.bind(iso(now))
		.run();

	const id = randomId('reg_');
	const claimToken = randomId(CLAIM_TOKEN_PREFIX, 32);
	const claimExpires = now + CLAIM_WINDOW_MS;
	await db
		.prepare('INSERT INTO agent_identities (id, claim_token_hash, claim_expires_at, created_at) VALUES (?, ?, ?, ?)')
		.bind(id, await hashToken(claimToken), iso(claimExpires), iso(now))
		.run();

	const assertion = await signAssertion(secret, {
		iss: origin,
		aud: origin,
		sub: id,
		iat: Math.floor(now / 1000),
		exp: Math.floor(claimExpires / 1000),
		registration_type: 'anonymous'
	});
	return {
		registration_id: id,
		registration_type: 'anonymous' as const,
		identity_assertion: assertion,
		assertion_expires: iso(claimExpires),
		pre_claim_scopes: [] as string[],
		claim_url: `${origin}/agent/identity/claim`,
		claim_token: claimToken,
		claim_token_expires: iso(claimExpires),
		post_claim_scopes: [...OAUTH_SCOPES]
	};
}

// ---- 2. Start a claim -------------------------------------------------------

export class AgentAuthError extends Error {
	constructor(
		readonly code: string,
		message: string,
		readonly status = 400
	) {
		super(message);
	}
	toJSON() {
		return { error: this.code, error_description: this.message };
	}
}

const EMAIL_PATTERN = /^[^\s@]{1,64}@[^\s@]{1,255}$/;

/**
 * Mint a claim attempt bound to `email`. Repeating the call replaces the
 * previous attempt, whose link and code stop working. Whether the email has
 * an account here is never revealed.
 */
export async function startClaim(db: D1Database, origin: string, input: { claimToken: string; email: string }) {
	const row = await findByClaimToken(db, input.claimToken);
	const now = Date.now();
	if (!row || row.revoked_at) throw new AgentAuthError('invalid_claim_token', 'Unknown or revoked claim token');
	if (row.claimed_at) throw new AgentAuthError('claimed_or_in_flight', 'This identity has already been claimed', 409);
	if (expired(row.claim_expires_at, now)) throw new AgentAuthError('claim_expired', 'The claim window has closed; register again', 410);

	const email = input.email.trim();
	if (!EMAIL_PATTERN.test(email)) throw new AgentAuthError('invalid_request', 'email is required');

	const attemptId = randomId('cla_');
	const userCode = randomUserCode();
	const attemptExpires = Math.min(now + ATTEMPT_TTL_MS, Date.parse(row.claim_expires_at));
	const updated = await db
		.prepare(
			`UPDATE agent_identities
			 SET email = ?, attempt_id = ?, user_code_hash = ?, attempt_expires_at = ?, attempt_failures = 0, last_polled_at = NULL
			 WHERE id = ? AND claimed_at IS NULL AND revoked_at IS NULL`
		)
		.bind(email, attemptId, await hashToken(userCode), iso(attemptExpires), row.id)
		.run();
	if ((updated.meta.changes ?? 0) === 0) {
		throw new AgentAuthError('claimed_or_in_flight', 'This identity has already been claimed', 409);
	}

	return {
		registration_id: row.id,
		claim_attempt_id: attemptId,
		status: 'initiated' as const,
		expires_at: row.claim_expires_at,
		claim_attempt: {
			user_code: userCode,
			expires_in: Math.floor((attemptExpires - now) / 1000),
			verification_uri: `${origin}/agent/claim?attempt=${attemptId}`,
			interval: POLL_INTERVAL_S
		}
	};
}

// ---- 3. The owner approves or declines --------------------------------------

export type ClaimAttemptView = { registrationId: string; email: string; expiresAt: string };

/** A live, unclaimed attempt, for the claim page. */
export async function findAttempt(db: D1Database, attemptId: string): Promise<ClaimAttemptView | null> {
	if (!attemptId.startsWith('cla_') || attemptId.length > 64) return null;
	const row = await db
		.prepare(`SELECT ${COLUMNS} FROM agent_identities WHERE attempt_id = ?`)
		.bind(attemptId)
		.first<IdentityRow>();
	if (!row || !row.email || row.claimed_at || row.revoked_at) return null;
	if (expired(row.attempt_expires_at) || row.attempt_failures >= MAX_CODE_FAILURES) return null;
	return { registrationId: row.id, email: row.email, expiresAt: row.attempt_expires_at! };
}

export type ApproveResult = { ok: true } | { ok: false; reason: 'gone' | 'wrong_account' | 'wrong_code' | 'locked' };

export async function approveClaim(
	db: D1Database,
	input: { attemptId: string; userCode: string; user: { id: string; email: string }; scope: OAuthScope[] }
): Promise<ApproveResult> {
	const attempt = await findAttempt(db, input.attemptId);
	if (!attempt) return { ok: false, reason: 'gone' };
	if (attempt.email.toLowerCase() !== input.user.email.toLowerCase()) return { ok: false, reason: 'wrong_account' };

	const code = input.userCode.replace(/\s/g, '');
	const row = await db
		.prepare('SELECT user_code_hash FROM agent_identities WHERE attempt_id = ?')
		.bind(input.attemptId)
		.first<{ user_code_hash: string | null }>();
	if (!/^\d{6}$/.test(code) || !row?.user_code_hash || (await hashToken(code)) !== row.user_code_hash) {
		const failed = await db
			.prepare(
				`UPDATE agent_identities SET attempt_failures = attempt_failures + 1
				 WHERE attempt_id = ? RETURNING attempt_failures`
			)
			.bind(input.attemptId)
			.first<{ attempt_failures: number }>();
		return { ok: false, reason: (failed?.attempt_failures ?? MAX_CODE_FAILURES) >= MAX_CODE_FAILURES ? 'locked' : 'wrong_code' };
	}

	const now = iso(Date.now());
	const claimed = await db
		.prepare(
			`UPDATE agent_identities SET user_id = ?, scope = ?, claimed_at = ?, user_code_hash = NULL
			 WHERE attempt_id = ? AND claimed_at IS NULL AND revoked_at IS NULL
			   AND attempt_failures < ? AND datetime(attempt_expires_at) > datetime(?)`
		)
		.bind(input.user.id, input.scope.join(' '), now, input.attemptId, MAX_CODE_FAILURES, now)
		.run();
	return (claimed.meta.changes ?? 0) > 0 ? { ok: true } : { ok: false, reason: 'gone' };
}

/** The owner declined: the agent's next poll gets access_denied. */
export async function declineClaim(db: D1Database, attemptId: string, userEmail: string): Promise<void> {
	await db
		.prepare(
			`UPDATE agent_identities SET revoked_at = ?
			 WHERE attempt_id = ? AND email = ? AND claimed_at IS NULL AND revoked_at IS NULL`
		)
		.bind(iso(Date.now()), attemptId, userEmail)
		.run();
}

// ---- 4. Token endpoint grants -----------------------------------------------

export type AgentTokenResponse = TokenResponse & { identity_assertion: string; assertion_expires: string };

async function claimedAssertion(secret: string, origin: string, row: { id: string; email: string; scope: string }) {
	const now = Date.now();
	const expires = now + CLAIMED_ASSERTION_TTL_MS;
	return {
		identity_assertion: await signAssertion(secret, {
			iss: origin,
			aud: origin,
			sub: row.id,
			iat: Math.floor(now / 1000),
			exp: Math.floor(expires / 1000),
			registration_type: 'anonymous',
			email: row.email,
			scope: row.scope
		}),
		assertion_expires: iso(expires)
	};
}

/** `grant_type=urn:workos:agent-auth:grant-type:claim`: poll until the owner decides. */
export async function redeemClaim(
	db: D1Database,
	origin: string,
	secret: string,
	claimToken: string
): Promise<AgentTokenResponse> {
	const row = await findByClaimToken(db, claimToken);
	const now = Date.now();
	if (!row) throw new OAuthError('expired_token', 'Unknown claim token; register again');
	if (row.revoked_at) throw new OAuthError('access_denied', 'The mailbox owner declined this agent');

	if (!row.claimed_at) {
		if (expired(row.claim_expires_at, now)) throw new OAuthError('expired_token', 'The claim window has closed; register again');
		if (!row.attempt_id || expired(row.attempt_expires_at, now) || row.attempt_failures >= MAX_CODE_FAILURES) {
			throw new OAuthError('expired_token', 'No live claim attempt; call the claim endpoint again');
		}
		if (row.last_polled_at && now - Date.parse(row.last_polled_at) < POLL_INTERVAL_S * 1000) {
			throw new OAuthError('slow_down', `Poll at most every ${POLL_INTERVAL_S} seconds`);
		}
		await db.prepare('UPDATE agent_identities SET last_polled_at = ? WHERE id = ?').bind(iso(now), row.id).run();
		throw new OAuthError('authorization_pending', 'Waiting for the mailbox owner to approve');
	}

	const redeemed = await db
		.prepare('UPDATE agent_identities SET redeemed_at = ? WHERE id = ? AND redeemed_at IS NULL AND revoked_at IS NULL')
		.bind(iso(now), row.id)
		.run();
	if ((redeemed.meta.changes ?? 0) === 0) {
		throw new OAuthError('invalid_grant', 'This claim token was already exchanged');
	}

	const tokens = await issueGrant(db, {
		clientId: row.id,
		userId: row.user_id!,
		scope: parseStoredScope(row.scope ?? ''),
		resource: mcpResourceUri(origin)
	});
	return { ...tokens, ...(await claimedAssertion(secret, origin, { id: row.id, email: row.email!, scope: row.scope ?? '' })) };
}

/** `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer` with a claimed identity assertion. */
export async function exchangeAssertion(
	db: D1Database,
	origin: string,
	secret: string,
	assertion: string,
	requestedScope?: string | null
): Promise<TokenResponse> {
	const claims = await verifyAssertion(secret, origin, assertion);
	if (!claims) throw new OAuthError('invalid_grant', 'Identity assertion is invalid or expired');
	const row = await db
		.prepare(`SELECT ${COLUMNS} FROM agent_identities WHERE id = ?`)
		.bind(claims.sub)
		.first<IdentityRow>();
	if (!row || row.revoked_at) throw new OAuthError('invalid_grant', 'This agent identity was revoked');
	if (!row.claimed_at || !row.user_id || !claims.email) {
		throw new OAuthError('invalid_grant', 'This identity has not been claimed; it has no access yet');
	}

	const granted = parseStoredScope(row.scope ?? '');
	let scope = granted;
	if (requestedScope) {
		const requested = normalizeScope(requestedScope);
		if (requested.some((entry) => !granted.includes(entry))) {
			throw new OAuthError('invalid_scope', 'Only the scopes the owner approved can be requested');
		}
		scope = requested;
	}
	return issueGrant(db, { clientId: row.id, userId: row.user_id, scope, resource: mcpResourceUri(origin) });
}
