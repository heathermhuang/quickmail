import type { RequestHandler } from './$types';
import { authMarkdown } from '$lib/server/discovery';

/** auth.md: the agent authentication walkthrough. */
export const GET: RequestHandler = ({ url }) =>
	new Response(authMarkdown(url.origin), {
		headers: {
			'Content-Type': 'text/markdown; charset=utf-8',
			'Access-Control-Allow-Origin': '*',
			'Cache-Control': 'public, max-age=3600'
		}
	});
