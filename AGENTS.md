# researcher.me (quickmail)

SvelteKit mail app on Cloudflare Workers. `README.md` documents the product,
setup wizard, API, CLI/MCP and the standard dev commands — read it first and do
not duplicate it here. This file holds only what the code and the README do not
say.

## This checkout is the private deployment

Two remotes, and they are not the same project:

| Remote   | Repo                        | What it is                          |
| -------- | --------------------------- | ----------------------------------- |
| `origin` | `DivinPrince/quickmail`     | upstream open-source template        |
| `fork`   | `heathermhuang/quickmail`   | our fork                             |

`local-deploy` is the branch that runs researcher.me. It has **no upstream** —
it is deliberately local. Commits get cherry-picked between the template and
this deployment, which is why the secret-scanning gate below exists.

## Do not commit local `wrangler.jsonc` edits

`wrangler.jsonc` **is tracked** — the committed version is the upstream template
with placeholders (`EMAIL_PROVIDER: "resend"`, commented-out `routes`, empty
`database_id`). The working-tree copy on `local-deploy` carries the real values:
the `researcher.me` custom-domain route, the live D1 `database_id`, and
`EMAIL_PROVIDER: "cloudflare"`.

Leave those edits unstaged. Never `git add wrangler.jsonc`, and never `git
commit -a` on this branch.

`bun run check:clean` (`scripts/check-template-clean.mjs`) is the backstop: it
scans **git-tracked files only** for Resend keys, webhook secrets, GitHub
tokens, Cloudflare API tokens and private-key blocks. CI runs it *first*, before
typecheck or build, so a leak fails before anything else touches it.

## The apex is exclusively ours

`wrangler.jsonc` claims `researcher.me` with `custom_domain: true`. That means
**no other Worker can serve any path on this hostname.** Anything that needs to
live on researcher.me has to be a route inside this app — there is no way to
carve out `/privacy` or a status page to a separate Worker.

## Auth: one list decides what is public

`src/lib/server/public-paths.ts` owns both lists; `src/hooks.server.ts` only
imports `isPublicPath` and `PRE_SETUP_PATHS`. Do not add path checks inline in
the hook.

- `isPublicPath` matches a prefix **exactly** or at a path-segment boundary
  (`pathname.startsWith(prefix + '/')`). Every entry therefore opens its whole
  subtree — a careless `/set` or a bare `/a` would expose unrelated routes.
- `'/'` is safe despite looking dangerous: the boundary check renders as `'//'`,
  which never matches, so only the exact apex is public.
- `PRE_SETUP_PATHS` is a *separate*, narrower list: what stays reachable before
  the first account exists. Legal pages and `/install.sh` are on it because a
  footer link that 303s to `/setup` is a broken link. The landing page and
  `/login` are deliberately not.

`src/lib/server/public-paths.test.ts` pins this behaviour. **Update it whenever
either list changes** — it is the only thing standing between a one-word edit
and an open mailbox.

## Public pages are raw HTML, not Svelte routes

`/`, `/privacy` and `/terms` are `+server.ts` handlers returning a hand-written
HTML string:

- `src/routes/+server.ts` → `landing.html?raw` (signed-in users get the same page
  with "Sign in" links swapped for "Open inbox")
- `src/routes/privacy/+server.ts`, `src/routes/terms/+server.ts` →
  `renderLegalPage()` from `src/lib/server/legal-page.ts`

The reason is stylesheet isolation: the marketing CSS is self-contained and
would collide with the app shell if these rendered through `+layout.svelte`.
Consequence: **SvelteKit forbids `+page.*` and `+server.ts` on the same route**,
so `/` cannot gain a `+page.svelte` without deleting the server handler.

**Never mark a per-user response `public`.** adapter-cloudflare stores every
`public` response in Cloudflare's edge cache (`caches.default`, keyed by URL
only — cookies and `Vary` are ignored) and serves it before SvelteKit runs, so
the hook never sees the session. The zone also rewrites browser TTL to 4h. `/`
therefore sends `no-cache` (logged out) or `private, no-store` (signed in). A
copy already in the edge cache survives deploys until its TTL runs out.

