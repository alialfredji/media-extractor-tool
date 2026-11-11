## Change

Implements the reliable preview feedback loop for [issue #10](https://github.com/alialfredji/media-extractor-tool/issues/10): portable trusted configuration, general-project preview identity, immutable builds and durable recovery/delivery operations. Preserves baseline installs with validated PR URL metadata, explicit source-ownership reconciliation, and renewal state that reports the served expiry separately from the requested window.

## Risks and limits

The controller correction awaits fresh independent review and is not installed by this change. Two real maintainer feedback cycles, protected deployed-head verification on the same private preview and received private ready links remain pending. Local regressions do not prove live delivery; production is a separately approved milestone.

## Review

Review the trust boundaries and recovery behavior using the [implementation evidence](https://github.com/alialfredji/media-extractor-tool/blob/shared/preview-review-loop/docs/feedback-loop-implementation.md) and [operator runbook](https://github.com/alialfredji/media-extractor-tool/blob/shared/preview-review-loop/docs/preview-review-loop.md). After authorized delivery, test the general preview label/link and existing paste → inspect → copy/download flow on the same revision-matched private preview. Keep this PR draft until the live gates are proven.
