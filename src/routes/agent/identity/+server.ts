import { json, type RequestHandler } from '@sveltejs/kit';
import { agentSecret, registerAnonymous } from '$lib/server/agent-identity';
import { checkRateLimit } from '$lib/server/auth';

const NO_STORE = { 'Cache-Control': 'no-store' };

/** auth.md identity endpoint. Only `{"type": "anonymous"}` is accepted. */
export const POST: RequestHandler = async ({ request, platform, url, getClientAddress }) => {
	const db = platform?.env.DB;
	const secret = agentSecret(platform?.env);
	if (!db || !secret) {
		return json(
			{ error: 'anonymous_not_enabled', error_description: 'Agent identities are not enabled on this server' },
			{ status: 503, headers: NO_STORE }
		);
	}

	const body = (await request.json().catch(() => null)) as { type?: unknown } | null;
	if (body?.type !== 'anonymous') {
		return json(
			{ error: 'unsupported_identity_type', error_description: 'Only "anonymous" registration is supported' },
			{ status: 400, headers: NO_STORE }
		);
	}

	const ip = request.headers.get('cf-connecting-ip') ?? getClientAddress();
	if (!(await checkRateLimit(db, `agent-identity:${ip}`, 5, 3600))) {
		return json(
			{ error: 'rate_limited', error_description: 'Too many registrations from this address; try again later' },
			{ status: 429, headers: NO_STORE }
		);
	}

	return json(await registerAnonymous(db, url.origin, secret), { headers: NO_STORE });
};
