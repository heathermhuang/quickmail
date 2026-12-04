import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { botKey, directoryResponse } from '$lib/server/web-bot-auth';

/** Web Bot Auth key directory for the requests this server signs. */
export const GET: RequestHandler = async ({ url, platform }) => {
	const key = await botKey(platform?.env);
	if (!key) error(404, 'Not found');
	return directoryResponse(key, url.host);
};
