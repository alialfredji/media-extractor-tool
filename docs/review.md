# Review guidance

Use [CONTRIBUTING](../CONTRIBUTING.md) and [the platform contract](platform-development.md). Local `review-pr`/`review-security` skills are optional tools, not installed GitHub automation.

## Priorities

- Preserve YouTube and legacy `extract_youtube`; only completed, verified adapters count as support. One platform per issue/PR/package; coordinate shared changes.
- Verify HTTP/MCP parity through `ExtractionService`, original-adapter dispatch for later assets, and honest unavailable metadata.
- Treat URLs, redirects, provider metadata, bytes and filenames as untrusted. Inspect URL/network allowlists, subprocess arguments, artifact containment, resource limits, cancellation and cleanup closely, even in small diffs.
- Preserve loopback-only API/local MCP; remote previews use the protected gateway. Keep sign-in tokens/secrets out of PRs, logs and screenshots.
- UI follows design guidance: inspect paste → inspect → copy/download, feedback and keyboard access. Labels must reflect actual provider/hosting capabilities.

## Evidence

Apply CONTRIBUTING's check and visual-evidence rules: `npm run check` for code; formatting/links/consistency for docs; screenshot for small UI fixes; protected current-worktree preview for larger product/platform reviews. Record revisions, results and blocked/unexecuted checks in CI, verification records or the handoff. Docs-only work needs no preview or fresh provider calls.

For platform/acquisition work, separately record current results for 3–5 bounded public URLs, supported types, exclusions and feature-specific limits. Verify HTTP/MCP parity, image bytes and playable downloads where affected. Fixtures/CI do not prove live reliability.

Use [the preview command](previews.md) on request. Previews require isolated processes/ports/storage and manual steps. Record HEAD, dirty status, mode and expiry; dev source remains mutable. Hosting/notifications need independent proof; PRs/templates do not create them.

## PR descriptions

Follow the [authoring guide](../.agents/skills/review-pr/references/pr-authoring.md). Prefer short descriptions; add detail when complexity, risk or a decision needs explanation. Keep relevant limits, blockers and review steps visible. Omit commit hashes and routine test-run reporting. Required verification still happens and is recorded separately.

Use **Change**, optional **Risks and limits**, then **Review**, in that order. Put blockers under Risks and limits, and preview links/manual steps under Review. Keep headings consistent; vary the detail with complexity. The description explains the change; the review report assesses it.

## Report and approval

Identify base/head. Default to compact standard-depth review, escalating for risk. Return one deduplicated report of evidenced defects; distinguish verification/readiness gaps from defects and optional suggestions. Check repository/task requirements too.

Confirm cleanup, autonomous decisions and plan departures are reported with reasons/impact; material departures must be surfaced before implementation so the maintainer can redirect. Direct fixes report in chat.

Keep revisions on the same PR; refresh evidence for current head and verify fixes/affected interactions. A readiness recommendation does not approve or merge; the maintainer approves before merge.
