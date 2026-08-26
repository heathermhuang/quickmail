/**
 * Shared shell for the public legal documents (/privacy, /terms).
 *
 * These are returned as raw documents rather than Svelte routes, for the same
 * reason the landing page is: the marketing stylesheet is self-contained and
 * must not collide with the app shell. The design tokens below are copied from
 * `src/routes/landing.html` — keep them in step if that page's palette moves.
 */

export interface LegalPageOptions {
	/** Document title, without the site suffix. */
	title: string;
	/** Meta description. */
	description: string;
	/** Human-readable effective date, e.g. "25 August 2026". */
	updated: string;
	/** Document body — the <article> contents. */
	body: string;
}

const STYLES = `
:root{
  --bg:#EEF2F2; --surf:#FFFFFF; --ink:#0A1012; --mute:#4F6265;
  --line:#D2E0E2; --teal:#0A6F76; --teal-soft:#D6EBEC; --off:#5A6F73;
  --sans:"IBM Plex Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
  --mono:"IBM Plex Mono",ui-monospace,SFMono-Regular,Menlo,monospace;
  --pad:clamp(1.25rem,5vw,4rem);
}
@media (prefers-color-scheme:dark){
  :root:not([data-theme="light"]){
    --bg:#080D0E; --surf:#101819; --ink:#E9F0F0; --mute:#9CB1B4;
    --line:#1F2F32; --teal:#4FC2CA; --teal-soft:#12292B; --off:#7B9094;
  }
}
:root[data-theme="dark"]{
  --bg:#080D0E; --surf:#101819; --ink:#E9F0F0; --mute:#9CB1B4;
  --line:#1F2F32; --teal:#4FC2CA; --teal-soft:#12292B; --off:#7B9094;
}
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{
  margin:0; background:var(--bg); color:var(--ink); font-family:var(--sans);
  font-size:1.0625rem; line-height:1.62; -webkit-font-smoothing:antialiased;
}
a{color:inherit; text-decoration:none}
:focus-visible{outline:2px solid var(--teal); outline-offset:3px}
.skip{position:absolute; left:-9999px; top:0; background:var(--ink); color:var(--bg); padding:.7rem 1.1rem; z-index:10}
.skip:focus{left:.5rem; top:.5rem}
.wrap{max-width:76rem; margin:0 auto; padding-inline:var(--pad)}

/* nav — mirrors the landing page */
.nav{display:flex; align-items:center; justify-content:space-between; gap:1rem 2rem; padding-block:1.4rem; flex-wrap:wrap}
.logo{font-weight:700; font-size:1.15rem; letter-spacing:-.03em; white-space:nowrap}
.logo b{color:var(--teal); font-weight:700}
.nav ul{display:flex; gap:1.4rem; margin:0; padding:0; list-style:none; font-size:.92rem; color:var(--mute); flex-wrap:wrap; align-items:center}
.nav a:hover{color:var(--ink)}
.nav .go{color:var(--ink); font-weight:600}

/* document */
.doc{max-width:44rem; padding-block:clamp(2rem,5vw,3.5rem) clamp(3rem,7vw,5rem)}
.eyebrow{font-family:var(--mono); font-size:.73rem; letter-spacing:.15em; text-transform:uppercase; color:var(--teal); margin:0}
.doc h1{margin:.7rem 0 0; font-weight:700; letter-spacing:-.03em; line-height:1.05; font-size:clamp(2.1rem,1.3rem + 3vw,3.1rem); text-wrap:balance}
.meta{font-family:var(--mono); font-size:.74rem; letter-spacing:.08em; text-transform:uppercase; color:var(--mute); margin:1.1rem 0 0}
.lede{color:var(--mute); font-size:1.12rem; margin:1.6rem 0 0; max-width:54ch}

.doc h2{margin:3rem 0 0; font-weight:700; letter-spacing:-.02em; line-height:1.18; font-size:1.45rem; scroll-margin-top:1.5rem}
.doc h2 .num{font-family:var(--mono); font-size:.8rem; font-weight:500; color:var(--teal); letter-spacing:.1em; display:block; margin-bottom:.45rem}
.doc h3{margin:2rem 0 0; font-weight:600; font-size:1.05rem; letter-spacing:-.01em}
.doc p{margin:1rem 0 0; max-width:68ch}
.doc ul{margin:1rem 0 0; padding-left:1.15rem; max-width:68ch}
.doc li{margin:.45rem 0}
.doc li::marker{color:var(--teal)}
.doc strong{font-weight:600}
.doc a.link{color:var(--teal); text-decoration:underline; text-underline-offset:.18em}

/* contents */
.toc{border:1px solid var(--line); background:var(--surf); border-radius:3px; padding:1.35rem 1.5rem; margin-top:2.5rem}
.toc h2{margin:0 0 .85rem; font-size:.73rem; font-family:var(--mono); letter-spacing:.15em; text-transform:uppercase; color:var(--mute); font-weight:500}
.toc ol{margin:0; padding-left:1.3rem; columns:2; column-gap:2rem; font-size:.93rem}
@media (max-width:38rem){.toc ol{columns:1}}
.toc li{margin:.3rem 0; break-inside:avoid}
.toc a:hover{color:var(--teal)}

/* tables */
.tw{overflow-x:auto; margin-top:1.25rem; border:1px solid var(--line); border-radius:3px; background:var(--surf)}
table{border-collapse:collapse; width:100%; min-width:32rem; font-size:.93rem}
th,td{text-align:left; padding:.7rem .9rem; border-bottom:1px solid var(--line); vertical-align:top}
thead th{font-family:var(--mono); font-size:.7rem; letter-spacing:.11em; text-transform:uppercase; color:var(--mute); font-weight:500; white-space:nowrap}
tbody tr:last-child td{border-bottom:0}

/* callout */
.note{border-left:2px solid var(--teal); background:var(--teal-soft); padding:1.1rem 1.3rem; margin-top:1.5rem; border-radius:0 3px 3px 0}
.note p{margin:0; max-width:62ch}
.note p + p{margin-top:.75rem}

/* unresolved value — must be impossible to miss before publication */
.tbc{font-family:var(--mono); font-size:.82em; background:#FFE8A3; color:#5A3E00; padding:.1em .45em; border-radius:2px; white-space:nowrap; font-weight:500}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]) .tbc{background:#4A3A00; color:#FFD666}}
:root[data-theme="dark"] .tbc{background:#4A3A00; color:#FFD666}

footer{border-top:1px solid var(--line); margin-top:clamp(3rem,7vw,5rem)}
footer .wrap{display:flex; flex-wrap:wrap; gap:.6rem 1.75rem; padding-block:1.6rem; font-size:.84rem; color:var(--mute)}
footer a:hover{color:var(--ink)}
footer .spacer{margin-left:auto}
`.trim();

