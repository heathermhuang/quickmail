-- Anonymous agent identities (auth.md, workos.com/auth-md).
--
-- Fork-only migration. It first shipped as 0031_agent_identities.sql, which
-- collided with upstream 0031_managed_domains.sql. D1 tracks migrations by
-- filename, so a database that ran the old name runs this one again: IF NOT
-- EXISTS makes that a no-op. Fork migrations live at 9001+ so upstream numbers
-- never collide again.
--
-- An agent registers with no account, receives a claim token, and asks the
-- mailbox owner to claim it: the owner signs in, types a 6-digit code the agent
-- showed them, and picks scopes. Until then the identity can do nothing. After
-- the claim, the agent redeems the claim token once for ordinary OAuth tokens
-- (oauth_grants, client_id = this id). Secrets are stored as SHA-256 hashes.
CREATE TABLE IF NOT EXISTS agent_identities (
	id                  TEXT PRIMARY KEY,
	claim_token_hash    TEXT NOT NULL UNIQUE,
	-- Outer window: the identity must be claimed before this or it is dropped.
	claim_expires_at    TEXT NOT NULL,
	-- The current claim attempt. A new attempt replaces the old one.
	email               TEXT COLLATE NOCASE,
	attempt_id          TEXT UNIQUE,
	user_code_hash      TEXT,
	attempt_expires_at  TEXT,
	attempt_failures    INTEGER NOT NULL DEFAULT 0,
	last_polled_at      TEXT,
	-- Set when the owner approves.
	user_id             TEXT REFERENCES users(id) ON DELETE CASCADE,
	scope               TEXT,
	claimed_at          TEXT,
	-- The claim token may be exchanged for tokens once.
	redeemed_at         TEXT,
	-- Owner declined, or later disconnected the agent.
	revoked_at          TEXT,
	created_at          TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_agent_identities_user ON agent_identities(user_id);
