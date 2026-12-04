# auth.md

How an AI agent gets a token for the Quickinbox mailbox API and MCP server on
this host. Follow the steps top to bottom. If anything here disagrees with
`/.well-known/oauth-protected-resource`, that metadata wins.

## 1. Discover

```http
GET /.well-known/oauth-protected-resource/mcp
```

```json
{
  "resource": "{origin}/mcp",
  "authorization_servers": ["{origin}"],
  "scopes_supported": ["mail:read", "mail:send"],
  "bearer_methods_supported": ["header"]
}
```

The authorization server metadata is at `/.well-known/oauth-authorization-server`.
Every endpoint below comes from it.

## 2. Pick a method

- **OAuth 2.1 authorization code with PKCE (S256).** The only grant for new
  clients. The mailbox owner approves the agent in a browser once.
- **API key.** A key the owner created under Settings works as a bearer token
  on `/mcp` and `/api/*` with no OAuth flow. Use it when the owner hands you one.

There is no client-credentials grant and no agent-to-agent claim ceremony:
every token belongs to one human user.

## 3. Register

```http
POST /oauth/register
Content-Type: application/json

{
  "client_name": "My agent",
  "redirect_uris": ["http://127.0.0.1:8765/callback"],
  "token_endpoint_auth_method": "none"
}
```

The response carries `client_id`. Only public clients are supported, so there
is no client secret.

## 4. Authorize

Send the user to:

```http
GET /oauth/authorize?response_type=code&client_id=<client_id>
    &redirect_uri=<redirect_uri>&scope=mail:read%20mail:send
    &code_challenge=<S256>&code_challenge_method=S256
    &resource={origin}/mcp&state=<state>
```

Ask only for the scopes the task needs. The user signs in and approves; the
browser returns to `redirect_uri` with `code`, `state` and `iss`.

## 5. Exchange the code

```http
POST /oauth/token
Content-Type: application/x-www-form-urlencoded

grant_type=authorization_code&code=<code>&client_id=<client_id>
&redirect_uri=<redirect_uri>&code_verifier=<verifier>&resource={origin}/mcp
```

```json
{
  "access_token": "…",
  "token_type": "Bearer",
  "expires_in": 3600,
  "refresh_token": "…",
  "scope": "mail:read mail:send"
}
```

Refresh with `grant_type=refresh_token`. Refresh tokens rotate; keep the newest.

## 6. Use the access_token

```http
POST /mcp
Authorization: Bearer <access_token>
Content-Type: application/json
```

The same header works on the REST API, for example `GET /api/mail?view=inbox`.

## 7. Errors

- `401` with `WWW-Authenticate: Bearer resource_metadata="…"`: no token, or
  the token is invalid, expired or revoked. Re-run from step 1.
- `403`: the token lacks the scope, or the daily send cap was reached. The
  JSON body says which.
- `invalid_scope` from `/oauth/token`: only `mail:read` and `mail:send` exist.

Unauthenticated API calls always get JSON, never a login page.

## 8. Revocation

```http
POST /oauth/revoke
Content-Type: application/x-www-form-urlencoded

token=<access_or_refresh_token>&client_id=<client_id>
```

Always returns `200`. Users can also revoke any agent under Settings →
Connections, which takes effect immediately.
