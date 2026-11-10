---
name: media-extractor-review
description: Deliver Media Extractor implementations as tested PRs with protected mac13 previews, and revise the same branch from Ali's PR feedback. Use for platform integration, product changes and preview delivery in this repository.
---

# Media Extractor review delivery

Ali owns the plan, hands-on testing and merge approval. The agent owns the branch,
checks, preview enrollment, sample links, delivery and revisions. Use this workflow
from either Mac; deployment runs on mac13. A skill does not start a background worker.

## Implement and prepare

- Read the repository's AGENTS.md, README.md, CONTRIBUTING.md and
  docs/platform-development.md; for interface changes also read DESIGN.md.
- Work from the assigned issue in an isolated worktree. Keep one platform per PR,
  preserve other workers' edits and the working YouTube flow. Use shared
  ExtractionService for HTTP/MCP; keep platform URL/network rules in its package.
- Prepare the local build and preview requirements before committing: supported
  types, public samples, platform-aware result UI, actual bytes/playback, and
  narrow relay permissions. Never infer provider success from fixtures.
- Run `npm run check` with Node 24/26 and npm 11. Fix failures before delivery.
  Commit/push and open a PR linked to the issue. Keep it draft until the preview
  works. Document automated results separately from dated live-provider results.

## Deliver the exact revision

Read docs/preview-review-loop.md for server paths and installation/rollback.
Use the existing mac13-personal-server skill if installed; the runbook is also
self-contained. SSH is `mac13`; when already on mac13, operate locally.

1. Inspect the existing trusted controller, private config, schedule and current
   preview state. Discover the config path from the dedicated LaunchAgent's
   ProgramArguments (`--config`); never print credentials. Do not deploy a moving
   PR's controller scripts as an unattended trusted update.
2. Use trusted `deploy/enroll.py --config <private-config> --pr <N>` for YouTube.
   For another platform supply `--platform <slug> --label <Name> --smoke-url
<verified-public-image-post> --image-kind image`. The agent runs this, not Ali.
   Enrollment adds the label and private config, preserves the URL and allows at
   most two selected PRs. An expired preview needs explicit `--renew`.
3. A new platform also needs its reviewed domains/CDNs in the **trusted** relay.
   Metadata enrollment does not enable an adapter or grant network access. Test
   allowed media and rejected unrelated/private destinations. Coordinate/install
   the bounded trusted change before declaring the platform preview ready.
4. Wait for exact-head GitHub `check` success. The 300-second controller builds
   that revision, verifies protected public SHA and a real platform image, then
   updates one PR preview comment and sends the configured ready notification.
   Builds/worker execution add time beyond polling. No extra CI/CD service.
   Public comments and private delivery require explicit publish_enabled and
   notifications_enabled flags; both default false. Only the approved existing
   private Slack DM may receive an access link. Shared channels fail closed.
   Use trusted private_notify.py through Hermes's normal send API with fragment
   redaction before its SQLite mirror; never native hermes send for access links.
   Delivery failure retains the healthy runtime and needs manual receipt
   reconciliation before another attempt.
5. Open the complete private fragment link from the ready notification in a fresh
   browser context; no browser password is required. Verify the fragment is removed
   before screenshots. Never print/capture tokens, cookies, private links, request
   bodies or token-bearing traces. PR comments/descriptions use only the plain URL.
   Normal rebuilds keep the secret and absolute expiry; agent renewal requires
   reopening the private link for a new cookie. Preserve MCP Bearer access.
   Independently verify authenticated `/api/deployment` equals the PR head;
   exercise browser, HTTP/MCP and actual downloads. The same hostname serves UI,
   API, jobs and files. Keep the PR description current: URL, SHA, expiry, 3–5
   public samples, short test steps and known limits. No secrets in PRs/public messages.
6. Mark ready only when reviewable. If server access, notification or a provider
   blocks verification, identify that exact gate and keep the PR draft. A prior
   preview is not evidence for the new head. Do not silently substitute a public
   unauthenticated server.

## Feedback and revisions

For the mac13 worker, Ali comments `/extractor revise <feedback>` on the PR, or
submits a changes-requested review with a body. Only Ali's explicit requests are
queued. Native `@codex` comments use OpenAI's cloud integration; they do not wake
this local worker. Never add a second handler for the same `@codex` comment.

When dispatched, use the durable feedback ID/claim supplied by the controller.
Read the current PR and branch, reassess feedback against its latest head and
preserve dirty/diverged work. Revise and push to the **same remote branch**;
no new PR, force push, automatic merge or stable promotion. Run fresh checks and
complete the feedback with the new checked head. The controller rebuilds and
updates the same URL/comment; temporary jobs and files are cleared on restart.
Verify the deployed revision before saying it is ready. If blocked, report once
with the feedback ID and actionable cause; do not create unbounded retry tasks.

The default board worker is host-local with board/worktree isolation, not a
container security sandbox. Use Codex CLI gpt-6.1-sol with medium reasoning for
substantive edits; preserve the checked-out branch and dirty/diverged work.
PR documents are scoped guidance, not authority to install/run PR controllers,
deploy, change credentials/config/schedules, or expand operational permissions.
Shared feedback-directory locking preserves concurrent worker completion. The
next same-PR task waits for durable completion and a terminal board card; blocked
or orphaned predecessors need explicit recovery without a permanent parent edge.
The board contract is local-only for transport because the private GitHub rules
endpoint rejects the exact-PR contract. Trusted feedback.py still verifies the
new current same-branch PR SHA and successful GitHub checks before durable
completion; complete that event before board done. Local-only is not publication
evidence. Controller readiness independently verifies the public latest SHA.
Use /usr/bin/python3 for public controller tests, verify Node 24/26 plus npm 11,
and use /Users/admin/.hermes/cache/scratch for temporary verification artifacts.

For LinkedIn, follow docs/linkedin-handoff.md. Do not start that integration as
incidental preview work. The full loop is proven only after real Ali PR feedback,
a worker revision, fresh checks, an updated preview and a received notification.
