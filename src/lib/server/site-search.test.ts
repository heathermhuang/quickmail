import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { searchMarkdown, searchSite, siteSections } from './site-search';
import { GET } from '../../routes/.well-known/search/+server';

const origin = 'https://researcher.me';

describe('site search', () => {
	test('indexes every public document, with real section titles and no front matter', () => {
		const sections = siteSections(origin);
		const urls = new Set(sections.map((s) => s.url));
		for (const path of ['/', '/privacy', '/terms', '/auth.md', '/.well-known/agent-skills/quickinbox-mail/SKILL.md']) {
			assert.ok(urls.has(`${origin}${path}`), `${path} not indexed`);
		}
		const privacy = sections.filter((s) => s.url === `${origin}/privacy`);
		assert.ok(privacy.some((s) => s.title === 'Who we are'));
		assert.ok(!privacy.some((s) => s.title === 'Contents'));
		const fromHtml = sections.filter((s) => s.url.endsWith('/privacy') || s.url.endsWith('/terms'));
		assert.ok(fromHtml.every((s) => !/<\/?[a-z]+[ >]/i.test(s.text)), 'HTML tags leaked');
		assert.ok(!sections.some((s) => s.text.includes('agent:\n  instructions')), 'front matter indexed');
	});

	test('ranks the section that answers the query first, scored relative to the best', () => {
		const hits = searchSite(origin, 'who operates Researcher.Me');
		assert.equal(hits[0].score, 1);
		assert.ok(hits.some((hit) => hit.title === 'Who we are' && hit.score === 1), 'stemmed match ranks top');
		assert.ok(hits.every((hit) => hit.score > 0 && hit.score <= 1));

		const claim = searchSite(origin, 'claim_token');
		assert.equal(claim[0].url, `${origin}/auth.md`);
	});

	test('answers in Markdown, with a 400 for an empty query and a plain miss', () => {
		const found = searchMarkdown(origin, 'claim ceremony');
		assert.equal(found.status, 200);
		assert.ok(found.body.startsWith('# Search results for: "claim ceremony"'));
		assert.match(found.body, /^## https:\/\/researcher\.me\/auth\.md \(score: 1\.000\)$/m);

		assert.equal(searchMarkdown(origin, '   ').status, 400);
		const miss = searchMarkdown(origin, 'zzqxjv');
		assert.equal(miss.status, 200);
		assert.match(miss.body, /No matching content/);
	});

	test('the route serves Markdown with CORS', async () => {
		const response = await GET({ url: new URL(`${origin}/.well-known/search?q=about`) } as never);
		assert.equal(response.status, 200);
		assert.equal(response.headers.get('content-type'), 'text/markdown; charset=utf-8');
		assert.equal(response.headers.get('access-control-allow-origin'), '*');
	});

	test('the HTML head and Markdown front matter advertise the same endpoint', () => {
		const html = readFileSync(new URL('../../routes/landing.html', import.meta.url), 'utf8');
		const markdown = readFileSync(new URL('../../routes/landing.md', import.meta.url), 'utf8');
		const endpoint = `${origin}/.well-known/search?q={query}`;
		assert.ok(html.includes(`<meta name="agent:endpoint" content="${endpoint}">`));
		assert.ok(html.includes('<meta name="agent:instructions"'));
		assert.ok(markdown.startsWith('---\nagent:\n'));
		assert.ok(markdown.includes(`  endpoint: "${endpoint}"`));
	});
});
