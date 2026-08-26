import type { RequestHandler } from './$types';
import { renderLegalPage } from '$lib/server/legal-page';
import body from './terms.html?raw';

/**
 * Public legal document. See privacy/+server.ts for why these are raw documents.
 */
export const GET: RequestHandler = async () => {
	return new Response(
		renderLegalPage({
			title: 'Terms of Service',
			description:
				'The terms governing use of the Researcher.Me device management platform.',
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
