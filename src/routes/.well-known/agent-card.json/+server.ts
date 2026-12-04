import type { RequestHandler } from './$types';
import { a2aAgentCard } from '$lib/server/discovery';

/** A2A Agent Card. */
export const GET: RequestHandler = ({ url }) =>
	new Response(JSON.stringify(a2aAgentCard(url.origin)), {
		headers: {
			'Content-Type': 'application/json',
			'Access-Control-Allow-Origin': '*',
			'Cache-Control': 'public, max-age=3600'
		}
	});
