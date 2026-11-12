> Historical preview workflow: controller/enrollment instructions in this plan are superseded by [simple worktree previews](simple-worktree-previews.md). Other product scope remains historical planning, not implemented behavior.

# Reliable preview feedback loop — PR 13 revision plan

Status: planned, not implemented. Prepared 10 November 2026 against PR 13 head `f3852b3216c4033be4fe402063a7f5833914d21b`.

This plan updates the implementation approach for issue #10 and PR #13. It supersedes conflicting delivery instructions in the older preview plan; historical verification remains historical. Implement on the existing PR branch in its isolated worktree, preserving other work. Refresh the head and review findings before editing. This planning deliverable does not install controllers, send messages, merge, or deploy production.

## Outcome and settled decisions

The maintainer opens a working private preview, tests it, leaves explicit PR feedback, and receives a new ready link after the worker changes the same branch and the system checks, builds, deploys, and verifies it. The preview hostname stays the same. The system handles ordinary preparation and recovery; the maintainer handles product feedback and release approval.

- Keep automatic feedback dispatch and the host-based worker. Host execution is an accepted development trust model, not a sandbox claim. Do not add containerizing workers as a prerequisite.
- Keep the existing host and routing stack. Parameterize installation details rather than build a universal hosting framework or add another service.
- Reuse application builds and deployment operations for preview and eventual production. Keep their access, lifetime, storage, and approval policies explicit and separate.
- Keep the network relay. Share transport mechanics; keep provider destination policies narrow. This is outbound containment, not an anti-bot proxy.
- Support general application changes as well as platform changes. Preview identity is independent of supported extraction providers.
- Use neutral roles in all project prose. Keep required real repository links functional; do not replace account identifiers inside valid URLs with broken placeholders.
- Merge and production promotion still require explicit maintainer approval. Ready previews never imply approved releases.

## Compact delivery sequence

1. Reconcile guidance and configuration; remove personal prose and contradictory PR requirements.
2. Make build, metadata, and deployment work for any project change and new workspace packages.
3. Make feedback, deployment, notification, and recovery a durable loop with bounded resources.
4. Prove the complete loop with real feedback, then a second iteration and recovery cases.
5. Reuse the verified build/deployment foundation for a separately approved production release.

## 1. Guidance and installation configuration

Owned areas: root guidance, review/delivery skill, preview runbook, deployment configuration and tests, PR description draft.

- [ ] Rename or clarify `media-extractor-review` as a delivery skill. Keep `review-pr` responsible for reviewing code. Its short instructions should cover prepare → verify → deliver → revise, linking the operator runbook for machine operations.
- [ ] Align all guidance with `Change`, optional `Risks and limits`, and `Review`. Put detailed results, revision IDs, and operational history in verification records and the controller comment, not the PR description. Use sample guidance appropriate to the change; docs-only changes need no fresh provider calls.
- [ ] Search tracked Markdown and generated prose templates for personal names and first-person owner-specific instructions. Replace with maintainer/developer/reviewer/user. Include existing guidance and historical plans where prose presents personal requirements as project rules; retain dated factual evidence accurately. Add a simple documentation check for prohibited personal prose, with explicit URL/code exceptions rather than stripping identifiers indiscriminately.
- [ ] Introduce one validated operator configuration for repository, authorized feedback actors, hostname suffix, installation/state paths, executable paths, worker profile, and approved private delivery destination. Keep secrets in restricted files. Provide a portable example without private values.
- [ ] Reject invalid origins, unsafe path overlap, unknown recipients, and unintended repository/branch targets. Resolve tools once during setup and validate them. Avoid reading settings from changing PR code for trusted operations.
- [ ] Provide a migration check that maps existing settings to the new schema without changing live URLs, tokens, expiry, schedules, or unrelated services. Install reviewed controller revisions explicitly with backup and rollback.

Acceptance: one installation can be configured without source edits; default settings preserve the current installation; documentation has one consistent short PR contract. No test or document claims configuration alone proves a running installation.

## 2. Reusable application and deployment boundary

