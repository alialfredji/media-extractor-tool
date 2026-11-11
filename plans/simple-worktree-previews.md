# Simple worktree previews — implementation and acceptance plan

Status: implemented; maintainer accepted the preview and authorized retirement on 12 November. Requested three-hour default delivered; legacy retirement verified. PR remains unmerged.
Owner: Codex implementing agent, issue #24. Maintainer: Ali.
Base: `e4374fdb9cf1f81bafe146ad4d924372fb895d7f` (current origin/main).
Branch: `feat/simple-worktree-previews`. Checkout: `/Users/alialfredji/dev/projects/media-extractor-tool-simple-previews`.
Original planning checkout and other worktrees are preserved.
Implementation is in draft PR #25. See [dated verification](../docs/verification/simple-worktree-previews.md). Sections 1–6 are implemented. Section 7 includes the requested three-hour revision and private delivery. Section 8 is complete; see dated verification and recovery path. Refreshed-notification acknowledgment is not assumed.
Prepared 11 November 2026. This plan replaces the preview-controller direction
for this task. Issues #19 and #21 are reference history only: do not inspect,
extend, coordinate with, or depend on their implementations. Ali will discard
#19's work and close the issues as appropriate. Do not delete his worktrees.

## Outcome and boundaries

When Ali asks for a preview, any agent invokes a deterministic command in the
current worktree. It starts local development, creates a protected Cloudflare
Quick Tunnel, verifies access, and sends the private link through Hermes.
Default lifetime: 3 hours. Production build mode is explicit. Feedback is an
ordinary conversation with the agent; requested revisions refresh the existing
preview and send its link again. No automatic startup on pushes or PR events.

Each worktree has independent ports, data, access and URL. Another worktree never
replaces it. No eight-slot scheduler, agent dispatcher, build queue, PR enrollment,
CI polling, deployment controller or notification outbox. Normal engineering
checks and maintainer merge approval remain. Runtime state and process supervision
are needed only to start, inspect, refresh, expire and stop owned previews.

This document authorizes no immediate operational changes: implementation,
delivery and retirement happen in the sequence below. The requested final delivery
includes a PR, working preview and private Hermes notification. Do not merge
without Ali's approval. Do not claim receipt until supported by transport evidence
and, for end-to-end acceptance, Ali's confirmation.

## 1. Establish the implementation checkout

- [ ] Read root AGENTS.md, CONTRIBUTING.md and applicable nested instructions.
      Read project DESIGN.md and Codex-home DESIGN.md before any UI change.
- [ ] Inspect current main, dirty files, open PRs and relevant runtime ownership.
      Preserve others' edits. Use an isolated branch/worktree, proposed branch
      `feat/simple-worktree-previews`; do not implement on this planning checkout.
- [ ] Create a narrowly scoped implementation issue from this plan to satisfy
      CONTRIBUTING, or use a newly assigned issue explicitly covering this plan.
      It must not be #19 or #21. Link the plan rather than duplicating its details.
- [ ] Carry this plan into that branch and record starting revision and ownership.
- [ ] Inspect Node/npm/cloudflared/Hermes availability on both machines. Do not
      silently install or upgrade unrelated tools. Report missing prerequisites.

Acceptance: isolated checkout, named owner and issue, clean starting evidence,
and no mutation of unrelated branches or services.

## 2. Read these concrete starting points

| Location                                                                                                                               | Purpose and action                                                                                                                                        |
| -------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `package.json`                                                                                                                         | Add preview command; later remove only retired deployment test wiring.                                                                                    |
| `scripts/preview.ts`                                                                                                                   | Existing HTTP proxy/gateway; replace legacy unlock-path entry point with protected fragment access. Inspect streaming, headers and shutdown before reuse. |
| `apps/server/src/access.ts`, `access.test.ts`                                                                                          | Reuse token exchange, cookie, origin and expiry protection; keep application behavior intact.                                                             |
| `apps/server/src/runtime.ts`, `runtime.test.ts`                                                                                        | Existing API port/data configuration and remote-runtime constraints. Preserve remote protections; do not weaken them to make dev mode start.              |
| `apps/web/vite.config.ts`                                                                                                              | Currently fixes UI port 5173 and API/MCP proxy to 4310. Parameterize per-preview ports and exact allowed host.                                            |
| `apps/server/src/index.ts`, `http.ts`, `mcp.ts`                                                                                        | Check listen/shutdown, route coverage and artifact streaming. Change only where required.                                                                 |
| `tests/preview.test.ts`, `tests/browser/access.spec.ts`                                                                                | Extend gateway, sign-in, expiry and browser checks.                                                                                                       |
| `deploy/private_notify.py`, `deploy/test_private_notify.py`                                                                            | Extract the small Hermes send adapter before deleting controller-only code; preserve secret-safe handling.                                                |
| `deploy/controller.py`, `feedback.py`, `enroll.py`, `installation.py`, `install_schedule.py`                                           | Retire controller-only responsibilities and their exclusive tests.                                                                                        |
| `deploy/Dockerfile`, `compose.yaml`, `egress.py`                                                                                       | Audit references first. Preserve shared/product-use functionality; delete only preview-exclusive artifacts.                                               |
| `AGENTS.md`, `CONTRIBUTING.md`, `README.md`, `docs/environment.md`, `docs/review.md`, `.agents/skills/media-extractor-review/SKILL.md` | Replace old mandatory orchestration instructions with the new command flow.                                                                               |
| `docs/preview-review-loop.md`, `docs/feedback-loop-implementation.md`, old preview plans                                               | Replace active runbook; mark historical evidence/plans superseded rather than silently presenting them as current.                                        |
| `.github/pull_request_template.md`, `.github/workflows/check.yml`                                                                      | Preserve useful test/review guidance; remove retired-controller dependencies only.                                                                        |

