import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { GET } from './+server';

const get = (user: object | null, accept = 'text/html') =>
	(
		GET as unknown as (e: {
			locals: { user: object | null };
			request: Request;
		}) => Promise<Response>
	)({
		locals: { user },
		request: new Request('https://researcher.me/', { headers: { accept } })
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
		assert.equal(loggedOut.headers.get('vary'), 'cookie, accept');
		// A browser must ask again before reusing it, or someone who signs in
		// keeps seeing the copy with "Sign in" links.
		assert.equal(loggedOut.headers.get('cache-control'), 'no-cache');
	});

	test('the homepage advertises its discovery documents in a Link header', async () => {
		const res = await get(null);
		const link = res.headers.get('link') ?? '';
		assert.ok(link.includes('</.well-known/api-catalog>; rel="api-catalog"'));
	});

	test('Accept: text/markdown returns the markdown landing page', async () => {
		const res = await get(null, 'text/markdown');
		assert.equal(res.status, 200);
		assert.equal(res.headers.get('content-type'), 'text/markdown; charset=utf-8');
		const md = await res.text();
		// Front matter advertises site search (Search for Agents), then the document.
		assert.ok(md.startsWith('---\nagent:\n'));
		assert.ok(md.replace(/^---\n[\s\S]*?\n---\n\n/, '').startsWith('# Researcher.Me'));
		assert.ok(md.includes('Three ways a phone gets managed'));
	});

	test('browsers that do not ask for markdown still get HTML', async () => {
		const res = await get(null, 'text/html,application/xhtml+xml,*/*;q=0.8');
		assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8');
	});

	test('the markdown page keeps every section heading of the HTML page', () => {
		const dir = new URL('.', import.meta.url);
		const html = readFileSync(new URL('landing.html', dir), 'utf8');
		const md = readFileSync(new URL('landing.md', dir), 'utf8');
		const headings = [...html.matchAll(/<h2>(.*?)<\/h2>/g)].map((m) =>
			m[1].replace(/<br>/g, ' ').replace(/<[^>]+>/g, '').trim()
		);
		assert.ok(headings.length >= 3);
		for (const heading of headings) {
			assert.ok(md.includes(heading), `landing.md is missing the heading "${heading}"`);
		}
	});
});
