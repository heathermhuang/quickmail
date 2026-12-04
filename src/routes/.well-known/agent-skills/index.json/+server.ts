import { json, type RequestHandler } from '@sveltejs/kit';
import { agentSkillsIndex } from '$lib/server/discovery';

/** Agent Skills Discovery index. */
export const GET: RequestHandler = async ({ url }) =>
	json(await agentSkillsIndex(url.origin), {
		headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=3600' }
	});
