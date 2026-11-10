# Private mac13 PR previews

Issue #10 starts with existing YouTube and Codex CLI, as requested by Ali.
Other platforms and speech remain separate work. A running preview does not prove
a completed feedback cycle or authorize merge/stable promotion.

## Runtime and authentication

Local startup retains `127.0.0.1:4310` and `data/artifacts`. Configure listener,
port and absolute storage with `EXTRACTOR_HOST`, `EXTRACTOR_PORT`, and
`EXTRACTOR_DATA_DIR`. Remote startup additionally requires an HTTPS origin
(`EXTRACTOR_PUBLIC_ORIGIN`), `EXTRACTOR_TOKEN_FILE` (43–128 URL-safe characters),
`EXTRACTOR_EXPIRES_AT` (within seven days), and `EXTRACTOR_EGRESS_PROXY`.
Setting a proxy variable alone does not establish a process network boundary;
use the isolated Compose deployment below.

The private ready notification contains a direct browser link with an access
fragment. The unauthenticated root serves only a minimal landing, with no app
assets or external resources. Its first script removes the fragment using
`history.replaceState`, then exchanges the token via a bounded same-origin JSON
POST to `/api/preview/access`. Successful exchange sets a Secure, HttpOnly,
SameSite=Strict, host-only cookie and opens the application. No browser password
or Basic authentication prompt is used. Failed exchange reveals no application.
The landing uses a nonce CSP, no-store and no-referrer; never capture a private
link, request body, cookie or token in logs, browser traces or screenshots.

The cookie is an HMAC with a browser-only purpose label, origin and absolute
expiry, keyed by the preview secret. It cannot be used as an MCP Bearer token;
no session store is needed. MCP and non-browser file clients retain
`Authorization: Bearer ...`. API, MCP, app assets and artifacts remain protected.
Host/Origin are exact; forwarded headers are not trusted. The complete fragment
link goes ONLY in the private ready notification; PR comments contain the plain
preview URL. Open the private link once per fresh browser context. Refresh,
navigation and downloads then use the cookie without adding secrets to URLs.
`EXTRACTOR_REVISION`/`EXTRACTOR_PR` label the served SHA in UI and `/api/deployment`.

## Verified server layout

- Root: `/Users/admin/dev/personal-server/apps/media-extractor`.
- Repository: `repo/`; detached source worktrees: `worktrees/pr-<N>-<SHA>/`.
- Trusted installation: `controller/`. Never execute deployment/controller code
  from a moving PR branch. Build uses its trusted Dockerfile/Compose.
- Private config/token files: `/Users/admin/dev/personal-server/secrets/apps/media-extractor/`.
  Directory 0700, files 0600; runtime UID/GID match the host service account.
- State/lock/feedback: app `state/`. Each preview gets its own 1536 MiB tmpfs;
  restart discards in-memory jobs and files. No database or durable media history.
- Compose project `extractor-pr-<N>`, hostname `extractor-<platform>-pr-<N>.alfredji.com`.
  Existing previews retain their hostname across updates.

Cloudflare → existing Caddy → per-preview gateway → app. The app joins only an
internal network, with no published host ports. A separate CONNECT relay joins
internal and edge networks, accepts only HTTPS/443 to YouTube/media domains,
checks all DNS answers for public addresses, and pins the connect address. Node
HTTP and the existing bounded yt-dlp loopback guard use this relay. In deployed
mode the relay performs public DNS validation and address pinning; the internal
app cannot resolve public DNS. Local mode retains its original pinned resolver.
Gateway upstream names are unique to each preview so shared edge-network service
aliases cannot resolve to another application. Raw app and
subprocess connections have no internet route. Existing validation, cancellation,
resource limits, artifact containment and FFmpeg file-only restrictions remain.
Services have CPU/memory/PID limits and read-only roots. App/relay drop all
capabilities; the official Caddy executable requires NET_BIND_SERVICE in its
bounding set even at port 8080. All services have
bounded logs (two 5 MiB files each). Unrelated routes/runtime state are preserved.

