# Review guidance

Use this with [CONTRIBUTING.md](../CONTRIBUTING.md) and the [platform integration contract](platform-development.md). It adds project facts to the reusable `review-pr` and `review-security` skills; human reviewers can use the same guidance directly. The skills are optional local tools, not installed GitHub automation.

## Review priorities

- Preserve the working YouTube flow and legacy `extract_youtube` tool. Only enabled, verified adapters represent supported platforms. Keep one platform per issue/PR and implementation in its own package; coordinate shared contracts, registry, UI and dependencies.
- HTTP and MCP use the shared `ExtractionService`. Verify dispatch and later asset operations use the adapter that created the extraction; do not invent unavailable metadata to satisfy a schema.
- Treat source URLs, redirects, provider metadata, downloaded bytes and filenames as untrusted. Review changes to URL/network allowlists, subprocess arguments, artifact containment, resource limits, cancellation and cleanup closely. A small change at these boundaries deserves focused security inspection.
- Preserve the loopback-only API and local MCP boundary. Remote product previews use the protected gateway; do not expose unauthenticated application ports. Access tokens/sign-in secrets do not belong in PR bodies, logs or screenshots.
- For UI changes, follow the applicable design guidance and inspect the rendered paste → inspect → copy/download flow, including essential feedback and keyboard access. Do not imply unsupported provider or hosting capabilities.

## Evidence and readiness

For code changes, run `npm run check`: types, lint, formatting, fixture/integration tests, production build, browser checks and secret scanning. Record the actual result and revision; report blocked/unexecuted checks honestly. For documentation-only changes, check formatting, links and consistency. CI/fixtures do not prove current live-provider reliability.

For platform or acquisition changes, record current public-provider results separately, with the contract's 3–5 sample URLs, supported types, exclusions and feature-specific limitations. Verify HTTP/MCP parity and actual image/playable-download behavior where relevant. Use bounded public examples; do not infer success from normalized fixtures.

Every UI change needs visible evidence. A screenshot suffices for a small UI fix; identify its revision and fixture/live context. Larger product/platform changes need a working protected preview and deployed commit SHA matching the PR head, plus short manual steps. Keep preview processes, ports and storage isolated. Documentation-only changes do not need a product preview or fresh provider calls. Preview hosting and notifications must be demonstrated independently; a PR or template does not create them.

## Report and approval

Default to standard depth and compact output, escalating for risk. Identify the reviewed base/head, prioritize evidenced defects, and separate verification gaps from optional suggestions. Missing required preview/live evidence is a readiness gap, not an invented implementation defect. Check requirements and repository standards separately, then provide one deduplicated report.

Check that incidental cleanup, autonomous decisions and departures from the original plan are explicitly identified with their reasons and scope/behavior impact. Material departures should have been surfaced while working so Ali can redirect before shipping. A small direct fix follows the same reporting rule in its chat handoff.

Keep revisions on the same PR, update evidence for the current head and verify fixes plus affected interactions. A recommendation of `ready for human review` does not approve or merge. Ali reviews and approves before merge, as required by the contribution policy.
