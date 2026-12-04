import type { RequestHandler } from './$types';
import { poppyManifest } from '$lib/server/discovery';

/** Personal Agent Protocol discovery document. */
export const GET: RequestHandler = ({ url }) =>
	new Response(JSON.stringify(poppyManifest(url.origin)), {
		headers: {
			'Content-Type': 'application/json',
			'Access-Control-Allow-Origin': '*',
			'Cache-Control': 'public, max-age=3600'
		}
	});
