/**
 * SvelteKit refuses cross-site POSTs that carry a form content type, and it
 * does so *before* `hooks.server.ts` runs — so the MCP bypass in the hook can
 * never reach it. The OAuth endpoints below are specified as form-encoded
 * (RFC 6749 §4.1.3, RFC 7009 §2.1) and are called by clients on other origins,
 * so every spec-compliant request was answered with 403 and no MCP client
 * could finish the token exchange.
 *
 * Presenting these requests as same-origin is safe for *these three paths
 * only*, because none of them authenticate with the session cookie:
 * `/oauth/token` takes an authorization code plus PKCE verifier or a refresh
 * token, `/oauth/revoke` takes the token itself, and `/oauth/register` is
 * public. A forged cross-site POST has no ambient authority to borrow, which
 * is the thing CSRF protection exists to stop.
 *
 * `/oauth/authorize` is deliberately absent: it is the consent page and does
 * run on the session cookie.
 */
export const OAUTH_CSRF_EXEMPT_PATHS = ['/oauth/token', '/oauth/revoke', '/oauth/register'];

const exempt = new Set(OAUTH_CSRF_EXEMPT_PATHS);

/** Returns the request unchanged unless it is one of the OAuth POSTs above. */
export function allowCrossSiteOAuthPost(request: Request): Request {
	if (request.method !== 'POST') return request;

	const url = new URL(request.url);
	if (!exempt.has(url.pathname)) return request;
	if (request.headers.get('origin') === url.origin) return request;

	const headers = new Headers(request.headers);
	headers.set('origin', url.origin);
	return new Request(request, { headers });
}
