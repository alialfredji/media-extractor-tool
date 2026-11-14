# Private domain and remote MCP

The permanent deployment uses an authentication boundary separate from the
loopback-only extractor process. It does not disable preview expiry validation.

Traffic: Cloudflare Tunnel -> platform Caddy -> public edge -> isolated service.
Only the public edge joins `personal-server-edge`; the extractor and its OAuth
gateway share an internal namespace. Node remains bound to namespace loopback.
Provider and JWKS HTTPS traffic uses the restricted egress relay.

`public-edge.Caddyfile` requires `EXTRACTOR_DOMAIN` and an owner-generated
`EXTRACTOR_PASSWORD_HASH`. Browser access uses HTTPS Basic authentication. MCP
and bearer-authenticated API/media access use the production OAuth gateway.
Unknown hosts and foreign browser origins are rejected before internal Host and
Origin normalization. Credentials and proxy identity headers are not forwarded
to the extractor. Normal asset routes remain authenticated. `/api/media/…`
accepts only GET/HEAD with a valid per-asset HMAC signature and absolute expiry,
issued by an authenticated `read_asset` call. These private capability links
expire within ten minutes (or sooner with the asset/preview), need no additional
credentials, cannot authorize extraction or other API calls, and stop working
after an extractor restart. The gateway delegates only the exact signed-link
shape; the extractor validates signatures before serving bytes. Treat these links
as private and keep them out of public logs, PRs and analytics. Responses use
`no-store`, `no-referrer` and `noindex`.

Run the gateway from the same locked application image:

```sh
node --import tsx scripts/production/gateway.ts
```

Mount an operator-owned, read-only JSON file at `/run/config/oauth.json`:

```json
{
  "origin": "https://extractor.example.com",
  "issuer": "https://auth.example.com/realms/personal",
  "jwksUri": "https://auth.example.com/realms/personal/protocol/openid-connect/certs",
  "ownerSub": "the-exact-owner-subject",
  "scope": "media:extract",
  "proxy": "http://egress:3128"
}
```

The gateway verifies RS256 signatures, issuer, resource audience, owner subject,
required scope, expiry and issued-at time on each request. Wrong credentials
produce a discovery challenge without revealing token validation details. JWTs
issued for Later are rejected. Scoped tokens cover `/mcp` and its API/media
resources; they do not authorize arbitrary upstreams or web routes.

Set `PREVIEW_PUBLIC_HOST=https://extractor.example.com` on the loopback extractor
to publish correctly authenticated MCP resource URLs. This sets the resource
origin only: do not set `EXTRACTOR_PUBLIC_ORIGIN` or `EXTRACTOR_HOST=0.0.0.0` to
bypass the remote preview requirements.

## Existing Keycloak service

Reuse the existing personal-server Keycloak issuer and owner identity. Create
separate confidential clients for ChatGPT and Claude, with authorization-code
flow, mandatory PKCE S256, no password/implicit/service-account grants and exact
provider callback URIs. Add a client-specific `media:extract` scope with an access
token audience mapper targeting `https://extractor.example.com/mcp`. Do not add
this mapper to shared realm defaults or Later clients.
Include Keycloak's standard subject mapper in that scope so access tokens carry
the owner subject even when the new client has no shared default scopes.

This integration uses predefined client credentials, not anonymous dynamic
registration. In each AI client's advanced OAuth settings, use its own client ID
and secret from the operator's restricted onboarding file. Never place secrets
in server URLs, source control or logs. Keycloak authenticates the existing owner
account; other users are rejected by the resource server even if they sign in.

If a client supplies a callback URI different from the configured one, verify
that exact URI against the current provider documentation before adding it.
Never allow arbitrary redirect hosts. Refresh tokens follow the issuer's policy.
Real client consent/tool calls must be verified separately from protocol tests.

## Activation and rollback

Build and test a pinned, reviewed release. Record the previous Compose config,
images, route, startup registration and ownership of new Keycloak objects. Test
the gateway on the isolated network before adding public routing. Publish only
after anonymous API/MCP/normal-asset denial, signed media expiry/tampering checks,
owner token validation, discovery and live
media checks pass. A login page or metadata response alone is not an application
health check.

Rollback removes only the app's public route, restores its prior config/image and
verifies local access. Retain app state and unrelated platform services. Remove
only newly recorded Keycloak clients/scope after confirming nothing uses them.
