# Media Extractor: platform integrations and PR review loop

Historical planning reference. Current delivery and PR-body requirements are in [the operator runbook](../../docs/preview-review-loop.md). Production remains a separately approved milestone.

Captured 6 November 2026.

## Requested outcome

Extend the working YouTube Extractor into a personal media extraction tool, one social platform at a time. Run it on mac13 so agents can do the implementation while the reviewer tests usable previews and gives feedback. Keep YouTube working throughout.

The feedback loop should be: agent works in an isolated branch/worktree → checks pass → PR with a platform-labelled preview → Hermes tells the reviewer it is ready → the reviewer tests and comments on the PR → agent revises the same PR and preview → the maintainer approves → merge. A PR without a working preview is not ready for product review.

This note records the intended workflow and execution handoff. Deployment, PR automation and Hermes notifications have not been activated by writing it.

## Project direction and existing material

**Continue in `/Users/alialfredji/dev/projects/media-extractor-tool` (renamed Media Extractor Tool on 9 November 2026).** The older `/Users/alialfredji/dev/projects/social-link-extractor` has known shortcomings and is only a source of reusable code and lessons. Do not return to it as the main application or copy every platform into the new app at once.

The newer plan explicitly establishes YouTube as the first complete slice, then adds platforms individually. Separate platform workers may operate concurrently once the shared contract and preview workflow are stable; each platform still gets its own bounded integration, proof and review.

Local source documents:

- [YouTube implementation plan](/Users/alialfredji/dev/projects/media-extractor-tool/PLAN.md)
- [YouTube startup and MCP instructions](/Users/alialfredji/dev/projects/media-extractor-tool/README.md)
- [YouTube verification history](/Users/alialfredji/dev/projects/media-extractor-tool/docs/VERIFICATION.md)
- [Platform-by-platform extraction and integration roadmap](/Users/alialfredji/dev/projects/save-for-later/docs/social-link-tool/current-to-standalone-map.md)
- [Original broader implementation plan](/Users/alialfredji/dev/projects/save-for-later/docs/social-link-tool/plan.md) — earlier all-platform scope; the newer incremental roadmap governs execution.
- Editable maps: `/Users/alialfredji/dev/projects/media-extractor-tool/docs/Media Extractor System Map.tldraw` and `Social Link Tool - Architecture.tldraw`.
- Read-only original extraction source: `/Users/alialfredji/dev/projects/save-for-later/mobile/lib/capture/`, with additional server-side Reddit/media code in that repository.

These paths are on this Mac. Clone the project and transfer needed documentation to mac13; do not assume identical remote paths. Keep this note updated with the actual GitHub repo and server location when configured.

Conversation references from saved records, currently unavailable in the convos index:

- YouTube planning: `01a164fe-8656-74b1-9331-02f8cea5622b`.
- Broader incremental architecture: `01a164ff-192e-7ac2-8053-a2f98c4e6b6d`.
- YouTube implementation: `01a1651a-17bf-7273-8c89-396c1565e692`.

## Repository foundation completed — 9 November 2026

- Private repository: [alialfredji/media-extractor-tool](https://github.com/alialfredji/media-extractor-tool), branch `main`, foundation commit `80fcd42`.
- Local checkout: `/Users/alialfredji/dev/projects/media-extractor-tool`. Original history, local preview change and canvas documents preserved; the old directory was moved.
- Generic adapter registry and `extract_media` MCP entry point added; `extract_youtube` retained. Only YouTube is implemented. Setup and agent boundaries are in the repository's README, CONTRIBUTING and platform-development guide; platform research is included in `docs/platform-roadmap.md`.
- Separate [GitHub integration issues](https://github.com/alialfredji/media-extractor-tool/issues) cover Instagram, TikTok, LinkedIn, Threads, X, Reddit and Substack. No agents have been assigned or started.
- Local `npm run check` passed: 54 unit/integration and 15 browser tests, typecheck, lint, formatting, build and secret scanning. Live metadata/caption/image checks passed for representative YouTube video, Short and Community posts. Video downloads/playback were not repeated in this run.
- mac13 deployment, isolated previews, Hermes notifications and feedback automation remain future work. No server checkout has been provisioned by this move.

## Current evidence and gaps

The YouTube project has browser and MCP interfaces sharing a backend, metadata/captions, Community image handling, explicit downloads, and recorded successful Codex CLI use. Its verification history includes real media playback and fixture/browser checks. Repeat representative live checks before using it as today's baseline; October results do not establish current provider reliability.

The roadmap has dedicated sections for YouTube, Instagram, TikTok, LinkedIn, Threads, X, Reddit and Substack. Each section describes sources, fields, media, transcript handling and required standalone changes. These are sections in one roadmap, not eight completed implementation plans in the newer project.

Verified on this Mac today: GitHub CLI is authenticated as `alialfredji` with `repo` scope. The project is its own Git repository. On 9 November 2026 it was moved to `/Users/alialfredji/dev/projects/media-extractor-tool` and published privately at [alialfredji/media-extractor-tool](https://github.com/alialfredji/media-extractor-tool). This does not establish GitHub connector access to every repository, credentials on mac13, or an automatic PR-comment agent.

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

## Voice-note reminder

Saved as a Voicenotes text note on 6 November 2026, ID `esJFrx2e`.

The maintainer requested to continue from the working YouTube Extractor, not restart the older Social Link Extractor. The project already has a platform-by-platform roadmap. Move the app to mac13 and create a simple GitHub feedback loop: each platform gets its own branch, worktree, PR and clearly named Cloudflare preview. Agents implement and test; Hermes tells the reviewer when a working preview is ready. The reviewer opens the link, tries real posts, and leaves comments on the PR. The agent revises that same preview, and the maintainer approves before merging. Keep YouTube working throughout. First prove one platform and one complete review cycle, then reuse the setup for the others. The full handoff is in the maintainer’s Obsidian Inbox note “media-extractor-platform-integration-and-review-loop”.
