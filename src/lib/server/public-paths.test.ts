import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { PRE_SETUP_PATHS, PUBLIC_PREFIXES, isPublicPath } from './public-paths';

describe('isPublicPath', () => {
	test('the apex is public but does not open every path', () => {
		assert.equal(isPublicPath('/'), true);
		// '/' renders its boundary as '//', so it must not match arbitrary paths.
		assert.equal(isPublicPath('/inbox'), false);
	});

	test('public routes and their subtrees are reachable without a session', () => {
		for (const p of ['/login', '/setup', '/privacy', '/terms', '/install.sh']) {
			assert.equal(isPublicPath(p), true, `${p} should be public`);
		}
		assert.equal(isPublicPath('/api/auth/login'), true);
		assert.equal(isPublicPath('/api/auth/pair'), true);
		assert.equal(isPublicPath('/api/webhooks/inbound'), true);
	});

	test('discovery documents are reachable without a session', () => {
		for (const p of [
			'/sitemap.xml',
			'/.well-known/api-catalog',
			'/.well-known/ai-catalog.json',
			'/.well-known/mcp/server-card.json',
			'/.well-known/agent-skills/index.json',
			'/.well-known/agent-card.json',
			'/auth.md'
		]) {
			assert.equal(isPublicPath(p), true, `${p} should be public`);
		}
	});

	// The regression this file exists to prevent.
	test('authenticated areas stay gated', () => {
		const gated = [
			'/inbox',
			'/inbox/123',
			'/settings',
			'/settings/domains',
			'/admin',
			'/admin/users',
			'/compose',
			'/drafts',
			'/sent',
			'/starred',
			'/trash',
			'/mail',
			'/onboarding'
		];
		for (const p of gated) {
			assert.equal(isPublicPath(p), false, `${p} must require a session`);
		}
	});

	test('api routes stay gated apart from the three public namespaces', () => {
		const gated = [
			'/api/messages',
			'/api/domains',
			'/api/domains/select',
			'/api/tokens',
			'/api/admin/users',
			'/api/attachments/1',
			'/api/auth/me',
			'/api/auth/session',
			'/api/auth/pair-codes',
			'/api/auth/complete-setup'
		];
		for (const p of gated) {
			assert.equal(isPublicPath(p), false, `${p} must require a session`);
		}
	});

	test('near-miss prefixes do not leak', () => {
		// The boundary is a full path segment, not a bare string prefix.
		for (const p of [
			'/loginsomething',
			'/setupwizard',
			'/privacywatch',
			'/termsheet',
			'/api/authz',
			'/.well-knownx/secret',
			'/sitemap.xml.bak'
		]) {
			assert.equal(isPublicPath(p), false, `${p} must not match a public prefix`);
		}
	});

	test('every public prefix is an absolute, non-trivial path', () => {
		for (const prefix of PUBLIC_PREFIXES) {
			assert.equal(prefix.startsWith('/'), true, `${prefix} must be absolute`);
			if (prefix !== '/') {
				assert.ok(prefix.length > 3, `${prefix} is short enough to catch unrelated routes`);
			}
		}
	});

	test('pre-setup paths are all public', () => {
		for (const p of PRE_SETUP_PATHS) {
			assert.equal(isPublicPath(p), true, `${p} should be public`);
		}
	});
});
