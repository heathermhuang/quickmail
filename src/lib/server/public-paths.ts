/**
 * Which paths are reachable without a session.
 *
 * `isPublicPath` matches a prefix exactly *or* as a path segment boundary, so
 * every entry here opens its whole subtree. Adding a careless prefix — `/set`,
 * or a bare `/a` — would expose unrelated routes. Add to `public-paths.test.ts`
 * whenever this list changes.
 *
 * `'/'` is safe despite looking dangerous: the boundary check renders as `'//'`,
 * so it matches only the apex itself.
 */
export const PUBLIC_PREFIXES = [
	'/',
	'/login',
	'/setup',
	'/privacy',
	'/terms',
	'/api/auth/login',
	'/api/auth/pair',
	'/api/setup',
	'/api/webhooks',
	'/install.sh',
	// Machine-readable discovery documents for crawlers and AI agents. Nothing
	// private lives under /.well-known: the OAuth metadata there is public too.
	'/.well-known',
	'/sitemap.xml',
	'/auth.md'
];

/**
 * Reachable before the first account exists. The landing page and /login still
 * bounce to /setup on a fresh deployment, but the legal documents and the
 * installer must not — a footer link that 303s to /setup is a broken link.
 */
export const PRE_SETUP_PATHS = ['/setup', '/install.sh', '/privacy', '/terms'];

export function isPublicPath(pathname: string): boolean {
	return PUBLIC_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}
