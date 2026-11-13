# TikTok QA and acceptance contract

> Implementation decision, 13 November 2026: Ali explicitly instructed “skip comments for tiktok”. Comment bodies, replies and pagination are excluded from this integration. Provider-reported comment counts remain included. Codex CLI is the required real AI client. Original planning text below is retained as the baseline; this decision supersedes its comments acceptance requirements.

This is the test plan for [issue #2](https://github.com/alialfredji/media-extractor-tool/issues/2), not a completed test report. Follow the [agent plan](../plans/tiktok.md); Ali reviews the short [decision sheet](../plans/tiktok-decisions.md).

## Record every link before testing

Create a machine-readable manifest and a verification record in the implementation worktree. Discover all TikTok examples in Save for Later and Media Extractor docs/tests, deduplicate exact URLs while retaining their source and variant, and include fresh examples Ali supplies. Synthetic fixture URLs are parser/rejection tests, not live evidence.

For each real link record source, submitted URL, expected type, canonical identity if known, expected capabilities, test time/environment/revision, frontend/HTTP/MCP outcomes, artifact results and failure reason. Keep the original row when adding a replacement. Restricted or expired examples must remain visible.

Initial public inventory from Save for Later:

| Case           | URL                                                                     |
| -------------- | ----------------------------------------------------------------------- |
| Video          | `https://www.tiktok.com/@butterflymoments.se/video/7672082875675675926` |
| Photo carousel | `https://www.tiktok.com/@zaylasstore/photo/7653056330592177430`         |
| Profile        | `https://www.tiktok.com/@butterflymoments.se`                           |
| Video embed    | `https://www.tiktok.com/embed/v2/7672082875675675926`                   |
| Carousel embed | `https://www.tiktok.com/embed/v2/7653056330592177430`                   |
| Share video    | `https://www.tiktok.com/share/video/7672082875675675926`                |

Include original tracking-bearing variants from source docs. Add real current vm/vt/t shortlinks, player/share-photo forms, caption-bearing and captionless videos, an accessible carousel, comments/replies, and expected restrictions. Until obtained, mark required samples **missing**, not passed. Fixtures cover deterministic negative cases that cannot safely/reliably be sourced live.

## Automated checks

| Area            | Required assertions                                                                                                                                          |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| URL identity    | Exact routes, tracking removal, immutable submitted URL, photo discovered through embed, bounded redirects; no network in identify                           |
| Rejection       | Deceptive hosts, credentials, unsafe schemes/ports/paths, private-network/DNS targets, malicious derived media/subtitle URLs and redirects                   |
| Parsers         | Current hydration, legacy embed, malformed/missing state, oEmbed/OG fallbacks, useful metadata despite an independent source failure                         |
| Field parity    | Every source-ledger group; modern/legacy count aliases; null versus zero; creator/language/links/sound; provider-data redaction and bounds                   |
| Assets          | Carousel order, exact selected source ID/ownership, image versus cover, missing dimensions, multi-asset handling and refresh without sibling substitution    |
| Captions/speech | Real cues/provenance, captions win, absent/failed captions, no audio/no speech, text-only/partial recognition, per-asset ownership, cancellation and exports |
| Comments        | Text/replies/parents, empty/disabled/restricted, deduplication, cursor binding, partial later-page failure, limits, cancellation and coverage                |
| Jobs/files      | Expired sources, interrupted bytes, time/byte/concurrency limits, containment, cleanup/retention, authorization and resource-link retrieval                  |
| Compatibility   | Existing YouTube video/Short/Community images/carousels, legacy MCP, shared speech and HTTP/service behavior                                                 |

Use injected fixtures/mocks for repeatable failures. Run `npm run check` on the implementation revision. Fixtures do not prove live provider success.

## Live HTTP and MCP parity

Run **every real URL in the manifest through both transports**, including restricted results. Inspect the corresponding frontend result for every row; capture screenshots for each distinct content/error state. Normalize generated IDs/timestamps when comparing semantic parity.

For each link:

1. Submit through HTTP extraction and MCP `extract_media`; validate classification, identity, text, counts, asset order, relations, provider fields and independent feature states.
2. Retrieve stored results/sections through HTTP and `get_extraction`. Verify paging and provider data; smaller MCP text must not silently drop required structured content.
3. For each image returned, fetch its original/display asset through HTTP and MCP `read_asset`. Decode bytes, inspect MIME/dimensions and match the selected carousel position. Test inline images and protected resource links separately.
4. For each video, request a download through both transports, poll it, retrieve the file asset, and probe/decode playback. Verify bytes/quality/dimensions/audio rather than trusting job metadata. Source URLs alone fail this check.
5. Read source captions or run existing transcription as applicable; poll and retrieve text/segments/exports through both transports. Compare timing and exact asset ownership. Cover no-caption/no-audio/no-speech/provider failure/cancellation with fixtures and representative live content where available.
6. Fetch comments/replies and the next page through both transports. Compare hierarchy, items and coverage. Verify deduplication, truncation and partial failures; comment errors must preserve valid post metadata.
7. Exercise authorization and expiry: the client retrieves protected files using the required credentials; expired results produce explicit recoverable errors. Redact secrets and signed source URLs from evidence.

Provider data changes between runs. Compare close captures and record differences rather than blindly requiring identical live counters/comment order. Use normalized fixtures for exact assertions.

## Real AI client acceptance

Automated MCP calls do not prove the user's AI client can retrieve or use media. Run the five instructions in the decision sheet in Ali's target client with actual deployment authentication:

| Instruction                        | Evidence required                                                                                   |
| ---------------------------------- | --------------------------------------------------------------------------------------------------- |
| Extract caption/creator/counts     | Source-grounded content with missing data identified                                                |
| Fetch carousel and inspect image 2 | Correct ordered assets and successful delivery; client can view the selected reference              |
| Download video                     | Playable file or retrievable authorized resource; client video-analysis support recorded separately |
| Get spoken transcript              | Correct asset/provenance, readable text, real timing when available, explicit partial/error outcome |
| Fetch comments and next page       | Actual text/replies, hierarchy, coverage and working pagination                                     |

Template-reference acceptance means correct image delivery to the AI. The consuming tool may analyze its layout or generate/edit an image; that is not an extractor feature. If the client cannot open media or authenticate resource requests, record the exact limitation and test a compatible delivery option. An inaccessible artifact is not a pass.

If the actual client is unavailable, complete independent checks and mark this gate **not run**. Do not claim end-to-end AI acceptance until tested.

## Evidence and pass criteria

Keep a per-link matrix with **passed / failed / blocked / not run**, and independent metadata/images/video/captions/speech/comments results. Separate fixtures and live evidence. Record revision/dirty state, environment, commands/results, redacted outputs, byte/probe evidence, screenshots, actual client and remaining limits. Identify fields unavailable, retained raw, redacted or truncated.

Expected private/deleted/unsupported outcomes pass only their classification tests. Required public media that cannot be obtained remains a coverage failure. Never remove a failed link, replace it with a fixture or mark comments complete from a count. Retest affected cases and YouTube regressions after fixes; run required completion checks on the final revision.

Ali's handoff stays short:

- **Passed:** proven frontend/HTTP/MCP capabilities and tested-link totals.
- **Failed or blocked:** exact links/features, impact and recovery options.
- **Needs your decision:** concrete access/provider/budget/scope choices, otherwise “none”.
- **Try it:** working preview, five AI instructions and detailed evidence link.

The source audit's earlier 10 passing fixtures and three metadata probes are baseline evidence. No new-tool TikTok implementation, byte delivery, comments, preview or transport parity has passed merely because this plan exists.