Owned areas: `deploy/Dockerfile`, Compose/controller build paths, server runtime metadata, contracts if needed, web preview strip, network transport and provider policy tests.

- [ ] Make workspace dependency installation independent of a list of current provider packages. Prefer a simple complete source copy before `npm ci` initially, with a strict `.dockerignore`; optimize dependency-layer caching only if build measurements justify it. Test a fixture workspace with a dependency and its lockfile, not merely a renamed label.
- [ ] Produce a revision-labelled immutable application image. Record commit and image identity together. Deployment must run that artifact rather than rebuilding an unspecified moving branch.
- [ ] Return validated optional preview metadata: PR URL, revision, display label and expiry. Remove the YouTube-only frontend condition and hardcoded repository URL. Use a project-level label for general changes. Metadata must not advertise unsupported platforms.
- [ ] Keep the same-origin UI/API/MCP/artifact flow and all existing local defaults. Preserve protected remote access, cookie continuity across normal rebuilds, fragment cleanup, and token secrecy.
- [ ] Move proven generic proxy parsing, tunnel establishment, public-address validation and request mechanics behind a small shared transport boundary where appropriate. Keep provider URL rules with the provider. Avoid having another platform import networking from the YouTube package.
- [ ] Retain separately reviewed relay policy outside PR control. A new provider declares its required destinations; adding these requires a bounded trusted-policy update. Do not automatically trust arbitrary domains from a provider manifest.
- [ ] Give deployment explicit operations such as validate, build, deploy, verify, rollback, renew and retire, reusable from manual agent commands and the scheduler. Keep GitHub polling/worker/notifier orchestration outside application runtime code.
- [ ] Define preview configuration separately from the future production profile. The immediate implementation must not make production public or bypass preview authentication to simulate production readiness.

Acceptance: current YouTube behavior and legacy MCP remain intact; a general-project preview shows its actual PR and revision; another workspace builds; alternate repository configuration generates the correct link. Local relay integration tests cover permitted/rejected hosts, redirects, failed CONNECT, timeout, cancellation, and cleanup. Trusted policy review remains explicit.

## 3. Durable feedback and readiness

Owned areas: controller, feedback queue/handoff, notifier adapter, operator commands and focused lifecycle tests.

Model the lifecycle explicitly: feedback queued → worker active → checks pending → building → verifying → ready → delivered. Failed, blocked, superseded and retired are distinct states. Track event ID, PR, observed head, current target head, deployed image/revision, and delivery attempt separately; never treat worker completion as deployment proof.

- [ ] Accept only authorized explicit PR feedback or changes-requested reviews. Deduplicate by source event ID and serialize edits for the same PR. Do not dispatch arbitrary comments or provider content as instructions.
- [ ] Retain same-branch, normal-push behavior. Preserve dirty/diverged work and report an actionable blocker. Reassess queued feedback against the latest head. Limit concurrent workers/previews to the existing small host capacity.
- [ ] Recheck exact head before deploying and before readiness. Superseded builds cannot send a new ready event. Require the expected CI check identity as well as its successful current-head result.
- [ ] Build the candidate before switching the existing preview. Keep the previous healthy revision available where possible; after activation, verify protected public revision and affected capabilities. If verification fails, restore and verify the last good runtime. Report that it is older rather than calling it the new preview.
- [ ] Select verification by change: general app health/access and relevant UI flow for general work; actual media checks for acquisition/network changes; platform-specific samples for a new provider. Provider outages must be reported without corrupting feedback state or causing endless builds.
- [ ] Give the reviewer one short ready message containing the private working link, PR, revision and what to try. Keep one updatable public PR preview comment with a plain URL only. The same URL returns after each accepted revision; access renewal may issue a new private capability.
- [ ] Add bounded retry/backoff for known transient failures, with a durable notification outbox. Use transport idempotency or receipt reconciliation when supported. When send outcome is ambiguous and cannot be reconciled, mark delivery uncertain and surface recovery; do not promise exactly-once delivery or silently suppress the link forever. A definite unsent failure may retry automatically.
- [ ] Add operator status/retry/renew/retire commands. Report stage and safe error category without secrets. Avoid new dashboards. Stop reprocessing blocked events until an explicit recovery or relevant state change.
- [ ] Bound source worktree, image, log and temporary-file retention. Keep active and rollback artifacts plus a small configurable history; protect active builds and workers under locks. Only remove controller-owned resources whose ownership and non-use are verified. Never prune global Docker resources or dirty worktrees.
- [ ] Make explicit retirement revoke access promptly and remove only the owned route/runtime. Closed/expired previews retire automatically. Removing enrollment must have documented behavior; prefer retire as an explicit operation rather than an ambiguous silent skip.

