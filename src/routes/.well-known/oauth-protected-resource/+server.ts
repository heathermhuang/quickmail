import { json, type RequestHandler } from '@sveltejs/kit';
import { siteResourceMetadata } from '$lib/server/oauth';

/** RFC 9728 root document for the site origin; `/mcp` has its own at `/mcp`. */
export const GET: RequestHandler = ({ url }) =>
	json(siteResourceMetadata(url.origin), {
		headers: { 'Cache-Control': 'public, max-age=3600' }
	});
