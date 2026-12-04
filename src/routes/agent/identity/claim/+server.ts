import { json, type RequestHandler } from '@sveltejs/kit';
import { AgentAuthError, startClaim } from '$lib/server/agent-identity';
import { checkRateLimit } from '$lib/server/auth';

const NO_STORE = { 'Cache-Control': 'no-store' };

/** auth.md claim endpoint: start (or restart) a claim bound to the owner's email. */
export const POST: RequestHandler = async ({ request, platform, url, getClientAddress }) => {
	const db = platform?.env.DB;
	if (!db) return json({ error: 'server_error', error_description: 'Database unavailable' }, { status: 503 });

	const ip = request.headers.get('cf-connecting-ip') ?? getClientAddress();
	if (!(await checkRateLimit(db, `agent-claim:${ip}`, 20, 3600))) {
		return json(
			{ error: 'rate_limited', error_description: 'Too many claim attempts; try again later' },
			{ status: 429, headers: NO_STORE }
		);
	}

	const body = (await request.json().catch(() => null)) as { claim_token?: unknown; email?: unknown } | null;
	if (typeof body?.claim_token !== 'string' || typeof body.email !== 'string') {
		return json(
			{ error: 'invalid_request', error_description: 'claim_token and email are required' },
			{ status: 400, headers: NO_STORE }
		);
	}

	try {
		return json(await startClaim(db, url.origin, { claimToken: body.claim_token, email: body.email }), {
			headers: NO_STORE
		});
	} catch (error) {
		if (error instanceof AgentAuthError) {
			return json(error.toJSON(), { status: error.status, headers: NO_STORE });
		}
		throw error;
	}
};