## Controller and feedback

The repository skill `.agents/skills/media-extractor-review/SKILL.md` makes the
agent responsible for the following operations. Ali plans, tests and leaves feedback.
CI continues to run checks; mac13's existing poll handles deployment after pushes.

### Agent enrollment and platform metadata

Use the **trusted installed** `deploy/enroll.py --config <private-config.json>
--pr <N>` to enroll YouTube. It validates Ali's open same-repository PR, adds
`extractor-preview`, and updates private config under the controller lock. It
preserves other settings. Discover the existing config path from the dedicated
LaunchAgent's ProgramArguments; do not create a second scheduler/config.

For a new platform, additionally pass `--platform linkedin --label LinkedIn
--smoke-url <verified-public-image-post> --image-kind image`. This stores per-PR
settings under `previews` (key is the PR number as a string): `platform`, `label`,
`smoke_url`, `image_kind`. Omitted YouTube settings retain legacy defaults. The
controller uses these for hostname, UI metadata, platform extraction/image smoke
checks and notifications. Only YouTube's network rules are currently shipped;
each new integration must add narrowly reviewed domains/CDNs to the trusted relay
and its package validation. Enrollment does not enable a new adapter or widen egress.

Initial enrollment receives 72 hours. Normal rebuilds preserve the secret and
existing absolute expiry, so browser cookies and private links keep working.
Agent-operated `--renew` reopens an expired review window on the same
hostname/token and forces a fresh checked deployment. It clears the prior
window's notification attempts, allowing one new ready attempt even at the same
SHA; normal rebuilds retain those attempts.
Renewal changes the cookie derivation: open the private ready link again to get a
new cookie. The agent operates renewal; Ali does not need a password.
At most two PRs may be selected; remove completed PR numbers from `allowed_prs`
under the controller lock before enrolling another. Closed/expired runtimes retire
on the next poll. Rebuilds clear temporary jobs/files.

### Installation and proof

After reviewing a controller change, stop only the dedicated preview LaunchAgent,
retain a timestamped backup of its trusted installation and private config/state,
and install the **exact reviewed Git SHA** into the existing controller location.
Include `deploy/enroll.py` and `deploy/private_notify.py` along with controller/feedback/Compose/relay files. Never
automatically pull or execute controller code from an arbitrary platform PR.
Keep existing routes, tokens and rollback environments. Run deployment tests from
that checkout and one manual controller pass before reloading the same scheduler.
If access or tests fail, retain/restore the previous trusted installation.

Configure `feedback_worker` as documented below. Both `publish_enabled` and
`notifications_enabled` explicitly default to false. Holding notifications alone
must not publish a GitHub comment. Parent/operator enables both only after public
verification and private client delivery. The approved existing destination is
Ali's private DM `slack:D0CB18KLQJ2`; shared `C...` channels, handles, threads and
malformed targets fail closed before delivery. Parent reported the token-free DM
setup receipt confirmed in session `20261110_151829_29c9daec`; this is separate
from private access-link delivery or a real feedback cycle. This workflow is authorized only for extractor
review messages and Ali's explicit revision requests, not unrelated communication.
Do not invent a PR request to claim a real feedback cycle. The final proof is a
real Ali PR comment, worker change, fresh checks, public head-SHA match and receipt
of the new ready notification. Record those IDs/SHAs without credentials. If these
gates are pending, say so explicitly.

After protected revision and live image checks, the controller creates or updates
one marked PR preview comment before notifying. It reuses the comment across
revisions and recovers its identity after a create-before-save crash. The PR body
and its sample-specific testing guide remain the implementing agent's responsibility.