mac13 evidence already inspected read-only:

- `/Users/admin/.hermes/cache/scratch/pr23-local-preview.py`: working prototype.
  It uses build/start, fixed ports 4310/4311, a one-hour Quick Tunnel, protected
  fragment access and process supervision. Generalize; do not copy its fixed
  paths, PR metadata, credentials or one-off tool environment.
- `/Users/admin/.hermes/cache/scratch/pr23-local-preview/`: runtime evidence.
  Inspect safe status/browser/delivery metadata only. Never print `access.json`,
  `open-preview.txt`, cookies or token-bearing logs.
- Hermes session `20261111_145352_38e333c0` in
  `/Users/admin/.hermes/state.db`: historical browser verification and private
  delivery. Read via a read-only SQLite connection; select relevant messages and
  redact URLs/credentials before output. Historical results are not new proof.
- `/Users/admin/dev/personal-server/apps/media-extractor/`: old controller
  installations, repo, worktrees and state. Inspect exact ownership before cleanup.
- `~/Library/LaunchAgents/com.alfredji.media-extractor-preview-review.plist`:
  old scheduler. Observed loaded without a running PID; recheck before retirement.
- Docker project `extractor-main-preview`: app/gateway/egress observed running.
  Preserve until the replacement has passed its first real review.

## 3. Implement the command and small runtime

Proposed files: `scripts/preview/cli.ts`, `runtime.ts`, `state.ts`, `gateway.ts`,
`notify.py`, and focused colocated tests. Consolidate files if simpler; do not
introduce a plugin framework. Add `preview` to root package scripts.

```sh
npm run preview -- up
npm run preview -- up --mode build
npm run preview -- refresh
npm run preview -- status --json
npm run preview -- extend --ttl 48h
npm run preview -- stop
```

- [ ] Resolve identity from canonical worktree path, not branch name alone.
      Keep one active preview per worktree. Default TTL 3h; allow shorter TTL for
      tests. Repeated `up` reuses a healthy preview without extending expiry.
- [ ] Allocate separate API/UI/gateway loopback ports under a short allocation
      lock. Use strict binding and bounded retry on races; never kill a port owner.
- [ ] Store state outside Git, proposed
      `~/.local/state/media-extractor-previews/<worktree-id>/`. Directories 0700,
      private files 0600. Separate artifact and speech-budget directories per
      preview. Preserve explicit speech settings; do not enable paid providers.
- [ ] Track canonical path, branch, HEAD, dirty status, mode, ports, public origin,
      absolute expiry, owned process identities and delivery result. Dev status
      describes a mutable worktree, not an immutable deployed SHA.
- [ ] Start `npm run dev` by default, configured through environment variables.
      Build mode runs `npm run build` then `npm start`. Keep standalone defaults.
- [ ] Use cloudflared Quick Tunnel, explicitly avoiding inherited named-tunnel
      configuration, aimed only at the protected gateway. Leave existing shared
      tunnel processes, DNS and Caddy untouched. Discover its URL with a timeout.
- [ ] Supervise children independently of the invoking shell/agent session.
      Bound logs and startup waits. On failure terminate only owned children and
      leave a useful failure stage. Validate process identity before signalling;
      stale PID reuse must never kill an unrelated process.
- [ ] Store private link in a protected file; normal stdout/JSON contains only
      plain URL, expiry, source, status and private-file path. No bearer tokens in
      arguments, logs, PR comments, screenshots or source files.
