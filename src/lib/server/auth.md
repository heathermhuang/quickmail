# auth.md

How an AI agent gets access to a Quickinbox mailbox on {origin}, through the
hosted MCP server (`{origin}/mcp`) or the REST API (`{origin}/api/`). The
resource server and the authorization server are both {origin}. Follow the
steps top to bottom. If anything here disagrees with
`/.well-known/oauth-protected-resource`, that metadata wins.

## 1. Discover

```http
GET /.well-known/oauth-protected-resource/mcp
```

```json
{
  "resource": "{origin}/mcp",
  "resource_name": "Quickinbox MCP",
  "authorization_servers": ["{origin}"],
  "scopes_supported": ["mail:read", "mail:send"],
  "bearer_methods_supported": ["header"]
}
```

```http
GET /.well-known/oauth-authorization-server
```

The `agent_auth` block names `identity_endpoint`
(`{origin}/agent/identity`), `claim_endpoint`
(`{origin}/agent/identity/claim`) and `identity_types_supported:
["anonymous"]`. `grant_types_supported` includes
`urn:ietf:params:oauth:grant-type:jwt-bearer` and
`urn:workos:agent-auth:grant-type:claim`.

## 2. Pick a method

- **anonymous** (agent-led): register with no account, then ask the mailbox
  owner to claim you. The owner approves in a browser by typing a code you
  show them. Use this when you can talk to the owner but cannot open a browser
  redirect yourself.
- **OAuth 2.1 authorization code with PKCE**: the standard flow for MCP
  clients that can handle a browser redirect. See section 8.
- **API key**: a key the owner created under Settings works as a bearer token
  on `/mcp` and `/api/*`. Use it when the owner hands you one.

`identity_assertion` (ID-JAG) and `service_auth` registrations are not
supported. Every token belongs to one human mailbox owner.

## 3. Register (anonymous)

```http
POST /agent/identity
Content-Type: application/json

{ "type": "anonymous" }
```

```json
{
  "registration_id": "reg_…",
  "registration_type": "anonymous",
  "identity_assertion": "eyJ…",
  "assertion_expires": "2026-12-05T00:00:00.000Z",
  "pre_claim_scopes": [],
  "claim_url": "{origin}/agent/identity/claim",
  "claim_token": "clm_…",
  "claim_token_expires": "2026-12-05T00:00:00.000Z",
  "post_claim_scopes": ["mail:read", "mail:send"]
}
```

Keep `claim_token` in memory; it is shown once. Before a claim the identity
has no access at all (`pre_claim_scopes` is empty). Registration is limited
to 5 per hour per address (`429 rate_limited`).

## 4. Claim ceremony

Ask the owner for the email address of their mailbox here, then:

```http
POST /agent/identity/claim
Content-Type: application/json

{ "claim_token": "clm_…", "email": "owner@example.com" }
```

```json
{
  "registration_id": "reg_…",
  "claim_attempt_id": "cla_…",
  "status": "initiated",
  "expires_at": "2026-12-05T00:00:00.000Z",
  "claim_attempt": {
    "user_code": "482913",
    "expires_in": 600,
    "verification_uri": "{origin}/agent/claim?attempt=cla_…",
    "interval": 5
  }
}
```

Show the owner `verification_uri` and `user_code` in one message. They sign in
as that email, type the code, choose `mail:read` and optionally `mail:send`,
and approve. The code is never emailed. Calling the claim endpoint again
replaces the attempt and invalidates the old link and code.

Errors: `invalid_claim_token` (400), `claimed_or_in_flight` (409),
`claim_expired` (410, register again).

## 5. Exchange the claim

Poll the token endpoint every `interval` seconds:

```http
POST /oauth/token
Content-Type: application/x-www-form-urlencoded

grant_type=urn:workos:agent-auth:grant-type:claim&claim_token=clm_…
```

While waiting: `{"error": "authorization_pending"}`. Once approved:

```json
{
  "access_token": "qi_mcp_…",
  "token_type": "Bearer",
  "expires_in": 3600,
  "refresh_token": "qi_rt_…",
  "scope": "mail:read",
  "identity_assertion": "eyJ…",
  "assertion_expires": "2027-01-03T00:00:00.000Z"
}
```

The claim token works once. Refresh with `grant_type=refresh_token` and
`client_id=<registration_id>`, or exchange the new identity assertion for
fresh tokens:

```http
POST /oauth/token
Content-Type: application/x-www-form-urlencoded

grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=eyJ…
```

Only the assertion returned after the claim is accepted; the pre-claim one is
not.

## 6. Use the access_token

```http
POST /mcp
Authorization: Bearer <access_token>
Content-Type: application/json
```

The same header works on the REST API, for example `GET /api/mail?view=inbox`.

## 7. Errors

- `authorization_pending`: keep polling. `slow_down`: add 5 seconds to the
  interval.
- `expired_token`: the code or claim window expired; call the claim endpoint
  again, or register again after 24 hours.
- `access_denied`: the owner declined. Do not retry without asking them.
- `401` with `WWW-Authenticate: Bearer resource_metadata="…"` on `/mcp`: the
  token is missing, invalid, expired or revoked.
- `403`: the token lacks the scope, or the daily send cap was reached.

Unauthenticated API calls always get JSON, never a login page.

## 8. OAuth authorization code (for MCP clients)

Register at `POST /oauth/register` (RFC 7591, public clients only), send the
owner to `/oauth/authorize` with PKCE S256 and `resource={origin}/mcp`, then
exchange the code at `/oauth/token` with `grant_type=authorization_code`.

## 9. Revocation

```http
POST /oauth/revoke
Content-Type: application/x-www-form-urlencoded

token=<access_or_refresh_token>
```

Always returns `200`. The owner can disconnect any agent under Settings →
Connections, which also revokes its identity assertion immediately.
