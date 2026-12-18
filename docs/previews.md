# Worktree previews

From the intended Git worktree, run:

```sh
npm run preview -- up
npm run preview -- up --mode build
npm run preview -- refresh --note "What changed and what to try"
npm run preview -- status --json
npm run preview -- extend --ttl 48h
npm run preview -- stop
```

Previews start only on request. Development mode is the default, with Vite HMR and
API watching; build mode runs build/start explicitly. Default lifetime is 3 hours;
`--ttl 24h` requests a longer preview at startup; `extend --ttl 24h` gives an active preview 24 hours from now. You can ask the agent for either in ordinary language. `--ttl 30m` or shorter seconds are useful for tests. Repeat `up` reuses a healthy
preview without extending it or resending a notification. Stop before switching
mode. TTL must be positive and at most seven days.

## Prerequisites

Use installed Node 24/26, npm 11+, `npm ci`, Git and `cloudflared` on PATH.
YouTube video needs yt-dlp, FFmpeg and ffprobe as described in README. Preserve
explicit speech configuration; this command never enables paid speech. A local
`.env.local` is read before assigning isolated data and budget paths. Existing
remote-container origin/token/revision variables are not forwarded to the local
app. Remote-runtime protection and provider network policy remain unchanged.

The gateway uses existing fragment/cookie access before UI, API, MCP, artifacts
and WebSockets. Only the gateway is tunneled; never tunnel Vite/API directly.
Cloudflared ignores inherited named-tunnel configuration. Shared DNS, Caddy and
Cloudflare services are untouched. This runs trusted worktree code on the host;
it is not a sandbox for untrusted branches.

## Approved Hermes delivery

Set `PREVIEW_NOTIFY_CONFIG` to a private JSON file containing an argv array that
runs `scripts/preview/notify.py` within the existing Hermes runtime. The helper
uses Hermes environment loading, routing and redacted transcript mirroring; it
does not implement a Slack client or invoke an LLM.

The destination policy lives in repository code:
[configure_notify.py](../scripts/preview/configure_notify.py) pins new delivery to
the channel in `PREVIEW_SLACK_CHANNEL` (placeholder default `slack:C0123456789`), and [notify.py](../scripts/preview/notify.py) validates exact
targets before loading the Hermes environment. Ali explicitly authorized only
this channel for protected preview access links and human-review requests. This
does not authorize any other channel. The old exact DM, set in `PREVIEW_SLACK_DM`, remains
accepted only for backwards-compatible explicit calls. `--approved-target` can
narrow this policy; it cannot authorize another destination. This policy is
enforced by the helpers, not just by a personal or repository skill.

Use `python3 scripts/preview/configure_notify.py --hermes-root /absolute/hermes/root
--output /absolute/private/notify.json` on the Hermes machine. It resolves the
installed runtime through `hermes --print-runtime-command`; it does not install or
modify Hermes. On another Mac, explicitly configure the SSH route with
`--ssh my-server --remote-config /absolute/private/notify.json`. Read the script help for details.
The message is passed only through stdin; credentials stay in Hermes configuration.
Raw tool output/errors are suppressed and access fragments are redacted before
transcript mirroring. Never copy a protected link into PRs, logs or other channels.

[runtime.ts](../scripts/preview/runtime.ts) formats a short English notification:
`Media Extractor — branch`, followed by a preview bullet using Slack's labeled
link syntax `<url|Open preview>`, an expiry bullet, and note bullets. Expiry uses
Europe/Stockholm local time, for example `13 Nov 2026 at 08:32 CET (Europe/Stockholm)`,
with CET/CEST as appropriate and no seconds. No local worktree path is included.
Supply concise multiline `--note` content describing what changed, known limits
or blockers, and a specific test request with an expected result. Each nonempty
line becomes a bullet; existing bullet markers are normalized. The formatter
preserves note content; it does not establish that capabilities work or that
blockers are resolved.

`up` sends after public authenticated readiness and anonymous denial checks.
`refresh` sends again; `refresh --notify-only` retries delivery without restarting.
Serving and delivery status are separate. A timeout is uncertain: check the exact
approved destination before retrying to avoid duplicates. There is no notification
outbox. Transport receipts prove sending, not that the recipient opened the link,
completed the requested test or accepted the change. Ask the reviewer to confirm
access and report the test result; do not invent human feedback.

## Identity, refresh and expiry

Each canonical worktree path has independent ports, data, grant and URL under
`~/.local/state/media-extractor-previews/<id>/` (0700 directories, 0600 files).
Normal output contains the plain URL, private-link file path, source, mode, expiry
and safe delivery metadata. Never print or commit `open-preview.txt`, cookies or
protected notification content. Open the private link once; its fragment is cleared
before exchange. MCP clients may use the private grant as Bearer authentication.

Status reports current HEAD and dirty state. Dev previews are mutable. A requested
revision requires checks plus `refresh`; refresh restarts the app and gateway to reload config
and dependencies, briefly interrupting requests and clearing in-memory extraction
records, while retaining the tunnel URL. HMR works between refreshes. Build output
belongs to that worktree. Two worktrees never replace one another.

Extend updates the gateway and supervisor deadline together. Existing cookies are
invalidated; reopen the resent private link. An expired preview requires `up` for
a fresh grant. Stop/expiry terminate only live owned processes, revoke active
connections, remove the access file and owned artifacts, and retain speech budget
history. They never delete the worktree. The supervisor survives the launching
shell; it does not install login services.

## Recovery and machine limits

Inspect `status` after failures. Failure stages distinguish tunnel/app/readiness.
Logs are bounded in supervisor memory and are not persisted because child tools
can echo sensitive configuration. A failed refresh can require `stop` then `up`. Changes to supervisor/CLI source also require `stop` then `up`; gateway changes reload on refresh.
Startup retries port races three times and never kills existing port owners.
Concurrent commands serialize using private lock directories. If a command was
forcibly killed, first confirm no startup is in progress before removing its
reported `command.lock` or `allocation.lock`. No saved PID is used for signalling.

Sleep/network loss can interrupt access. Absolute expiry is enforced on wake;
reboot may require explicit `up`. Status tests the responding supervisor and local
API health, not public network reachability; public readiness is checked at
startup/refresh. Quick Tunnel URL continuity lasts only while its process survives.
App/tunnel death stops the preview. After restarting, use the newly notified URL.
No continuous availability guarantee or stable DNS is implied.

The dedicated legacy controller runtime was retired after maintainer acceptance
on 12 November 2026. See [verification and recovery](verification/simple-worktree-previews.md).
Container/egress assets remain under `deploy/` for remote-runtime coverage.

The local preview runtime uses its validated `PREVIEW_PUBLIC_HOST` to issue MCP media and transcript resource links through the HTTPS gateway. It keeps the app bound to loopback and ignores forwarded headers. Resource retrieval needs the same preview authentication; links never include the grant.
