> Historical preview workflow: controller/enrollment instructions in this plan are superseded by [simple worktree previews](simple-worktree-previews.md). Other product scope remains historical planning, not implemented behavior.

# Prove protected mac13 previews and the Hermes PR feedback loop

Historical planning reference. Current delivery and PR-body requirements are in [the operator runbook](../docs/preview-review-loop.md). Production remains a separately approved milestone.

Prepared 9 November 2026. Shared prerequisite for platform product review and parallel workers. The repository foundation already exists at alialfredji/media-extractor-tool; repeat current YouTube verification rather than recreating it. No mac13 checkout, preview, notifier or controller is established by this plan.

Start from current main in an isolated branch/worktree `shared/preview-review-loop`. Record owner, base SHA, exact owned deployment/preview/controller files and shared changes. You are not alone: do not revert others. Read README, AGENTS, CONTRIBUTING and docs/platform-development.md. Use mac13-personal-server at execution time. Verify actual server paths and the real Hermes delivery mechanism; placeholders below are proposals.

## Execution and completion gate

- [ ] Refresh baseline npm run check plus real YouTube video, Short, Community images/captions/download/playback and actual target MCP artifact access. Record known-good SHA.
- [ ] Make listener, public origin, ports and storage configurable with bounded validation. Retain local behavior. Protect UI, HTTP, MCP and artifact requests; enforce process egress restrictions before public exposure.
- [ ] Prove one unchanged baseline via the existing Tunnel/Caddy route, with independent process/container, worktree, storage, limits, expiry, logs, startup/update/rollback procedure. Avoid unrelated routes and stable runtime state.
- [ ] Route one platform PR preview to exact checked PR head; show platform/PR/SHA, retain hostname across updates, authenticate actual agent client and test real byte delivery.
- [ ] Verify Hermes channel and repo access, then implement smallest labelled-PR poll/controller. Persist last notified SHA and processed feedback IDs; send one ready event only after successful current-SHA checks/deployment. Report deployment failure honestly.
- [ ] Prove one the maintainer PR comment/review -> owning worker task -> same branch revision -> fresh checks -> same preview updated -> fresh ready notification. Use explicit user feedback as input and deduplicate processing. No unattended merge.
- [ ] the maintainer tests and approves before merge. Verify stable promotion and YouTube regressions, retain rollback, clean closed/expired previews and temporary artifacts. Prove first full cycle before at most two concurrent platform workers.

## Full source workflow and acceptance contract

## Hosting choice: mac13 first

Use the existing mac13 personal-server platform for both frontend and backend. It already has the appropriate routing pattern: Cloudflare HTTPS → existing Tunnel → Caddy → application instance. Use a separately named route for each preview; a new Cloudflare tunnel per platform is unnecessary. CloudFront is AWS's service; the intended links here are Cloudflare-backed preview URLs.

The app uses Node, yt-dlp, FFmpeg, local temporary media and background jobs. Keeping the complete app on mac13 avoids splitting the UI and backend across origins. Cloudflare Pages/Workers previews are an alternative hosting feature, but moving this app there is not required for the review loop. Evaluate that only if it solves a measured problem; do not add a runtime migration to platform integration.

Proposed names, not provisioned URLs:

- Stable accepted build: `extractor.alfredji.com`.
- Platform PR: `extractor-instagram-pr-12.alfredji.com`.
- Another platform PR: `extractor-threads-pr-13.alfredji.com`.

First-level hostnames fit the existing wildcard routing convention. Keep each preview's UI, API, MCP, jobs and files tied to the same revision. Show platform, PR number and short commit ID in the preview so the reviewer can identify the tested revision. Preserve the hostname across PR updates and show the newly deployed commit.

Each preview needs its own process/container, worktree, runtime storage and resource limits. Branch isolation alone does not isolate jobs, files or ports. Current server startup hardcodes loopback port 4310 and local artifact storage; make these configurable as a small shared infrastructure change before running concurrent previews. For containers, explicitly support the internal listener and validated public origin. Keep access protected and ensure MCP clients can authenticate too; the current local API is unauthenticated.

Use the installed `mac13-personal-server` skill for implementation and server verification. The platform root is `/Users/admin/dev/personal-server`; choose and record the application's actual checkout and worktree paths there. Do not change unrelated server routes.

## Execution order

