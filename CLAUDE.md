# researcher.me (quickmail)

SvelteKit mail app on Cloudflare Workers. Owns the `researcher.me` apex via
`custom_domain: true`, so **no other Worker can serve any path on this host** —
anything that needs to live on researcher.me has to be a route inside this app.

Deployed with `bun run build && npx wrangler deploy`.
`wrangler.jsonc` is intentionally uncommitted on `local-deploy` — it carries the real
domain, D1 id and mail provider. Do not commit it.

## Current Work

**Last updated:** 2026-08-25

**What just shipped** — the Researcher.Me marketing page now serves the apex:
- `src/routes/+server.ts` (new) — serves `landing.html` verbatim to logged-out
  visitors, 303s signed-in users to `/inbox`. Raw response, not a Svelte route, so the
  landing stylesheet cannot collide with the app shell.
- `src/routes/landing.html` (new) — the page itself.
- `src/routes/+page.server.ts` / `+page.svelte` — deleted. They were the `/` → `/inbox`
  redirect; SvelteKit forbids `+page` and `+server` on the same route.
- `src/hooks.server.ts` — added `/` to `PUBLIC_PREFIXES`.

Auth was re-verified after that change: the matcher also does
`startsWith(prefix + '/')`, and `startsWith('//')` never matches, so **only the exact
root became public.** `/inbox`, `/settings`, `/admin`, `/api/*`, `/compose`, `/trash`,
`/mail/:id` all still require a session. Confirmed locally and against production.

**Live now:** `/` → landing page · `/login` → mail · everything else → auth-gated.

**Uncommitted:** `wrangler.jsonc` only (deliberate, see above).

## Next steps

1. **Legal pages.** `/privacy` and `/terms` currently 303 to `/login`, so the landing
   page footer links are broken. Both need real routes. Content skeleton (processor vs
   controller split, what the platform can and cannot access) is at
   `/Users/heatherm/fleetdm/researcher-me-site/PRIVACY-SKELETON.md`. It needs a lawyer
   before publishing — Magic Crystal Limited is a Hong Kong entity, so PDPO applies, and
   GDPR only reaches it as a processor for EU customers (SCCs, transfer assessment).
2. **Identity product.** Plan is `@researcher.me` / `@xxxx.researcher.me` accounts that
   enrol into Android Enterprise. The stated premise ("free enrolment") looks wrong —
   customers with no private-domain email already get a free managed Google Play
   Accounts enterprise, and issuing them a subdomain address pushes them toward the
   *managed Google domain* path instead. Also unresolved: if Magic Crystal owns the
   Cloud Identity org behind those subdomains, a Google reviewer could read Magic
   Crystal as the enterprise, contradicting the "every enterprise belongs to an external
   contracting customer" affirmation in the AMAPI application.

## Related

Fleet fork (Android MDM backend) at `/Users/heatherm/fleetdm/fleet`, branch
`researcher-me/amapi-direct`. See `RESEARCHER-ME.md` there.
Google AMAPI application pack: `/Users/heatherm/fleetdm/google-amapi-submissions.md`.
