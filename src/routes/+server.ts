import type { RequestHandler } from './$types';
import landing from './landing.html?raw';

/**
 * The apex serves the marketing page to logged-out visitors and sends signed-in
 * users straight to their mail. Returned as a raw document rather than a Svelte
 * route so the landing page's own stylesheet cannot collide with the app shell.
 */
export const GET: RequestHandler = async ({ locals }) => {
	if (locals.user) {
		return new Response(null, { status: 303, headers: { location: '/inbox' } });
	}

	return new Response(landing, {
		headers: {
			'content-type': 'text/html; charset=utf-8',
			'cache-control': 'public, max-age=300'
		}
	});
};