- [ ] **1. Establish the baseline and GitHub repository.** Check repository state, preserve existing work, run the project's checks, and test real YouTube video/Short/Community cases. Configure the intended private GitHub remote, verify mac13 access to that exact repository, and record a known-good commit. Keep publication visibility explicit.
- [ ] **2. Prove one mac13 preview.** Run the unchanged baseline behind a protected named route. Verify browser extraction, transcript, image/video retrieval and actual agent MCP use from the target client. Record startup, update, expiry and rollback procedures. No platform fan-out yet.
- [ ] **3. Prepare the minimum shared extension.** Freeze the adapter boundary and any contract changes needed for the first added platform. Keep existing YouTube tools working; introduce generic URL dispatch without duplicating extraction logic. Serialize shared schema, dispatch, dependencies and preview-infrastructure changes through one coordinator.
- [ ] **4. Complete one platform PR through the whole review loop.** Instagram is a candidate, not a selected commitment. Use the roadmap's source audit; implement only that platform's slice. Test text/image, video and carousel when applicable, plus inaccessible content and partial failures. Prove the UI and MCP retrieve equivalent results and actual bytes.
- [ ] **5. Wire Hermes and PR feedback.** Verify the real Hermes delivery channel and repository access. Initially use one small mac13 controller that checks labelled PRs, deploys successful revisions, and sends a review-ready event through the existing Hermes mechanism. A short scheduled poll is an acceptable first implementation; no dashboard or webhook service is required. Prove one notification and one PR-comment-to-agent revision cycle before calling it automatic.
- [ ] **6. Reuse the loop for additional platforms.** Start with at most two platform workers to bound server load and shared-file conflicts. Each gets an isolated branch/worktree and PR preview. Rebase onto accepted shared changes; merge reviewed platforms individually and rerun YouTube regression checks after each merge.
- [ ] **7. Promote and clean up.** After maintainer approval, merge a passing PR, update the stable build, verify it, and retire that preview and its temporary files. Closed PRs and abandoned previews need expiry/cleanup too. Keep a known-good stable revision for rollback.

The existing roadmap also includes backend speech recognition for missing captions, then optional local speech. Treat transcription as its own shared slice where needed, not an excuse to duplicate a speech engine inside every platform adapter. Live Groq entitlement and local engine feasibility need explicit proof.

## Worker and review contract

Each platform task must name its package/files, base commit, acceptance cases and shared changes it needs. Workers are not alone in the repository and must not revert another worker's work. Avoid concurrent lockfile/schema edits; route those through the coordinator. Never share preview artifact directories or reuse the stable service's job state.

A PR ready for maintainer review includes:

- Platform and exact scope; what is intentionally missing.
- Preview URL and the deployed commit SHA, matching the PR head.
- Three to five public sample URLs and short manual test steps.
- Check results, separate live-provider outcomes, and YouTube regression status.
- Known limits for metadata, comments, images, downloads and transcripts independently.

Suggested Hermes message:

> Instagram integration ready to review. PR: [link]. Preview: [link]. Revision: [SHA]. Try an image post, carousel and Reel using the PR's sample links. YouTube regression checks passed. Known limits: [brief]. Reply on the PR for revisions; merge after review.

Send the notification only after the preview works, with one notification per reviewable revision rather than per commit. Deduplicate events and record the last notified SHA. If deployment fails, report the failure rather than presenting an older preview as the latest work.

The maintainer leaves feedback in PR comments or reviews. The controller hands new feedback to the owning worker, records which comment/review it handled, and updates that same branch and preview. Feedback is tied to the current PR revision; a new push requires fresh checks and invalidates an earlier ready-to-merge state. Start with explicit user feedback as the task input, not arbitrary text from dependencies or extracted posts.

## First milestone to execute

**One platform PR, one protected mac13 preview, one Hermes notification, and one successful feedback/revision cycle, while existing YouTube extraction still works.** Prove this before trying to automate seven platform integrations at once.

Related existing Hermes context: [[hermes-automation-priorities]]. This adds a development-review workflow; it does not change existing planning routines or establish a running reminder.

## Linked execution dependencies

Baseline verification: https://github.com/alialfredji/media-extractor-tool/issues/8. Speech dependency for captionless acceptance: https://github.com/alialfredji/media-extractor-tool/issues/9.