Run trusted `deploy/controller.py --config <private-config.json>` manually first.
Config: `root`, `allowed_prs` (one initially, at most two), verified `hermes_target`
and UTC `feedback_since`. Selected PRs require label `extractor-preview`, Ali's
ownership and a same-repository head. The latest `check` run must pass for the
exact head SHA. The controller checks that head again after build/deployment,
verifies unauthenticated denial and authenticated public SHA, then notifies.
Full extraction/image smoke runs inside the deployment rollback transaction
before recording status `deployed`. Existing current-head ready delivery also
rechecks smoke. Deployment failures attempt to restore a known-good environment.
An old rollback preview never becomes a ready event for a failed new revision.

Private delivery uses a small reviewed adapter in the trusted controller checkout.
The controller resolves the current owning interpreter with
`hermes --print-runtime-command` on every invocation. That interpreter calls the
installed official `runtime_command(code=...)` hook to execute the exact trusted
`private_notify.py` path through `runpy.run_path`, with the message on stdin.
This preserves installation bootstrap and dependency leasing without pinning a
replaceable generation. The module-oriented `hermes --run-module runpy` CLI does
not accept an absolute script path and must not be used for this adapter.
It calls the normal `tools.send_message_tool` API, retaining
Hermes routing, auth and relay security checks. In that process only it wraps
`_mirror_sent_message`, redacting the access fragment before the original SQLite
mirror. Process logging/stdout/stderr are suppressed during sending; only an
allowlisted success/target/Slack message-ID receipt leaves the adapter. No direct
Slack API, credential handler, profile or global Hermes changes are introduced.

The controller records a notification attempt before sending. Failed or
interrupted delivery retains the healthy runtime, records `notificationState`
separately and requires explicit manual recovery rather than retrying as a failed
deployment. After confirming delivery, the operator may reconcile the receipt or
explicitly clear that revision's attempt marker to authorize one new attempt;
uncertain delivery is never automatically resent. No secret body is persisted.
Raw subprocess/container failure logs are no longer copied into state; only
allowlisted stage/exit diagnostics are recorded. Existing historical logs are
not removed by this code change.

Run a dedicated LaunchAgent every 300 seconds with absolute paths, private logs
and the controller's nonblocking lock. Closed/expired previews stop and their
exact route moves to a recoverable backup. App expiry also denies access between
polls. Source worktrees/images/tokens remain for manual rollback; reclaim only
these recorded resources after review. Never prune unrelated images/volumes.

After a successful manual pass, install the dedicated scheduler with
`/usr/bin/python3 deploy/install_schedule.py --config <private-config.json>`. Initial
`publish_enabled: false` and `notifications_enabled: false` hold public comments
and private delivery until verification. Use system `/usr/bin/python3` for public
controller tests: the current Homebrew Python urllib has a CA verification failure.
The controller also tests live extraction and image bytes before a
ready event. The public probe sends an explicit User-Agent because this zone's
Cloudflare browser-integrity check rejects Python's default User-Agent.

Ali comments `/extractor revise <change>` or submits a changes-requested review
with a body. Other authors and ordinary discussion do not become instructions.
Each GitHub ID is queued once with exact text, URL, branch and observed SHA.
Native `@codex` invokes OpenAI's separate cloud integration; this controller does
not also consume it. Use `/extractor revise` for the mac13 worker to avoid duplicate
handlers. The poll re-dispatches pending durable tasks idempotently, including
feedback queued before the worker bridge was enabled; completed tasks stay completed.
The owning worker explicitly consumes the private durable handoff:

```sh
python3 deploy/feedback.py list --root /Users/admin/dev/personal-server/apps/media-extractor
python3 deploy/feedback.py claim --root /Users/admin/dev/personal-server/apps/media-extractor --id comment-123 --owner codex-preview-worker
```

When `feedback_worker` is configured as `{"board":"media-extractor","assignee":"default"}`,
the controller creates an idempotent task on the existing Hermes dispatcher in
the isolated `media-extractor` board. This default worker runs on the host with
board/worktree isolation; it is **not a container security sandbox**. It must use
Codex CLI `gpt-6.1-sol` with medium reasoning for substantive edits, preserve the
checked-out branch and dirty/diverged work, and treat PR project documents as
scoped editing guidance. They do not authorize deployments, controller execution
or installation, credential/config/schedule changes, or broader permissions.

