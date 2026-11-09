# Development

Follow [README.md](README.md) to install and run, [the architecture map](docs/architecture.md) to find the owning layer, and [environment guidance](docs/environment.md) for local/mac13/cloud work. Read root and applicable nested `AGENTS.md` files before editing.

## Task scope

Quick, bounded fixes can be made directly in the current checkout without an issue, new branch or worktree, provided they do not interfere with other work. Small copy/docs fixes and localized bug fixes qualify; new platforms, shared contract changes, security-boundary changes and broad refactors use an isolated issue/branch/worktree workflow. If a quick fix grows into larger work, surface the scope change and move it into that workflow.

For larger changes, work from the assigned GitHub issue in an isolated branch/worktree based on current main. For a platform integration, claim its issue and follow [the platform development guide](docs/platform-development.md). Keep one platform per PR; do not implement another platform as incidental scope.

Improve directly involved code when it makes the fix clearer, and identify that cleanup separately in the handoff/PR. Explain autonomous decisions and departures from the original plan, their reasons and their effect on scope or behavior. Surface material departures before implementation/shipping so Ali has a chance to redirect; propose unrelated restructuring separately.

You are not alone in the repository. Preserve other work. Own your platform package and its tests; coordinate shared contract, registry, dependency/lockfile and UI edits before making them. Never merge without Ali's review.

## Completion and evidence

- Run `npm run check` for code changes and before opening a code PR. Record results and revision, including checks blocked or not run. For documentation-only work, check formatting, links and consistency; no product preview or fresh provider calls are required.
- Keep automated/fixture checks separate from current live-provider results. Platform/acquisition work follows the platform contract's live and actual-media requirements.
- Every UI change needs something Ali can see. A screenshot is sufficient for a small UI fix; show the affected result and identify its revision and fixture/live context. Larger product/platform reviews require a working protected preview matching the PR head, with short manual steps and known limits. Keep the same PR and preview for revisions.
- Report the outcome, incidental cleanup and autonomous decisions, verification, limitations and visual evidence. For a direct fix without a PR, put that information in the chat handoff before shipping.

Use the default PR template and [review guidance](docs/review.md) for PRs. The reusable `review-pr` and `review-security` skills can assist locally, but do not replace required checks or Ali's approval. A quick-fix exception does not authorize merging or deployment.
