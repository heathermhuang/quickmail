import landingMarkdown from '../../routes/landing.md?raw';
import privacyHtml from '../../routes/privacy/privacy.html?raw';
import termsHtml from '../../routes/terms/terms.html?raw';
import { authMarkdown, SKILLS } from './discovery';

/**
 * Search for Agents (the `/.well-known/search?q=` convention Cloudflare
 * documents): keyword search over this site's public documents, answered in
 * Markdown. It never touches mail; there is no session on this endpoint.
 */

export const SEARCH_INSTRUCTIONS =
	'Use this search API to find relevant content across this site with keywords or natural-language queries, instead of crawling individual pages. Results are returned in Markdown. It searches public pages only, never mailboxes.';

type Section = { url: string; page: string; title: string; text: string };

const MAX_RESULTS = 5;
const EXCERPT_CHARS = 900;
const MAX_QUERY_CHARS = 500;

const STOPWORDS = new Set(
	'a an and are as at be by can do does for from how i in is it me my of on or the this to what when where which who why will with you your'.split(' ')
);

const ENTITIES: Record<string, string> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
	nbsp: ' ',
	rsquo: '’',
	lsquo: '‘',
	rdquo: '”',
	ldquo: '“',
	mdash: '—',
	ndash: '–',
	hellip: '…'
};

function htmlToText(html: string): string {
	return html
		.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
		.replace(/<\/(p|li|h\d|div|tr)>/gi, '\n')
		.replace(/<br\s*\/?>/gi, '\n')
		.replace(/<[^>]+>/g, ' ')
		.replace(/&(#\d+|[a-z]+);/gi, (match, name: string) =>
			name.startsWith('#') ? String.fromCharCode(Number(name.slice(1))) : (ENTITIES[name.toLowerCase()] ?? match)
		)
		.replace(/[ \t]+/g, ' ')
		.replace(/ *\n */g, '\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

function markdownSections(url: string, page: string, markdown: string): Section[] {
	const body = markdown.replace(/^---\n[\s\S]*?\n---\n/, '');
	const sections: Section[] = [];
	let title = page;
	let lines: string[] = [];
	const flush = () => {
		const text = lines.join('\n').trim();
		if (text) sections.push({ url, page, title, text });
	};
	for (const line of body.split('\n')) {
		const heading = /^#{1,3}\s+(.*)$/.exec(line);
		if (heading) {
			flush();
			title = heading[1].trim();
			lines = [];
		} else {
			lines.push(line);
		}
	}
	flush();
	return sections;
}

function htmlSections(url: string, page: string, html: string): Section[] {
	return html
		.split(/<h2\b/i)
		.slice(1)
		.map((chunk) => {
			const end = chunk.indexOf('</h2>');
			const title = htmlToText(chunk.slice(chunk.indexOf('>') + 1, end).replace(/<span class="num">.*?<\/span>/, ''));
			return { url, page, title, text: htmlToText(chunk.slice(end + 5)) };
		})
		.filter((section) => section.text && section.title.toLowerCase() !== 'contents');
}

export function siteSections(origin: string): Section[] {
	return [
		...markdownSections(`${origin}/`, 'Researcher.Me', landingMarkdown),
		...htmlSections(`${origin}/privacy`, 'Privacy Policy', privacyHtml),
		...htmlSections(`${origin}/terms`, 'Terms of Service', termsHtml),
		...markdownSections(`${origin}/auth.md`, 'auth.md', authMarkdown(origin)),
		...SKILLS.flatMap((skill) =>
			markdownSections(`${origin}/.well-known/agent-skills/${skill.name}/SKILL.md`, `Skill: ${skill.name}`, skill.markdown)
		)
	];
}

/** Light stemming: "operates" and "operated" both search for "operat". */
function stem(word: string): string {
	return word.length > 4 ? word.replace(/(ing|ed|es|s)$/, '') : word;
}

function terms(query: string): string[] {
	const words = query.toLowerCase().split(/[^\p{L}\p{N}_]+/u).filter(Boolean);
	const meaningful = words.filter((word) => word.length > 1 && !STOPWORDS.has(word));
	return [...new Set((meaningful.length > 0 ? meaningful : words).map(stem))];
}

function occurrences(haystack: string, needle: string): number {
	let count = 0;
	for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + needle.length)) count++;
	return count;
}

export type SearchHit = Section & { score: number };

export function searchSite(origin: string, query: string): SearchHit[] {
	const wanted = terms(query);
	if (wanted.length === 0) return [];
	const phrase = query.trim().toLowerCase();

	const sections = siteSections(origin).map((section) => ({
		section,
		title: section.title.toLowerCase(),
		text: section.text.toLowerCase()
	}));
	// Rare words carry the meaning: a word in every section ("researcher") weighs nothing.
	const weight = new Map(
		wanted.map((term) => {
			const df = sections.filter((s) => s.text.includes(term) || s.title.includes(term)).length;
			return [term, Math.log((sections.length + 1) / (df + 1))];
		})
	);
	const totalWeight = wanted.reduce((sum, term) => sum + weight.get(term)!, 0) || 1;

	const scored = sections.map(({ section, title, text }) => {
		let raw = 0;
		let covered = 0;
		for (const term of wanted) {
			const hits = occurrences(text, term) + 3 * occurrences(title, term);
			if (hits === 0) continue;
			covered += weight.get(term)!;
			raw += weight.get(term)! * Math.log1p(hits);
		}
		// Sections that cover more of the query win; an exact phrase wins outright.
		raw *= covered / totalWeight;
		if (phrase.length > 3 && text.includes(phrase)) raw += 2;
		return { ...section, score: raw };
	});

	const hits = scored.filter((hit) => hit.score > 0).sort((a, b) => b.score - a.score).slice(0, MAX_RESULTS);
	const top = hits[0]?.score ?? 1;
	return hits.map((hit) => ({ ...hit, score: hit.score / top }));
}

function excerpt(text: string): string {
	if (text.length <= EXCERPT_CHARS) return text;
	const cut = text.lastIndexOf(' ', EXCERPT_CHARS);
	return `${text.slice(0, cut > 0 ? cut : EXCERPT_CHARS)} …`;
}

/** The Markdown answer for `GET /.well-known/search?q=`. */
export function searchMarkdown(origin: string, rawQuery: string): { status: number; body: string } {
	const query = rawQuery.trim().slice(0, MAX_QUERY_CHARS);
	if (!query) {
		return {
			status: 400,
			body: `# Search\n\nAdd a query: \`${origin}/.well-known/search?q={query}\`.\n\n${SEARCH_INSTRUCTIONS}\n`
		};
	}
	const quoted = query.replace(/"/g, "'");
	const hits = searchSite(origin, query);
	if (hits.length === 0) {
		return { status: 200, body: `# Search results for: "${quoted}"\n\nNo matching content on this site.\n` };
	}
	const blocks = hits.map(
		(hit) => `## ${hit.url} (score: ${hit.score.toFixed(3)})\n\n### ${hit.page} · ${hit.title}\n\n${excerpt(hit.text)}\n\n---`
	);
	return { status: 200, body: `# Search results for: "${quoted}"\n\n${blocks.join('\n\n')}\n` };
}