Acceptance: duplicate events and process restarts do not create duplicate worker jobs; stale revisions are never announced ready; failed builds preserve the previous preview; notifier failure does not destroy healthy deployment; storage remains bounded after repeated revisions; ordinary transient failures recover without maintainer involvement.

## 4. Validation and real completion gate

- [ ] Run `npm run check` on the implementation head. Include lifecycle regression tests that prove recovery behavior, not just mocked command construction. Record fixture results separately from live provider results.
- [ ] Test clean browser access, refresh, rebuilt-preview cookie continuity, expired/renewed access, unauthorized UI/API/MCP/files, and secret-free logs/screenshots. Inspect narrow and desktop layouts and retain visual evidence for UI changes.
- [ ] Install the exact reviewed trusted controller revision following backup/manual-pass/rollback procedure. Inspect effective Compose isolation and resource limits; a proxy environment variable alone is insufficient.
- [ ] Exercise a real maintainer feedback request through the host worker, same-PR commit, successful current-head checks, build, public SHA match, working media and private ready-link receipt. Do not fabricate maintainer feedback to claim this proof.
- [ ] Repeat with a second requested revision to demonstrate sustained iteration, not just first-run success. Record stage timestamps so feedback-to-ready delay can be understood; keep the existing polling cadence initially and reduce it only if it dominates observed delay.
- [ ] Safely demonstrate a failed candidate and recovery, a duplicate event, controller restart, transient notification failure, and explicit retirement using controlled fixtures/test previews. Do not disrupt the real review window to test expiry without coordination.

Done means: the reviewer can follow the delivered link, see the correct revision, test the working app, request a change, and receive a working updated link without operating build/deployment tools. Remaining provider limits are visible and honest. This gate completes the preview loop, not production approval.

## 5. Production release using the same foundation

This is the next milestone, not an added public launch inside PR 13.

- [ ] Reuse the application Dockerfile/image format, deployment operations, health verification, network relay and rollback mechanism. Supply a production profile with a stable origin, separate secrets/storage/resource limits and a non-preview lifecycle.
- [ ] Before implementation, define the intended audience: private operator use, invited users, or public service. That later release choice determines authentication, quotas and abuse controls; it does not block the preview loop.
- [ ] Replace temporary shared preview access with the production access policy. Do not simply disable expiry/authentication. Keep preview capabilities and production credentials separate.
- [ ] Define temporary-media retention and restart/job behavior explicitly. Add durable job state only if the production product promises it. Do not add a database merely for completeness.
- [ ] Measure representative simultaneous extraction and video jobs, timeouts, memory, disk and cancellation. Set capacity and limits from results; preserve other host services.
- [ ] Release only an approved checked artifact. If merging changes the commit, build and verify the resulting release commit instead of claiming it is the previously tested image. Verify stable access, extraction, real downloads and rollback before declaring shipped.

## Scope and handoff

Implement stages 1–4 as revisions to PR 13, with issue #10 as the existing task. Avoid unrelated platform implementation or production launch. Coordinate contract/lockfile/shared-network changes in one sequence. Keep the PR draft until the real loop proof is complete. Preserve a short PR body and link to detailed evidence. Any materially changed trust boundary or departure from this plan must be surfaced before shipping.

Drawing: [editable preview feedback loop](preview-feedback-loop.tldraw). The drawing shows planned behavior, not evidence of implementation.