The legal-page design tokens in `legal-page.ts` are copied from
`src/routes/landing.html`. If that palette moves, move both.

## `bun run test` runs an explicit file list

The `test` script in `package.json` enumerates every test file by path rather
than globbing. **A new `*.test.ts` will silently never run until you add it to
that list.** The list should match `find src cli -name '*.test.ts'` with one
upstream exception: `managed-domains.test.ts` runs under `bun run test:domains`
(which CI runs) instead. Check that they still agree if coverage looks
suspiciously green.

## Fork-only migrations are numbered 9001+

Upstream numbers its migrations 0001, 0002, … and D1 tracks what has run by
**filename**. A fork migration that takes the next free upstream number collides
with whatever upstream ships next (this happened with 0031). Number fork-only
migrations from 9001 upward and never rename one that has run on the live
database unless it is idempotent (`IF NOT EXISTS`), because the new name runs
again.

## The build rewrites the Worker entry point

`bun run build` is `vite build && bun scripts/wrap-cloudflare-worker.mjs`.
Wrangler's `main` stays `.svelte-kit/cloudflare/_worker.js`, which is what
adapter-cloudflare writes — so the wrap script renames the generated file to
`_sveltekit.js` and writes a new `_worker.js` that re-exports `src/worker.ts`.

`src/worker.ts` is the real entry: it delegates `fetch` to SvelteKit and adds
the `email()` handler SvelteKit cannot produce. Inbound mail therefore **only
works from a build**, never from `bun run dev` — use `bun run preview` or a
deploy to exercise it. The script is idempotent (marker-guarded), so rerunning
the build is safe.

Deploy with `bun run deploy` (build + wrap + `wrangler d1 migrations apply DB
--remote` + `wrangler deploy`). The migration step runs against the **live**
database, so a deploy is never a read-only operation.

## Agent discovery documents

`/sitemap.xml` and everything under `/.well-known/` are public (see
`public-paths.ts`). The documents themselves — sitemap, RFC 9727 API catalog,
MCP server card, agent-skills index and the ARD `ai-catalog.json` — are built
in `src/lib/server/discovery.ts` from the request origin, with thin
`+server.ts` routes. The landing page's markdown twin is
`src/routes/landing.md`; a test fails if its `<h2>` headings drift from
`landing.html`. `static/robots.txt` hardcodes the researcher.me sitemap URL,
and Cloudflare's managed robots.txt prepends its own block to it.

## Smaller gotchas

- `wrangler dev` maps the local host onto the `researcher.me` custom-domain
  route, so the hook's https redirect fires and `localhost:8787` loops on a
  308. Probe with `curl -H 'X-Forwarded-Proto: https' http://127.0.0.1:8787/…`.

- Service-worker auto-registration is off in `svelte.config.js` (Vite's
  unbundled worker breaks in the browser). Registration happens at runtime in
  `registerAppServiceWorker()`.
- `/api/webhooks/*` returns from the hook before any session logic — it
  authenticates by signature, not cookie.
- Svelte runes are forced on for everything outside `node_modules`
  (`compilerOptions.runes` in `svelte.config.js`).

## Related work (outside this repo)

Paths below could not be verified from this session's sandbox — confirm before
relying on them.

- Fleet fork (Android MDM backend): `/Users/heatherm/fleetdm/fleet`, branch
  `researcher-me/amapi-direct`, see `RESEARCHER-ME.md` there.
- Google AMAPI application pack:
  `/Users/heatherm/fleetdm/google-amapi-submissions.md`.
- Privacy-policy content skeleton:
  `/Users/heatherm/fleetdm/researcher-me-site/PRIVACY-SKELETON.md`.

Legal standing that shapes the privacy copy: Magic Crystal Limited is a Hong
Kong entity, so PDPO applies; GDPR reaches it only as a processor for EU
customers (SCCs plus a transfer assessment). The published pages have **not**
been through a lawyer.

## Session history

Recent session context is written to `~/.claude-mem/codex-context.md` by claude-mem.
Read it when you need prior-session detail; it is not loaded for you. For older work,
search claude-mem rather than assuming.
