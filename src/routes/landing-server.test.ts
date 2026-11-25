import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { GET } from './+server';

const get = (user: object | null) =>
	(GET as unknown as (e: { locals: { user: object | null } }) => Promise<Response>)({
		locals: { user }
	});

describe('GET /', () => {
	test('logged-out visitors get the landing page with Sign in links', async () => {
		const res = await get(null);
		assert.equal(res.status, 200);
		const html = await res.text();
		assert.ok(html.includes('href="/login">Sign in</a>'));
		assert.ok(!html.includes('Open inbox'));
	});

	test('signed-in users also get the landing page, linking to their inbox', async () => {
		const res = await get({ id: 'u1' });
		assert.equal(res.status, 200);
		const html = await res.text();
		assert.ok(!html.includes('href="/login"'));
		assert.ok(html.includes('href="/inbox">Open inbox</a>'));
	});

	test('the signed-in variant is never cached where a logged-out visitor could get it', async () => {
		const signedIn = await get({ id: 'u1' });
		assert.equal(signedIn.headers.get('cache-control'), 'private, no-store');
		const loggedOut = await get(null);
		assert.equal(loggedOut.headers.get('vary'), 'cookie');
		// A browser must ask again before reusing it, or someone who signs in
		// keeps seeing the copy with "Sign in" links.
		assert.equal(loggedOut.headers.get('cache-control'), 'no-cache');
	});
});