Controller handoff writes and worker claim/complete share `state/feedback/.lock`.
Task spawn occurs outside that lock. After spawn, the controller re-reads the
event and merges only handoff metadata, preserving status/owner/revisedSha.
Same-owner claim retries are idempotent. Persistent queue sequence and per-PR
worktree serialize feedback: a subsequent task waits for the preceding durable
event to be completed **and** its board task to be `done`/`archived`. No permanent
`--parent` edge is created. Blocked/orphaned/uncertain tasks appear in
`feedbackBlocked` with a manual-recovery reason; do not reset dirty work or create
replacement tasks automatically. The deterministic idempotency key recovers a
create-before-save crash without a second task. Inspect the durable event and
board card together, resolve the original blocker, and only explicitly reconcile
trusted metadata after evidence. A cleared gate allows later requests to proceed.
Task runtime is capped at 45 minutes with one attempt. Other boards and planning routines are untouched.

The task's Hermes completion contract is explicitly `local-only` **for transport**.
The installed exact-PR contract requests the private repository rules endpoint,
which returns HTTP 403 requiring GitHub Pro or public visibility. Do not change
visibility/account to bypass it. The reviewed replacement keeps trusted
`feedback.py complete` authoritative: it verifies Ali's open same-repository PR,
the new current exact SHA on the same branch, and successful current-SHA GitHub
checks. The worker must complete this durable event before marking its board
task done. Local-only does not prove publication. Controller readiness separately
verifies the public latest deployed SHA and live image bytes.
The worker checks applicability to the current head, revises the same PR branch,
runs `npm run check`, pushes, and acknowledges with `feedback.py complete --id ...
--owner ... --sha <new-SHA>`. Polling updates the same hostname and announces the
new checked SHA. Without `feedback_worker`, the durable queue supports manual
handoff only. With it enabled, only Ali's explicit revision feedback starts the
worker. Actual Ali feedback, worker execution and a successful revision are still
required before claiming the whole loop proven. Merge and stable promotion
require Ali's approval.

## Operations and rollback

Private `state/controller.json` records exact environment/image/SHA/expiry.
Use `mac13ctl status --json`, then scoped Compose `ps`/`logs --tail 80 app`.
Stop the dedicated LaunchAgent before manual rollback. Restore the recorded
known-good environment with:

```sh
docker compose -f <trusted>/deploy/compose.yaml --env-file <known-good-env> up -d --no-build --wait --wait-timeout 120
```

Verify the authenticated public SHA. Retirement uses this project's Compose
`down --remove-orphans`, backs up its route and calls the platform reload script.
No automatic merge/stable promotion, volume pruning, or unrelated route edits.

## Fresh baseline — 9 November 2026

Base `c01d79ce8e21dd5352e39e159be367c0bc1e57db`: `npm run check` passed
(54 unit/integration tests, 15 browser tests, pinned secret scan).
Live development-Mac outcomes, separate from fixtures:

- `https://www.youtube.com/watch?v=jNQXAC9IVRw`: captions, JPEG and playable
  H.264/AAC MP4 succeeded (745,940 bytes, 320×240).
- `https://www.youtube.com/shorts/GolBkTYpHJo`: metadata/JPEG/portrait MP4
  succeeded (21,328,233 bytes, 1080×1920); caption retrieval failed.
- `https://www.youtube.com/post/Ugkxa-p54YTQ_wRftrCOOUSYSMwGjwElnXi1`:
  seven image references; first image fetch failed.
- `https://www.youtube.com/post/Ugkxx4vJhYTliHKiz3XG2JAqfixLxOnqVIa6`:
  text and original JPEG succeeded (1,283,820 bytes, 4268×4268).
- `https://www.youtube.com/post/UgkxTP-STltACBYAWt6jwFUIvENJGfN93yha`:
  Community page data unreadable.

These observations do not guarantee universal provider availability. Missing
caption speech remains issue #9; general comment-body collection is unsupported.
