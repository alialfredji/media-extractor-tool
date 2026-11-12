# Development

Follow root and applicable nested [AGENTS.md](AGENTS.md). Setup: [README](README.md) and [environment](docs/environment.md). Code map: [architecture](docs/architecture.md).

## Task scope

- Quick, bounded copy/docs or localized bug fixes may use the current checkout without an issue, new branch or worktree, preserving other work.
- Larger work—including platforms, shared contracts, security boundaries and broad refactors—requires an assigned GitHub issue and isolated branch/worktree from current main. Escalate a growing quick fix into that workflow.
- Platform work follows [the platform contract](docs/platform-development.md): claim the issue, own the package/tests, keep one platform per PR, and coordinate shared contract, registry, UI and dependency/lockfile edits.
- Improve directly involved code when useful; propose unrelated restructuring separately. Identify cleanup, autonomous decisions and plan departures with reasons and scope/behavior impact. Surface material departures before implementation so the maintainer can redirect.

## Completion

- Code: run `npm run check`; record revision/results and blocked or unexecuted checks in CI, verification records or the handoff. Docs-only: check formatting, links and consistency; no preview or fresh provider calls needed.
- Separate fixture/automated evidence from current live-provider results. Platform/acquisition work also requires the platform contract's live and actual-media proof.
- Every UI change needs visual evidence: a screenshot suffices for a small fix. Identify revision and fixture/live context. Larger product/platform reviews require a protected preview of the current PR worktree, manual steps and known limits. Retain the same PR/preview for revisions.
- Report outcome, cleanup/decisions, verification, limitations and visual evidence in the PR or chat handoff before shipping.

For implementation and review delivery, follow the [media-extractor-review skill](.agents/skills/media-extractor-review/SKILL.md). Agents own requested preview startup, verification and same-PR revisions using [the preview command](docs/previews.md). Requested edits to an actively previewed worktree require refresh and notification to the exact approved destination in that runbook. Record source HEAD and dirty status; dev previews are mutable. Hosting and notification success require live proof.

Use the PR template and [review guide](docs/review.md). Optional local `review-pr`/`review-security` skills do not replace checks or approval. Preserve others' work. Maintainers approve merges; the quick-fix exception does not authorize merging or deployment.
