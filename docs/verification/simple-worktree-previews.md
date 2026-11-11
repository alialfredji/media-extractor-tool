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

## Automated and live evidence

`npm run check` passed on the final code candidate (11 November, 23:52 Stockholm):
TypeScript, ESLint, formatting, 117 Vitest tests, four Hermes adapter tests, three
retained egress tests, production build, 20 browser tests and gitleaks 8.30.1.
No leaks found. Fixtures do not establish live provider reliability.

| Area                     | Observed result                                                                                                                                                                                                                                                  |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gateway                  | Anonymous UI assets/API/MCP denied; wrong origin and wrong grant rejected; secure cookie exchange; renewed deadline invalidates prior cookie; expired grant rejected; authenticated WebSocket upgrade allowed and anonymous/foreign-origin upgrades denied.      |
| Reopened links           | Real browser clears fragments on initial and existing-cookie links at `/`, `/index.html`, and encoded HTML paths before app modules. Gateway inserts the existing access bootstrap into bounded HTML responses; media responses remain streamed.                 |
| Development              | Real CSS edit visible through HMR; real API source edit observed through watcher restart. Both temporary test edits restored. Browser reload works; no stale built UI in dev.                                                                                    |
| Concurrency              | Two real worktrees served distinct public URLs, API/UI/gateway ports and data paths. Both own grants returned 200; each other's grants returned 401. Refresh preserved primary URL and expiry.                                                                   |
| Expiry                   | Secondary extended to 10 seconds, reached `expired`, had no owned processes and removed its private grant; primary health remained 200.                                                                                                                          |
| Process lifetime         | Previews remained healthy after invoking shell commands ended. Killing the verified test npm child caused `failed_child_exit`, removed all owned groups and revoked access. Stable child group leaders also terminate their group if supervisor IPC disconnects. |
| Partial startup          | Removing cloudflared from test PATH produced `failed_starting_tunnel` and zero retained owned processes. No existing port owners were killed.                                                                                                                    |
| Build                    | Independent worktree `up --mode build --ttl 3m` served authenticated health and reported build mode, with API/UI using the built server port.                                                                                                                    |
| State/transport fixtures | Private file/directory permissions, allocation lock contention and timeout, invalid CLI/TTL combinations, occupied-port avoidance, unavailable/failed/malformed/successful/timeout transport outcomes. Timeout stays uncertain and is not automatically retried. |
| Hermes                   | mac13 initial send succeeded to the approved private Slack DM, receipt `1794437088.551669`. Development Mac SSH adapter also succeeded, receipt `1794437205.632109`. These prove transport send, not recipient acceptance.                                       |
| mac13 browser            | Public authenticated browser and refresh, desktop/390px layout, extraction and downloads verified. [Desktop](simple-preview-desktop.png), [phone](simple-preview-phone.png). Screenshots contain no credentials.                                                 |
| MCP                      | Real SDK client connected through the protected public gateway and listed all 12 tools, including legacy `extract_youtube`. This is scripted protocol evidence, not native-client proof.                                                                         |

Live public sample: `https://www.youtube.com/watch?v=jNQXAC9IVRw` (Me at the zoo).
Extraction returned 200. Real thumbnail download returned 20,969 bytes, JPEG,
480×360 decoded by Sharp. Real video download returned 745,940 bytes, MP4,
320×240 H.264/AAC, 19.063 seconds. `ffprobe` inspected streams and `ffmpeg -v error
-i data/verification/mac13-live.mp4 -f null -` decoded the full file successfully.
No paid speech was enabled. Local downloaded files remain in ignored
`data/verification/`; screenshots above are checked in as visual evidence.

One secondary Quick Tunnel stayed unreachable during public readiness, returning
`failed_verifying`; it was not reported ready or notified. A later fresh tunnel
passed. Quick Tunnel availability remains a network dependency.

Follow-up lifecycle checks on code `84b8025` passed: app+gateway refresh retained
the tunnel URL and original expiry; killing only the verified cloudflared child
retired the entire test runtime with `failed_child_exit` and zero owned processes.
A deliberately stale saved PID pointing to a live unrelated test sleep process
was left untouched by stop. Saved PIDs are never used for signalling.

Final mac13 code `84b8025`: `https://cups-repeat-ties-jim.trycloudflare.com`, expiry
13 November 2026 at **23:53:31 Europe/Stockholm** (`2026-11-13T22:53:31.181Z`).
Restart was required for supervisor changes, so the URL changed as documented.
Updated private Hermes send succeeded, receipt `1794437643.567989`, same approved
private DM. Final docs-only refresh is recorded in the PR handoff.

## Remaining acceptance and retirement

PR #25 is draft and unmerged. Initial private notification and agent-requested
refresh verification do not substitute for maintainer feedback. The maintainer
must open the private link, request a genuine revision and confirm its refreshed
preview/notification. The question is pending in the same conversation.

Legacy runtime inventory (read-only): scheduler
`com.alfredji.media-extractor-preview-review` loaded without PID; Compose project
`extractor-main-preview` app/gateway/egress active. No legacy services, routes,
credentials, installations or worktrees retired. Section 8 remains gated on
maintainer acceptance; no retirement backup exists yet. Shared services unchanged.

## Old-flow reference inventory

- Migrated active instructions: root AGENTS/CONTRIBUTING/README, environment,
  review and platform-development guides, delivery skill and PR template.
- Removed implementation: controller, enrollment, feedback, installation and
  scheduler modules, operator example, exclusive deployment-test wiring/tests.
- Preserved as explicitly historical: preview-review-loop,
  feedback-loop-implementation, private-browser-access-verification,
  feedback-loop-review-blocker, issue-18-verification, pr-13-description,
  linkedin-handoff and previous preview plans.
- Retained functional assets: isolated relay plus tests and container build/Compose
  files, with their continued ownership documented in deploy/README.md.
