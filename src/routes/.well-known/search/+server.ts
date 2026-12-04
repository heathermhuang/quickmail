import type { RequestHandler } from './$types';
import { searchMarkdown } from '$lib/server/site-search';

/** Search for Agents: keyword search over this site's public pages, in Markdown. */
export const GET: RequestHandler = ({ url }) => {
	const { status, body } = searchMarkdown(url.origin, url.searchParams.get('q') ?? '');
	return new Response(body, {
		status,
		headers: {
			'Content-Type': 'text/markdown; charset=utf-8',
			'Access-Control-Allow-Origin': '*',
			'Cache-Control': 'public, max-age=300'
		}
	});
};