- [ ] Define restart behavior: laptop sleep may interrupt reachability; after
      wake enforce absolute expiry immediately. Reboot may require explicit `up`;
      do not add automatic launch-at-login unless separately requested. Status
      must report unavailable/stopped rather than infer health from a saved PID.

Acceptance: two worktrees start simultaneously with distinct URLs/ports/data;
repeat invocation is safe; ending the launching agent session does not kill them.

## 4. Protect development traffic and implement lifecycle

- [ ] Put existing fragment exchange/cookie authentication before all UI modules,
      API, MCP and artifact traffic. Do not expose raw Vite or API ports remotely.
- [ ] Authenticate WebSocket upgrades as well as HTTP; check exact browser origin
      for HMR. Prove unauthenticated upgrades cannot bypass the gateway.
- [ ] Configure Vite proxy and HMR for the allocated ports/public host. Do not set
      broad host allowances or unrestricted filesystem access to solve routing.
- [ ] Preserve streaming downloads, cancellation and request limits.
- [ ] `refresh` verifies healthy hot reload; restart app/gateway if configuration
      or dependencies require it, keeping tunnel URL where possible. Report any
      transient interruption. Keep expiry unchanged and send the current link.
- [ ] `extend` changes gateway access deadline and supervisor deadline together.
      Existing cookie derivation includes expiry: resend the access link and
      explain reopening it if cookies are invalidated. Never advertise renewal
      before both deadlines are applied. Expired access requires a fresh grant.
- [ ] `stop` and expiry revoke access and stop only owned processes. Remove only
      owned temporary artifacts; never delete worktrees. Ensure long-running
      connections do not keep expired access alive indefinitely.
- [ ] Quick Tunnel URL continuity is best effort while its process survives.
      After tunnel restart obtain and notify the new URL; do not promise stable
      DNS or continuous availability despite machine sleep/network loss.

Acceptance: authenticated browser refresh, HMR, API/MCP and real downloads work;
unauthenticated and cross-preview credentials fail; shortened expiry blocks access
and retires that runtime without affecting another preview.

## 5. Add deterministic private Hermes delivery

- [ ] Reuse the existing Hermes transport, not a new Slack client or LLM call.
      Move reusable private-notify logic out of the retiring deploy directory.
- [ ] Discover the installed Hermes invocation and existing approved private
      destination. Keep credentials in Hermes's own configuration. On a Mac
      without Hermes, use an explicitly configured SSH delivery adapter to mac13
      with message on stdin, or report delivery unavailable. Do not expose tokens
      through shell interpolation. Test the actual selected route.
- [ ] Support initial and updated messages: worktree/branch, private link, exact
      Stockholm expiry and a short optional `--note` describing what to try.
      An explicit private thread destination can be supported using the existing
      transport contract; default to the current private destination. Never
      infer permission to post a capability link in a public channel.
- [ ] `up` sends after readiness checks; `refresh` sends again after requested
      revisions. Extension sends the current grant. Provide a delivery-only retry
      option (for example `refresh --notify-only`) without restarting the app.
- [ ] Separate serving status from notification success. Transport failure leaves
      the runtime available. Timeout/unknown delivery is reported as uncertain;
      do not blindly auto-retry and produce duplicate messages. No durable outbox.

Acceptance: real initial and revision messages arrive through Hermes, with safe
receipt metadata recorded separately from private message content. Ali confirms
the link opens. Missing Hermes configuration produces an actionable error.

## 6. Simplify instructions and remove repository overhead

- [ ] Add `docs/previews.md`: prerequisites, six commands, defaults, private-link
      handling, multiple worktrees, failure recovery, shutdown and machine limits.
- [ ] Update files listed in section 2 to reference that runbook. Explain that
      previews are on request, and requested edits to an actively previewed
      worktree require refresh plus a private notification.
- [ ] Remove controller/enrollment/feedback/scheduler code, operator examples and
      exclusive tests after tracing imports, package scripts and documentation.
      Retain access/transport/provider protections and tests used by the product.
- [ ] Remove `test:deployment` wiring only if its remaining coverage has been
      migrated or is obsolete; keep `npm run check` comprehensive for retained code.
- [ ] Replace mandatory exact-SHA deployment/CI/feedback-event gates with honest
      mutable-worktree preview evidence. Normal checks and merge review remain.
- [ ] Inventory remaining old-flow references with targeted repository search;
      classify each as migrated, removed or explicitly historical.

Acceptance: an agent can follow one short runbook without reading the old
controller documentation; no active instruction still requires retired machinery.

## 7. Verification and PR delivery before legacy retirement

Write `docs/verification/simple-worktree-previews.md` with dated commands,
outcomes, source identity, environment and limitations. Never store private links.

