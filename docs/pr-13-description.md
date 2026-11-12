> Historical preview workflow: controller/enrollment/deployment instructions and results below are superseded by [on-request worktree previews](previews.md). Product scope and historical evidence are preserved; do not execute the retired operational instructions.

## Change

Implements the reliable preview feedback loop for [issue #10](https://github.com/alialfredji/media-extractor-tool/issues/10): portable trusted configuration, general-project preview identity, immutable builds and durable recovery/delivery operations. Preserves baseline installs with validated PR URL metadata, explicit source-ownership reconciliation, and renewal state that reports the served expiry separately from the requested window. Fixes the real Compose/Buildx build failure using an explicit trusted app-only Bake definition with exact Dockerfile/source read entitlements.

## Risks and limits

The latest build correction awaits fresh independent review and is not installed by this change. The prior installed attempt failed before activation; its older preview remains serving and its dedicated scheduler must remain stopped until the repaired release passes manual gates. Two real maintainer feedback cycles, protected deployed-head verification on the same private preview and received private ready links remain pending. Local build/regression proof does not prove live delivery; production is a separately approved milestone.

## Review

Review the trust boundaries and recovery behavior using the [implementation evidence](https://github.com/alialfredji/media-extractor-tool/blob/shared/preview-review-loop/docs/feedback-loop-implementation.md) and [operator runbook](https://github.com/alialfredji/media-extractor-tool/blob/shared/preview-review-loop/docs/preview-review-loop.md). After authorized delivery, test the general preview label/link and existing paste → inspect → copy/download flow on the same revision-matched private preview. Keep this PR draft until the live gates are proven.
