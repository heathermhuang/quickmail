import type { RequestHandler } from './$types';
import { sitemapXml } from '$lib/server/discovery';

export const GET: RequestHandler = ({ url }) =>
	new Response(sitemapXml(url.origin), {
		headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' }
	});
