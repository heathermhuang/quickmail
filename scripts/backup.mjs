#!/usr/bin/env node
// Off-Cloudflare backup: the D1 database plus the R2 attachments it references.
//
// D1 Time Travel already gives 30 days of point-in-time recovery for free, and
// it is always on. This script is not a replacement for it -- it covers only
// what Time Travel cannot: losing the Cloudflare account, deleting the
// database, needing data older than 30 days, or reading the mail off-platform.
// That is also why the destination must live outside Cloudflare (and outside
// this repo): a backup written to R2 dies with the account it is meant to
// survive.
//
//   bun run backup
//   QUICKMAIL_BACKUP_DIR=/Volumes/ssd/mail bun run backup

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';

// Both names are fixed in wrangler.jsonc; keep them in step if that changes.
const DATABASE = 'quickmail';
const BUCKET = 'quickmail-attachments';

const repoRoot = resolve(import.meta.dirname, '..');
const destRoot = resolve(
	process.env.QUICKMAIL_BACKUP_DIR ?? join(homedir(), 'quickmail-backups')
);

// A backup is every message in the mailbox in plaintext. Landing it under the
// repo would put the mailbox one `git add -A` away from a public fork, so
// refuse outright rather than trusting .gitignore to hold.
if (destRoot === repoRoot || destRoot.startsWith(repoRoot + sep)) {
	console.error(`Refusing to write a backup inside the repo: ${destRoot}`);
	console.error('Point QUICKMAIL_BACKUP_DIR somewhere outside it.');
	process.exit(1);
}

const wrangler = (args) =>
	execFileSync('bunx', ['wrangler', ...args], {
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'inherit']
	});

const d1 = (sql) => {
	const out = wrangler(['d1', 'execute', DATABASE, '--remote', '--json', '--command', sql]);
	return JSON.parse(out.slice(out.indexOf('[')))[0].results;
};

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const dir = join(destRoot, stamp);
mkdirSync(dir, { recursive: true });
console.log(`Backing up to ${dir}`);

// --- schema and data are exported separately -------------------------------
// A combined `d1 export` dump does not restore. It emits tables in creation
// order, so `emails` (migration 0001) is written before `domains` (0005) even
// though emails.domain_id references it -- and D1 executes a file in batches,
// which drops the PRAGMA defer_foreign_keys the dump opens with. Applying the
// whole schema first, then data in dependency order, sidesteps both.

const schemaPath = join(dir, 'schema.sql');
wrangler(['d1', 'export', DATABASE, '--remote', '--no-data', '--output', schemaPath]);

const scratch = join(tmpdir(), `quickmail-export-${process.pid}.sql`);
wrangler(['d1', 'export', DATABASE, '--remote', '--no-schema', '--output', scratch]);
const exported = readFileSync(scratch, 'utf8');
rmSync(scratch, { force: true });

// Order tables so a parent is always inserted before its children. Derived
// from the live schema rather than hardcoded, so it keeps working as
// migrations add tables.
const tables = d1(
	"SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'"
).map((r) => r.name);

const deps = new Map(
	tables.map((t) => [
		t,
		// Self-references (emails.reply_to_email_id) cannot be fixed by ordering
		// tables, so drop them here; foreign_key_check at restore is what proves
		// the row order inside a table was good.
		new Set(d1(`PRAGMA foreign_key_list(${t})`).map((r) => r.table).filter((d) => d !== t))
	])
);

const order = [];
const pending = new Set(tables);
while (pending.size) {
	const ready = [...pending].filter((t) => [...deps.get(t)].every((d) => !pending.has(d)));
	if (!ready.length) {
		// A cycle between tables. Emit the rest as-is; the restore's
		// foreign_key_check will say so rather than us guessing.
		console.warn(`  warn    circular references: ${[...pending].join(', ')}`);
		order.push(...pending);
		break;
	}
	for (const t of ready.sort()) {
		order.push(t);
		pending.delete(t);
	}
}

// D1 writes one statement per line and escapes embedded newlines as char(10),
// so grouping by line is safe. Verify that rather than trust it: a format
// change should fail the backup, not silently reorder half a mailbox.
const rows = new Map(order.map((t) => [t, []]));
for (const line of exported.split('\n')) {
	if (!line.trim() || line.startsWith('PRAGMA')) continue;
	const table = line.match(/^INSERT INTO "([^"]+)"/)?.[1];
	// sqlite_sequence holds AUTOINCREMENT counters. SQLite rebuilds it from the
	// explicit ids in these inserts, and re-inserting would double its rows.
	if (table?.startsWith('sqlite_')) continue;
	if (!table || !rows.has(table)) {
		console.error(`Unrecognised line in the D1 export, refusing to write a partial backup:`);
		console.error(`  ${line.slice(0, 120)}`);
		// Leave nothing behind that could be mistaken for a usable backup.
		rmSync(dir, { recursive: true, force: true });
		process.exit(1);
	}
	rows.get(table).push(line);
}

const ordered = order.flatMap((t) => rows.get(t));
writeFileSync(join(dir, 'data.sql'), `PRAGMA defer_foreign_keys=TRUE;\n${ordered.join('\n')}\n`);
console.log(`  d1      schema.sql + data.sql (${ordered.length} rows across ${order.length} tables)`);

// --- attachments -----------------------------------------------------------
// D1 is the source of truth for which attachments exist, so enumerate from it
// rather than listing the bucket. Anything still inline in the legacy
// content_base64 column is already inside data.sql.
const keys = d1(
	'SELECT storage_key FROM email_attachments WHERE storage_key IS NOT NULL'
).map((r) => r.storage_key);

let saved = 0;
const failed = [];
for (const key of keys) {
	const target = join(dir, 'attachments', key);
	mkdirSync(dirname(target), { recursive: true });
	try {
		wrangler(['r2', 'object', 'get', `${BUCKET}/${key}`, '--remote', '--file', target]);
		saved += 1;
	} catch {
		failed.push(key);
	}
}
console.log(`  r2      ${saved}/${keys.length} attachments`);

writeFileSync(
	join(dir, 'MANIFEST.json'),
	JSON.stringify(
		{
			created: new Date().toISOString(),
			database: DATABASE,
			bucket: BUCKET,
			tableOrder: order,
			rows: Object.fromEntries(order.map((t) => [t, rows.get(t).length])),
			attachments: { expected: keys.length, saved, failed }
		},
		null,
		2
	) + '\n'
);

// The restore is two ordered steps and a check. Ship the instructions with the
// backup -- whoever needs them will not have this repo to hand.
writeFileSync(
	join(dir, 'RESTORE.md'),
	`# Restoring this backup

Order matters: the whole schema has to exist before any row lands.

    wrangler d1 execute <TARGET_DB> --remote -y --file schema.sql
    wrangler d1 execute <TARGET_DB> --remote -y --file data.sql

Then prove it, rather than assume:

    wrangler d1 execute <TARGET_DB> --remote \\
      --command "PRAGMA foreign_key_check"

An empty result means every reference resolved. Row counts are in
MANIFEST.json.

Attachments go back with:

    wrangler r2 object put ${BUCKET}/<key> --remote --file attachments/<key>

where <key> is the path under attachments/, which is also
email_attachments.storage_key.
`
);

if (failed.length) {
	console.error(`\n${failed.length} attachment(s) could not be fetched:`);
	for (const key of failed) console.error(`  ${key}`);
	process.exit(1);
}
console.log('\nDone.');
