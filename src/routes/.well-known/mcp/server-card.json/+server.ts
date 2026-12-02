import { json, type RequestHandler } from '@sveltejs/kit';
import { mcpServerCard } from '$lib/server/discovery';

/** MCP Server Card (SEP-1649). */
export const GET: RequestHandler = ({ url }) =>
	json(mcpServerCard(url.origin), {
		headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=3600' }
	});
