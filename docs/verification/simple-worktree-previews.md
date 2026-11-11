# Simple worktree previews — verification

Date: 11 November 2026. Issue #24. Owner: implementing Codex agent.
Base: `e4374fdb9cf1f81bafe146ad4d924372fb895d7f`; branch `feat/simple-worktree-previews`.
Implementation checkout: `/Users/alialfredji/dev/projects/media-extractor-tool-simple-previews`.

## Environment and decisions

- NVM Node 24.19.0/npm 11.17.0 on the development Mac. Homebrew Node 24 has a
  missing simdjson library; left unchanged. Node 26.13 also runs but selects npm 12.
- mac13 has managed Node 26.12.1 and cloudflared in `/usr/local/bin`;
  explicit PATH is needed. Existing Hermes runtime and private DM adapter found.
- Detached supervisors run trusted worktree code on the host; remote-container
  requirements in `runtime.ts` remain unchanged. Separate per-preview budget dirs
  retain explicit speech settings and never automatically enable cloud speech.
- Refresh deliberately restarts app processes for config/dependency consistency,
  retaining the tunnel process and URL. It reports the interruption.
- Controller/enrollment/feedback/scheduler code and exclusive tests removed.
  Hermes adapter tests migrated. Relay policy/tests and Docker/Compose assets
  retained for shared remote-runtime coverage and existing installations.
- Active instructions migrated to `docs/previews.md`. Old preview runbook,
  implementation evidence and related plans explicitly marked historical.

## Evidence so far

- `npm run check`: passed on the development Mac before final lifecycle hardening;
  full final check will be recorded below. Fixture results are not live provider proof.
- Gateway fixtures: fragment exchange, secure cookie, wrong origins, anonymous
  assets/API/MCP denial, expiry and renewal-cookie rejection; authenticated
  WebSocket upgrade allowed, anonymous/cross-origin upgrade denied.
- Real development Mac Quick Tunnel: authenticated browser, fragment removed,
  browser refresh, API health 200, two HMR WebSocket connections across reloads.
  Desktop/390px screenshots in ignored `data/verification/local-preview-*.png`.
- Missing notification configuration reported separately from ready serving.
- Initial tests exposed npm command-title mutation; ownership now uses live
  process start time/group identity with a stable owned group leader. Earlier
  test groups were identified by start time and retired individually.

## Pending gates

Final lifecycle/concurrency/build/provider/mac13/Hermes evidence is being collected.
Maintainer must open the private link, request a genuine revision and confirm its
refreshed preview/notification. No acceptance or receipt is fabricated.

Legacy runtime inventory (read-only): scheduler
`com.alfredji.media-extractor-preview-review` loaded without PID; Compose project
`extractor-main-preview` app/gateway/egress active. No legacy services, routes,
credentials, installations or worktrees retired. Section 8 remains gated on
maintainer acceptance; no retirement backup exists yet. Shared services unchanged.
