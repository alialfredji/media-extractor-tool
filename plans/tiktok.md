# TikTok agent implementation plan

> Implementation decision, 13 November 2026: Ali explicitly instructed “skip comments for tiktok”. Comment bodies, replies and pagination are excluded from this integration. Provider-reported comment counts remain included. Codex CLI is the required real AI client. Original planning text below is retained as the baseline; this decision supersedes its comments acceptance requirements.

Updated 13 November 2026. Assignment: [issue #2](https://github.com/alialfredji/media-extractor-tool/issues/2). **Planning only; TikTok is not enabled.** This local plan supersedes its older duplicated roadmap text. The issue body has not been synchronized.

Ali reads the [decision sheet](tiktok-decisions.md). The implementing agent follows this plan and the [QA contract](../docs/tiktok-qa-plan.md). Use the [source map](../docs/tiktok-integration-map.md) for exact source paths, fields and URL families.

## Required outcome

Retain every public data group Save for Later captures for TikTok, add comment bodies/replies, and provide the existing YouTube-style paste → inspect → copy/download workflow through the frontend, HTTP and MCP. A consuming AI must obtain actual text/media for analysis and repurposing.

A working web view alone, metadata-only video result, or a URL the MCP client cannot retrieve does not satisfy the task. Required coverage gaps remain open acceptance items.

| Capability        | Completion means                                                                                                                                             |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| URLs              | Creator video/photo, share, embed/player and vm/vt/t shortlinks resolve safely; profiles/pages receive truthful metadata or unsupported/unavailable outcomes |
| Metadata          | Caption/text, creator, timestamps, available counts and language; modern/legacy aliases normalized; no invented values                                       |
| Images/carousels  | Ordered usable images, dimensions, stable source identity and role; preview/download bytes; covers separate from originals/display images                    |
| Video             | Selected-video acquisition, playback/download, expiry handling and real artifact delivery                                                                    |
| Captions/speech   | Source tracks, real timing/provenance; existing caption-first backend speech, progress/cancel/retry and supported exports                                    |
| Comments/replies  | New acquisition, bounded pagination, hierarchy, deduplication, independent failures and honest coverage                                                      |
| Other source data | Sound/link relations, diagnostics and sanitized selected item/oEmbed fields in a bounded provider export                                                     |
| AI use            | Equivalent structured data and file access through MCP; client can retrieve and view a carousel reference image                                              |

Keep existing YouTube behavior, configuration, speech provider/budget and resource limits. Extend shared features where needed without asking Ali to choose routine schema/UI details. Extraction stays here; summarization, OCR, template analysis, generation and editing belong to the consuming AI. Independent soundtrack downloads, collection crawling and live recording are additional scope, not implied by recognizing those URLs.

## Before implementation

1. Read root AGENTS.md, CONTRIBUTING.md, [architecture](../docs/architecture.md), [platform contract](../docs/platform-development.md), [speech contract](../docs/TRANSCRIPTION.md), and nested instructions for edited areas. Follow the repository delivery skill.
2. Claim issue #2 and create isolated branch/worktree `platform/tiktok` from accepted current main. Record owner, exact base SHA, owned files, supported routes/exclusions. Preserve other platform work and coordinate shared files.
3. Recheck source main and current target behavior. Audit revisions: Save for Later `04dab650081baed8ae835e2da90c356e2efb1320`; target `3fbc331a8438a06718b2d913b82f37e1b10c6e58`. Implement from current main, not the historical audit base.
4. Create the QA URL manifest from all collected examples; obtain missing caption/comment/shortlink samples. Identify Ali's actual MCP client and its artifact/auth capabilities early. No worker or preview starts merely because this plan exists.

## 1. Prove sources and surface blockers early

Verify hydration, embed and oEmbed fallbacks, useful metadata and actual media. Investigate a public comment/reply source first: Save for Later's TikTok adapter has none. Do not defer that uncertainty until after video implementation.

If required acquisition needs login, a paid service, extra budget or reduced coverage, give Ali failed examples, tested alternatives, your recommendation, cost/privacy implications and coverage impact. Continue independent authorized work. Do not silently add that dependency or drop requirements.

**Gate:** initial source-feasibility and URL report; comments either proven feasible or explicitly blocked with a concrete decision request. Fixtures are not public-source proof.

## 2. Coordinate the shared contract additions

Extend existing contracts rather than creating a parallel schema:

- Nullable platform IDs and explicit profile/page outcomes; preserve YouTube kinds. Photo carousels use post semantics with a layout/type where needed.
- Optional creator ID/handle/avatar/verification, content language, shares/saves and availability. Map `playCount/diggCount/commentCount/shareCount/collectCount` and legacy aliases.
- Ordered provider asset IDs/positions, per-video duration and thumbnail associations. Keep public IDs service-issued and source ownership stable.
- Sound and linked-URL relations; sound identity does not establish downloadable audio.
- Caption track inventory, selection/provenance and genuine segments, preserving current bounds and per-asset captions.
- Comments/replies plus state/reason, reported count, fetched top-level/reply counts, ordering, cursor/has-more, limits and truncation. Keep feature outcomes independent.
- Sanitized provider export with explicit byte/depth/array bounds and omission/truncation status. Keep credentials and signed acquisition URLs server-side; common public fields must not require debug mode.

Prefer additive optional fields. Document any schema/version migration and prove existing clients/fixtures remain compatible. Do not copy obsolete scaffolding or rewrite unrelated YouTube behavior.

**Gate:** every source-ledger group has a normalized destination or explicit bounded/redacted retention policy; shared additions and compatibility approach are recorded.

## 3. Deliver video and transcript end to end

Create `packages/tiktok/` for identity/shortlink resolution, checked fetching, hydration/embed/oEmbed parsing, normalization and image/video/audio acquisition. Implement the current PlatformAdapter boundary and dependency checks. Register only a working adapter; no runtime imports from Save for Later.

Use ExtractionService, current HTTP and generic MCP tools. Preserve legacy `extract_youtube`. Reuse download/transcription jobs, storage/retention, cancellation and file delivery; do not add separate TikTok servers.

Deliver one public-video slice through frontend, HTTP and MCP: metadata, cover, selected playable video, download job/file access, captions-first transcript and backend speech fallback. Metadata returns without waiting for speech. Retain real cues; never invent SRT/VTT timing. Report no-audio/no-speech/partial/failed/cancelled separately. Bind all transcripts to the exact asset.

**Gate:** an actual downloaded video plays and HTTP plus the target MCP client can retrieve it; caption/speech ownership and exports are verified.

## 4. Complete carousel, URL and metadata parity

Preserve photo order and stable image identity, distinguish covers and original/display images, and serve preview/download bytes. Handle creator/share/embed/player/shortlinks without forcing photo posts into video semantics. Return profile/page metadata or explicit unsupported/unavailable outcomes without fabricated post IDs or automatic collection crawling.

Adapt React/shadcn labels, validation, filenames, playback and per-asset selection. Never send TikTok links to the YouTube iframe. Provide text copy, normalized JSON, common metadata, relations and bounded provider details; render provider text safely.

Refresh expired sources only within a bounded retry using the stored post and exact provider asset identity; fail if the selected item disappeared. Never substitute siblings. Keep TikTok network rules inside its package, propagate abort signals, validate derived URLs/redirects/DNS, and preserve streamed limits, subprocess egress boundaries, containment and cleanup.

**Gate:** ledger parity and real ordered carousel bytes through all surfaces, with failure/expiry behavior demonstrated.

## 5. Deliver comments through the same service

Use the source proven in step 1. Add one service operation with paired HTTP/MCP acquisition/paging and frontend comments/replies. Proposed endpoint names in the source map are not existing APIs; settle compatible names during implementation.

Initial inspection must not wait for a whole thread. Use bounded jobs/polling/cancellation if needed. Accept stored extraction IDs, limits and opaque service cursors, never arbitrary fetch URLs or provider secrets. Retain partial pages, deduplicate IDs and preserve parent/root relationships; paginate replies separately where required.

Empty, disabled, restricted, sampled, limited, failed and complete coverage differ. Reported comment count is never the fetched collection. If acquisition remains blocked, leave this step and full acceptance open.

**Gate:** comments/replies and next-page retrieval work through HTTP, MCP and UI with equivalent coverage; limits/errors/cancellation are verified.

## 6. Verify and deliver for review

Execute the [QA contract](../docs/tiktok-qa-plan.md) for every manifest link, run `npm run check`, and preserve YouTube regressions. Record exact revision/dirty state, fixtures versus live outcomes, byte checks and blocked/unexecuted checks. Obtain UI visual evidence. Supply a protected current-worktree preview when requested using the repository workflow; retain the same PR/preview for revisions.

Ali gets only **passed / failed / needs your decision**, the preview and five AI instructions from the decision sheet. Keep detailed per-link evidence in a verification record. The PR links issue #2, states final behavior/limits and includes 3–5 public examples and manual steps. Hosting/notification claims require proof. Wait for maintainer approval before merge.

## Completion rule

Complete means source parity plus requested comments/transcripts, real image/video delivery, equivalent frontend/HTTP/MCP behavior, recorded full URL QA and preserved YouTube behavior. Expected restrictions can pass classification tests; required public media that cannot be extracted remains a coverage failure. Any reduced scope needs Ali's explicit acceptance before calling it complete.

Planning baseline: the audit's 10 deterministic source tests passed. Three metadata probes returned a video source and profile metadata; the carousel returned unavailable/restricted. These did not download media/comments or test new-tool TikTok functionality. Start implementation QA from this mixed baseline.