| Test           | Required evidence                                                                                                                                                       |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CLI/state      | Defaults, invalid arguments, locking, occupied ports, repeat up, stale PID safety, partial-start cleanup.                                                               |
| Gateway        | Anonymous UI assets/API/MCP/artifact denial, correct origin exchange, secure cookie, fragment removal, expired and cross-preview rejection, authenticated HMR upgrades. |
| Lifecycle      | Up/status/refresh/extend/stop; shortened expiry; agent-session exit; app or tunnel death; no effect on another preview.                                                 |
| Development    | Edit visible through HMR; API edit/restart visible; no stale built UI; screenshots without secrets.                                                                     |
| Build mode     | Explicit build/start serves and reports build mode correctly.                                                                                                           |
| Provider smoke | One public YouTube extraction plus real image and playable video download. Separate provider outage from tunnel failure. Do not run paid speech implicitly.             |
| Delivery       | Initial and revised Hermes messages; missing transport; failed/uncertain send; delivery-only retry.                                                                     |
| Concurrency    | At least two real worktree previews in parallel; distinct access/data; refreshing/stopping one leaves the other usable. No eight-preview scheduling milestone.          |
| Both machines  | mac13 full flow; development Mac startup/access and configured notification route, or explicit unverified limitation.                                                   |
| Project        | `npm run check`, formatting, secret scan and visual evidence for affected browser flows.                                                                                |

- [ ] Create one draft PR against main, link implementation issue and this plan.
      Include concise change/limits/review instructions and evidence link.
- [ ] Start the PR worktree on mac13 with the new command. Verify the public
      authenticated browser and relevant app flow, then deliver its private link
      through Hermes. Put only plain URL and non-secret metadata in the PR.
- [ ] Ask Ali to open the link and request a small genuine revision in the same
      conversation/thread. Apply it in the same PR/worktree, run appropriate
      checks, invoke refresh, and send the updated link through Hermes.
- [ ] Record Ali's observed result; do not fabricate feedback or treat a mocked
      notification as end-to-end acceptance. If waiting for Ali, keep that gate
      explicitly pending and hand over the working PR/preview immediately.

## 8. Retire legacy mac13 resources after replacement acceptance

Read the mac13 server skill and relevant reference files before mutations.
Capture a private inventory of exact resource names, labels, ownership and paths.
Back up dedicated configuration/state with original permissions. Preserve a short
rollback procedure; no global pruning, shared service shutdown or worktree deletion.

- [x] Unload only `com.alfredji.media-extractor-preview-review`; archive its plist
      so it cannot restart at login. Confirm launchctl no longer lists it.
- [x] Stop/remove only confirmed `extractor-main-preview` containers and any
      independently verified legacy extractor preview projects. Inspect labels,
      mounts and ownership before removal; retain unrelated containers/volumes.
- [x] Back up and retire only their exact Caddy routes/expiry records and preview
      credentials. Validate/reload Caddy through platform tooling and verify
      unrelated route health. Do not change shared Cloudflare ingress or DNS.
- [x] Archive old `controller`, `controller-*` installations and obsolete
      controller state below `/Users/admin/dev/personal-server/apps/media-extractor`.
      Remove active references before removing installations. Keep `repo` and
      `worktrees`; do not infer that all children of this directory are disposable.
- [x] Clean only confirmed obsolete scratch preview runtime/processes. Preserve
      useful non-secret test evidence; revoke expired scratch access files.
- [x] Confirm shared Hermes, Cloudflare, Caddy and unrelated applications remain
      running, the replacement still works, and no old scheduler reappears.
- [x] Record exact retired resources and private backup location. Rollback means
      restoring only those saved resources; never reinstall a moving PR controller.

## 9. Final handoff to Ali

Deliver one compact message containing:

1. PR URL, branch/worktree path, and the implementation issue.
2. Plain preview URL and exact expiry; private access link delivered via Hermes,
   not repeated in a public PR. Include delivery outcome and where it was sent.
3. Three user steps: open private link, test extraction/download, request a change
   and confirm the refreshed preview/notification.
4. Commands for status, extension and stop, with exact working directory.
5. Verification summary, real provider results separated from fixtures, and any
   remaining limitations or pending user acceptance.
6. Exact legacy cleanup summary and private recovery location.
7. Clear merge state: awaiting maintainer approval; never auto-merge.

Definition of done: command and docs shipped in a reviewable PR; initial and
requested-revision previews demonstrated through Hermes; independent worktrees
and expiry proven; applicable checks pass; old dedicated services retired and
unrelated services healthy; Ali has the preview and concise operating instructions.
If any gate is pending, state it explicitly instead of checking off completion.