export function renderLegalPage({ title, description, updated, body }: LegalPageOptions): string {
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} — Researcher.Me</title>
<meta name="description" content="${description}">
<meta name="robots" content="index, follow">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@400;500;600;700&display=swap">
<style>${STYLES}</style>
</head>
<body>
<a class="skip" href="#doc">Skip to content</a>

<header class="wrap">
  <nav class="nav" aria-label="Primary">
    <a class="logo" href="/">Researcher<b>.Me</b></a>
    <ul>
      <li><a href="/privacy">Privacy</a></li>
      <li><a href="/terms">Terms</a></li>
      <li><a class="go" href="/login">Sign in</a></li>
    </ul>
  </nav>
</header>

<main class="wrap">
  <article class="doc" id="doc">
    <p class="eyebrow">Legal</p>
    <h1>${title}</h1>
    <p class="meta">Effective ${updated} · Magic Crystal Limited</p>
${body}
  </article>
</main>

<footer>
  <div class="wrap">
    <span>Researcher.Me is a product of Magic Crystal Limited, Hong Kong SAR.</span>
    <span class="spacer"></span>
    <a href="mailto:support@researcher.me">support@researcher.me</a>
    <a href="/privacy">Privacy</a>
    <a href="/terms">Terms</a>
    <a href="/login">Sign in</a>
  </div>
</footer>

</body>
</html>`;
}
