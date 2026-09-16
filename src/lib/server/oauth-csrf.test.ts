import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { OAUTH_CSRF_EXEMPT_PATHS, allowCrossSiteOAuthPost } from './oauth-csrf';

const post = (url: string, origin?: string) =>
	new Request(url, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/x-www-form-urlencoded',
			...(origin ? { Origin: origin } : {})
		},
		body: 'grant_type=authorization_code&code=abc'
	});

describe('allowCrossSiteOAuthPost', () => {
	// The bug this file exists to prevent: SvelteKit's CSRF guard runs before
	// hooks.server.ts and 403s every spec-compliant form-encoded token request.
	test('a foreign origin is rewritten on the OAuth endpoints', () => {
		for (const path of OAUTH_CSRF_EXEMPT_PATHS) {
			const out = allowCrossSiteOAuthPost(post(`https://researcher.me${path}`, 'https://claude.ai'));
			assert.equal(out.headers.get('origin'), 'https://researcher.me', `${path} should be exempt`);
		}
	});

	test('a missing origin is filled in — server-side clients send none', () => {
		const out = allowCrossSiteOAuthPost(post('https://researcher.me/oauth/token'));
		assert.equal(out.headers.get('origin'), 'https://researcher.me');
	});

	test('the method and body survive the rewrite', async () => {
		const out = allowCrossSiteOAuthPost(post('https://researcher.me/oauth/token', 'https://claude.ai'));
		assert.equal(out.method, 'POST');
		assert.equal(out.headers.get('content-type'), 'application/x-www-form-urlencoded');
		assert.equal(await out.text(), 'grant_type=authorization_code&code=abc');
	});

	test('a same-origin request is passed through untouched', () => {
		const req = post('https://researcher.me/oauth/token', 'https://researcher.me');
		assert.equal(allowCrossSiteOAuthPost(req), req);
	});

	// Everything below is why this is narrow rather than `csrf.checkOrigin: false`.
	test('cookie-authenticated routes keep their CSRF protection', () => {
		for (const path of ['/api/auth/login', '/api/mail/actions', '/api/apikeys', '/oauth/authorize']) {
			const req = post(`https://researcher.me${path}`, 'https://evil.example');
			assert.equal(allowCrossSiteOAuthPost(req), req, `${path} must stay protected`);
		}
	});

	test('matching is exact, so no neighbouring path is opened', () => {
		for (const path of ['/oauth/tokens', '/oauth/token/extra', '/oauth/registerx']) {
			const req = post(`https://researcher.me${path}`, 'https://evil.example');
			assert.equal(allowCrossSiteOAuthPost(req), req, `${path} must not be exempt`);
		}
	});

	test('only POST is rewritten', () => {
		const req = new Request('https://researcher.me/oauth/token', {
			method: 'GET',
			headers: { Origin: 'https://evil.example' }
		});
		assert.equal(allowCrossSiteOAuthPost(req), req);
	});
});
