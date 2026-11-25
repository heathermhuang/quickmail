import type { RequestHandler } from './$types';
import landing from './landing.html?raw';

// Signed-in users see the same page, with every "Sign in" link pointing at
// their mail instead, so researcher.me stays reachable after logging in.
const landingSignedIn = landing.replaceAll(
	'href="/login">Sign in</a>',
	'href="/inbox">Open inbox</a>'
);

/**
 * The apex serves the marketing page to everyone. Returned as a raw document
 * rather than a Svelte route so the landing page's own stylesheet cannot
 * collide with the app shell.
 */
export const GET: RequestHandler = async ({ locals }) => {
	if (locals.user) {
		return new Response(landingSignedIn, {
			headers: {
				'content-type': 'text/html; charset=utf-8',
				'cache-control': 'private, no-store',
				vary: 'cookie'
			}
		});
	}

	return new Response(landing, {
		headers: {
			'content-type': 'text/html; charset=utf-8',
			// Revalidate every visit: a reused logged-out copy would keep showing
			// "Sign in" to someone who has since signed in.
			'cache-control': 'no-cache',
			vary: 'cookie'
		}
	});
};
