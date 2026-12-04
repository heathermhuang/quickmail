import type { RequestHandler } from './$types';
import { apiCatalog } from '$lib/server/discovery';

/** RFC 9727 API catalog. */
export const GET: RequestHandler = ({ url }) =>
	new Response(JSON.stringify(apiCatalog(url.origin)), {
		headers: {
			'Content-Type': 'application/linkset+json',
			'Access-Control-Allow-Origin': '*',
			'Cache-Control': 'public, max-age=3600'
		}
	});
