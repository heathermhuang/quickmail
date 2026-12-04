import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, test } from 'node:test';
import {
	agentSkillsIndex,
	aiCatalog,
	apiCatalog,
	mcpServerCard,
	sitemapXml,
	skillMarkdown
} from './discovery';

const origin = 'https://researcher.me';

describe('discovery documents', () => {
	test('the sitemap lists every public page as an absolute URL', () => {
		const xml = sitemapXml(origin);
		assert.ok(xml.startsWith('<?xml'));
		for (const path of ['/', '/privacy', '/terms']) {
			assert.ok(xml.includes(`<loc>${origin}${path}</loc>`), `${path} missing`);
		}
	});

	test('the API catalog is a linkset whose entries carry an anchor and documentation', () => {
		const { linkset } = apiCatalog(origin);
		assert.ok(linkset.length >= 1);
		for (const entry of linkset) {
			assert.ok(entry.anchor.startsWith(origin));
			assert.ok(entry['service-doc'][0].href.startsWith('https://'));
		}
	});

	test('the MCP server card names the server and its endpoint', () => {
		const card = mcpServerCard(origin);
		assert.equal(card.serverInfo.name, 'quickinbox');
		assert.match(card.serverInfo.version, /^\d+\.\d+\.\d+$/);
		assert.equal(card.transport.endpoint, `${origin}/mcp`);
		assert.equal(card.url, `${origin}/mcp`);
	});

	test('the skills index digests match the served SKILL.md text', async () => {
		const index = await agentSkillsIndex(origin);
		assert.equal(index.$schema, 'https://schemas.agentskills.io/discovery/0.2.0/schema.json');
		assert.ok(index.skills.length >= 1);
		for (const skill of index.skills) {
			assert.match(skill.name, /^[a-z0-9-]+$/);
			assert.equal(skill.type, 'skill-md');
			assert.equal(skill.url, `${origin}/.well-known/agent-skills/${skill.name}/SKILL.md`);
			const markdown = skillMarkdown(skill.name);
			assert.ok(markdown, `${skill.name} has no markdown`);
			const expected = createHash('sha256').update(markdown).digest('hex');
			assert.equal(skill.digest, `sha256:${expected}`);
		}
		assert.equal(skillMarkdown('nope'), null);
	});

	test('the ARD manifest has a host and entries with exactly one locator each', () => {
		const manifest = aiCatalog(origin);
		assert.equal(manifest.specVersion, '1.0');
		assert.equal(manifest.host.identifier, 'did:web:researcher.me');
		assert.ok(manifest.entries.length >= 1);
		for (const entry of manifest.entries as Array<Record<string, unknown>>) {
			assert.match(String(entry.identifier), /^urn:air:researcher\.me:[a-z]+:[a-z0-9-]+$/);
			assert.ok(entry.displayName && entry.type);
			assert.equal('url' in entry !== 'data' in entry, true, 'exactly one of url or data');
			const queries = entry.representativeQueries as string[];
			assert.ok(queries.length >= 2 && queries.length <= 5);
		}
	});
});
