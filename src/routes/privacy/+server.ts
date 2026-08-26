import type { RequestHandler } from './$types';
import { renderLegalPage } from '$lib/server/legal-page';
import body from './privacy.html?raw';

/**
 * Public legal document. Served as a raw document for the same reason as the
 * landing page — the marketing stylesheet must not collide with the app shell.
 * Unlike the apex, this does not redirect signed-in users: the policy has to be
 * readable by everyone, and the footer links to it from inside the app.
 */
export const GET: RequestHandler = async () => {
	return new Response(
		renderLegalPage({
			title: 'Privacy Policy',
			description:
				'What Researcher.Me does with personal data, and what the mobile operating systems make it impossible for us to access.',
			updated: '25 August 2026',
			body
		}),
		{
			headers: {
				'content-type': 'text/html; charset=utf-8',
				'cache-control': 'public, max-age=300'
			}
		}
	);
};
