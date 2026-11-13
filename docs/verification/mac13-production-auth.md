# Permanent origin authentication — implementation evidence

Part of [issue #37](https://github.com/alialfredji/media-extractor-tool/issues/37)
and [draft PR #38](https://github.com/alialfredji/media-extractor-tool/pull/38).
This is code and fixture evidence, not a deployed endpoint.

## Behavior

`EXTRACTOR_AUTH_MODE=cloudflare` enables a deliberate permanent runtime mode.
It requires production Node mode, a canonical HTTPS origin, full revision SHA,
explicit absolute data directory, loopback listener/proxy, one Access issuer,
one application AUD and one owner email. It rejects preview credentials, expiry,
resource hosts and development settings. Existing local/preview configuration,
including its seven-day expiry and isolated egress requirement, is preserved.

The HTTP app validates the Cloudflare assertion signature with RS256 and the
configured team's signing keys. It checks issuer, audience, expiry, issue time,
subject, app token type and exact owner identity. Assertion lifetime and maximum
age are bounded to 15 minutes, with five seconds clock tolerance. Configure the
Access application session duration accordingly; the Managed OAuth opaque access
token lifetime is a separate edge setting that also needs verification.

Cookie contents, unsigned email headers and bearer credentials supplied directly
to the origin do not authenticate a request. Managed OAuth bearer tokens are
opaque: Cloudflare resolves them at the edge and supplies the signed assertion.
All web/API/MCP/media routes sit behind origin validation, authentication and
existing Host/Origin checks. Preview and production authentication cannot coexist.

The two public protected-resource metadata paths contain only the canonical MCP
resource and authorization-server origins. They execute no extraction and reveal
no files or identity. These standard discovery documents are the intentional
exception to anonymous data denial. Unauthorized data requests advertise this
metadata in a `WWW-Authenticate` challenge. The Cloudflare edge must publish and
serve its actual authorization-server metadata; the app does not implement an
OAuth authorization server, registration service or token issuer.

Signing keys are fetched only from the configured Cloudflare team endpoint via
the required egress proxy. Retrieval rejects redirects and responses above 64 KiB,
has a five-second deadline, caches keys for ten minutes, and rate-limits missing-key
refresh to 30 seconds. The relay can explicitly allow one Cloudflare team host;
there is no Cloudflare suffix wildcard. Its existing destination IP/DNS checks
continue to apply. Native relay binding can be explicitly restricted to loopback.
Network enforcement against direct proxy bypass is still a separate native gate.

Configuration examples are in [production.env.example](../../deploy/native/production.env.example).
They contain no credentials and intentionally fail until deployment-specific
values replace placeholders. No installer or launchd service is supplied yet.

## Fixture validation

New tests cover signature forgery, wrong issuer/audience/identity, missing claims,
expired/future tokens, excess lifetime, unsigned request headers, protected web/API/
MCP/asset paths, real HTTP handler ordering, Host validation and discovery methods.
Key transport fixtures cover proxy use, cache hits, key rotation/cooldown,
redirects, unavailable keys, malformed JSON and oversized responses.
Egress fixtures reject alternate team hosts, suffix confusion and invalid signing
key host configuration. Full `npm run check` passed under Node 24.20.0/npm 11.20.0:
269 Vitest tests across 33 files, 40 Playwright tests, 8 notification tests,
6 egress tests, native parser/preflight tests, types, lint, formatting, browser
build and gitleaks 8.30.1. The signed native experiment remains a separately
recorded opt-in test, not production acceptance evidence.

Focused standard-depth security review covered `1b0f202a00d1f44ec2b4579408a84b58382eb433`
plus these auth changes, including untracked new files, before commit. The same
implementer traced request headers through verification to HTTP/MCP dispatch and
traced key fetching through the constrained relay. No confirmed security findings;
verification remains incomplete for actual Cloudflare assertions/OAuth and native
enforcement. This was not an independent audit or deployment approval.

## Deployment state and remaining gates

The owner approved `extractor.alfredji.com` and supplied the exact allowed login
identity privately. No identity address or management credential is committed in
the example or evidence. The application is not yet installed or exposed there.

The current agent and login shell have no Cloudflare management token or standard
cloudflared management certificate. Plugin discovery found no Cloudflare plugin.
No connected browser session was available; an Orca Cloudflare sign-in tab is
open for owner participation. No account, Access policy, tunnel or DNS record was
created, replaced or deleted. Existing connector credentials, if present, do not
implicitly authorize a new tunnel or Access application.

The local read-only privileged PF report is still absent. Native containment,
the full installer, root registrations and useful client tests remain pending.
No unsupported sandbox tooling, anonymous fallback or temporary preview was used
as production hosting. Cloudflare Managed OAuth's actual discovery issuer,
resource handling, callbacks, PKCE, registration, refresh and revocation need live
testing. The metadata uses the application origin for Cloudflare's authorization
server as documented; validate the actual edge discovery response before use.

ChatGPT browser/desktop, Claude browser/desktop and CLI clients have not been
connected. Their text and media behavior remains unproved. Creating an HTTPS
endpoint or passing these fixtures cannot establish that matrix.

Sources read: [Cloudflare Managed OAuth](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/managed-oauth/),
[Access assertion validation](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/),
[OpenAI plugin authentication](https://developers.openai.com/plugins/build/auth)
and [custom MCP server setup](https://developers.openai.com/api/docs/guides/custom-mcp-server).
