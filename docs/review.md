# Review guidance

Use [CONTRIBUTING](../CONTRIBUTING.md) and [the platform contract](platform-development.md). Local `review-pr`/`review-security` skills are optional tools, not installed GitHub automation.

## Priorities

- Preserve YouTube and legacy `extract_youtube`; only completed, verified adapters count as support. One platform per issue/PR/package; coordinate shared changes.
- Verify HTTP/MCP parity through `ExtractionService`, original-adapter dispatch for later assets, and honest unavailable metadata.
- Treat URLs, redirects, provider metadata, bytes and filenames as untrusted. Inspect URL/network allowlists, subprocess arguments, artifact containment, resource limits, cancellation and cleanup closely, even in small diffs.
- Preserve loopback-only API/local MCP; remote previews use the protected gateway. Keep sign-in tokens/secrets out of PRs, logs and screenshots.
- UI follows design guidance: inspect paste → inspect → copy/download, feedback and keyboard access. Labels must reflect actual provider/hosting capabilities.

## Evidence

Apply CONTRIBUTING's check and visual-evidence rules: `npm run check` for code; formatting/links/consistency for docs; screenshot for small UI fixes; protected PR-head preview for larger product/platform reviews. Record actual revision/results and blocked/unexecuted checks. Docs-only work needs no preview or fresh provider calls.

For platform/acquisition work, separately record current results for 3–5 bounded public URLs, supported types, exclusions and feature-specific limits. Verify HTTP/MCP parity, image bytes and playable downloads where affected. Fixtures/CI do not prove live reliability.

Previews require isolated processes/ports/storage and manual steps. Hosting/notifications need independent proof; PRs/templates do not create them.

## Report and approval

Identify base/head. Default to compact standard-depth review, escalating for risk. Return one deduplicated report of evidenced defects; distinguish verification/readiness gaps from defects and optional suggestions. Check repository/task requirements too.

Confirm cleanup, autonomous decisions and plan departures are reported with reasons/impact; material departures must be surfaced before implementation so Ali can redirect. Direct fixes report in chat.

Keep revisions on the same PR; refresh evidence for current head and verify fixes/affected interactions. A readiness recommendation does not approve or merge; Ali approves before merge.
