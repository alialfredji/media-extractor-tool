---
name: media-extractor-review
description: Deliver checked Media Extractor changes for maintainer review, using the same PR and protected preview for revisions. This is a delivery skill; review-pr owns code review.
---

# Media Extractor delivery

The maintainer owns scope, product feedback and merge/release approval. The developer owns preparation, checks and review evidence. This skill does not start hosting or authorize installation of changing PR code into trusted services.

## Prepare

Read AGENTS.md, README.md, CONTRIBUTING.md and docs/platform-development.md; read DESIGN.md before UI edits. Use the assigned issue and isolated branch/worktree. Preserve other work, YouTube and the legacy MCP tool. Keep provider policy in its package and coordinate shared contracts/network/dependencies.

Use the installed Node 24/26 and npm 11. Inspect actual executable versions. Follow explicit task scope: local implementation requests do not authorize live controller installation, notifications or production changes. The host-based worker is an accepted development trust model, not a container sandbox.

## Verify

Run npm run check. Record fixture checks separately from current live-provider results in a verification record. Select evidence by the change: documentation needs no provider call; general UI changes need the affected browser flow; acquisition/network changes need actual media; new providers need verified public samples and reviewed relay destinations. A fixture never proves a working provider or installation.

## Deliver

Use a short PR body: Change, optional Risks and limits, and Review. Link the issue and detailed verification record. Revision IDs, sample lists and operational history belong in that record and the controller comment. Keep the PR draft until its revision-matched protected preview and delivery gates are proven.

For authorized machine operations, read docs/preview-review-loop.md and the applicable host skill first. Use only the exact reviewed trusted controller and its validated operator configuration. Never install a moving PR controller, widen relay permissions from a manifest, expose unauthenticated remote access, or publish a private capability. The developer owns enrollment and preview verification; the reviewer only tests and supplies feedback.

Every PR must include concrete runnable review steps: setup, sample input, manual action and observable expected result, plus relevant negative cases and blocked tests/feedback instructions. Docs-only PRs can use formatting and link checks. Keep a compact checklist in the body even when linking a longer tester guide; concision must not remove the steps. Distinguish fixtures from live acceptance and never invent a preview or include private URLs/credentials.

## Revise

Consume only the durable authorized feedback ID. Reassess it against the latest same-PR head. Preserve the checked-out branch and dirty/diverged work; block with an actionable reason rather than reset or force-push. Use the configured worker profile, same remote branch and fresh checks. Complete durable feedback with the new exact checked SHA before marking the board task done. Worker completion is not deployment proof.

The trusted controller handles checks, candidate build, activation, public verification, rollback and private delivery separately. Do not fabricate a feedback event or delivery receipt. Report outstanding live gates honestly. Ready previews never authorize merge or production promotion; both require explicit maintainer approval.
