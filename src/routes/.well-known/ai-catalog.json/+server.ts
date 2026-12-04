import { json, type RequestHandler } from '@sveltejs/kit';
import { aiCatalog } from '$lib/server/discovery';

/** ARD capability manifest. The spec requires `Access-Control-Allow-Origin: *`. */
export const GET: RequestHandler = ({ url }) =>
	json(aiCatalog(url.origin), {
		headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=3600' }
	});
