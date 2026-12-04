import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { approveClaim, declineClaim, findAttempt } from '$lib/server/agent-identity';
import { isOAuthScope, type OAuthScope } from '$lib/server/oauth';
import { loginHref } from '$lib/next-url';

/**
 * Where the mailbox owner claims an anonymous agent: they must be signed in
 * as the email the agent named, type the code the agent showed them, and pick
 * scopes. The hook has already sent signed-out visitors to /login and back.
 */
export const load: PageServerLoad = async ({ url, locals, platform, setHeaders }) => {
	const db = platform?.env.DB;
	if (!locals.user || !db) throw redirect(303, loginHref(`${url.pathname}${url.search}`));
	setHeaders({ 'cache-control': 'no-store' });

	const attemptId = url.searchParams.get('attempt') ?? '';
	const attempt = await findAttempt(db, attemptId);
	if (!attempt) return { state: 'gone' as const, attemptId, email: null, signedInAs: locals.user.email };
	const matches = attempt.email.toLowerCase() === locals.user.email.toLowerCase();
	return {
		state: matches ? ('ready' as const) : ('wrong_account' as const),
		attemptId,
		email: attempt.email,
		signedInAs: locals.user.email
	};
};

export const actions: Actions = {
	default: async ({ request, url, locals, platform }) => {
		const db = platform?.env.DB;
		if (!locals.user || !db) throw redirect(303, loginHref(`${url.pathname}${url.search}`));
		if (request.headers.get('origin') !== url.origin) {
			return fail(403, { result: 'gone' as const });
		}

		const form = await request.formData();
		const attemptId = String(form.get('attempt') ?? '');

		if (form.get('decision') !== 'allow') {
			await declineClaim(db, attemptId, locals.user.email);
			return { result: 'declined' as const };
		}

		const scope = form.getAll('scope').filter(isOAuthScope) as OAuthScope[];
		if (scope.length === 0) return fail(400, { result: 'no_scope' as const });

		const outcome = await approveClaim(db, {
			attemptId,
			userCode: String(form.get('user_code') ?? ''),
			user: { id: locals.user.id, email: locals.user.email },
			scope
		});
		if (!outcome.ok) return fail(400, { result: outcome.reason });
		return { result: 'approved' as const };
	}
};
