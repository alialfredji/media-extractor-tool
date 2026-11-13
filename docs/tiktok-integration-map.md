# TikTok extraction and integration map

**Start here:** Ali uses the [short decision sheet](../plans/tiktok-decisions.md). The implementing agent uses the [execution plan](../plans/tiktok.md) and [QA contract](tiktok-qa-plan.md). This source audit is supporting reference; it does not need to be read end to end for product decisions.

Prepared 13 November 2026. This is a source audit and proposed implementation scope, not enabled functionality. Only YouTube is registered today.

## Evidence and scope

- Save for Later: `alialfredji/save-for-later`, main commit `04dab650081baed8ae835e2da90c356e2efb1320`. The clean local checkout matched GitHub's main ref during this audit.
- Media Extractor: base `3fbc331a8438a06718b2d913b82f37e1b10c6e58`. Existing LinkedIn/Threads documentation edits were preserved.
- Assignment: [TikTok issue #2](https://github.com/alialfredji/media-extractor-tool/issues/2), [execution plan](../plans/tiktok.md), [platform contract](platform-development.md). Implementation requires its own issue-owned worktree and PR; this bounded documentation investigation uses the current checkout.
- Requested outcome: preserve every public data group Save for Later obtains for TikTok; add timed transcripts and comment bodies; expose equivalent results and actual media through the current frontend, HTTP and MCP service.

“Any TikTok link” means classify every submitted TikTok URL and give an honest result. It cannot mean guaranteed video extraction from profiles, sound collections, search pages, live streams, private/deleted posts, or anti-bot responses. Public post extraction and collection crawling are different capabilities. Profile/page metadata available in the old tool is part of parity, even when there is no downloadable post.

## Source flow: what actually runs

1. [`mobile/lib/capture/pipeline.mjs`](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/mobile/lib/capture/pipeline.mjs) dispatches to the TikTok adapter. The application saves an initial receipt and enriches it separately. Media refresh reruns the adapter and canonicalizes its media. We reuse extraction behavior, not this app's save/sync/database lifecycle.
2. [`mobile/lib/capture/tiktok/index.mjs`](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/mobile/lib/capture/tiktok/index.mjs) identifies URLs, resolves share redirects, and fetches public HTML without credentials. It parses JSON from `__UNIVERSAL_DATA_FOR_REHYDRATION__`, `SIGI_STATE`, `__NEXT_DATA__` and `__FRONTITY_CONNECT_STATE__`. Its bounded object traversal seeks the requested item, including older embed `itemInfos` shapes.
3. If there is no item and an object ID exists, it tries `/embed/v2/<id>`. It also requests oEmbed and uses its title/author/thumbnail and HTML metadata as fallbacks. An oEmbed error can coexist with a useful extraction. Generic unavailable pages fail; the old error combines private, removed, login and bot restriction rather than distinguishing them reliably.
4. It emits identity, content, ordered media, transcript, relations, warnings and extractor provenance. Photos take precedence over video-like metadata for photo posts. A cover alone is a thumbnail, not proof of an original image or downloadable video.
5. Subtitle discovery uses `video.subtitleInfos` or `video.claInfo.captionInfos`; it selects an English track or the first track, fetches it, retains raw subtitle text, and flattens normalized text. It does not produce timed segments. Missing subtitles do not imply missing speech.
6. [`mobile/lib/saved-item.mjs`](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/mobile/lib/saved-item.mjs) canonicalizes the rich result with bounded media/comments. That normalization is not lossless. In particular it reads `stats.views/likes/comments`, while modern TikTok item stats can be `playCount/diggCount/commentCount`. Porting the normalizer literally would lose those counts. The old embed branch already maps some aliases.
7. [`api/src/media/worker.ts`](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/api/src/media/worker.ts) tries a direct video source, then [`video-extractor.ts`](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/api/src/media/video-extractor.ts) uses `yt-dlp` on the page URL with a selected playlist position. Image jobs are separate. Merely finding a source URL is not successful byte delivery.
8. [`mobile/lib/video-transcription-state.mjs`](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/mobile/lib/video-transcription-state.mjs) and [`video-transcription.js`](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/mobile/lib/video-transcription.js) provide a separate native-device speech path for eligible direct video URLs. The new tool must use its existing backend speech jobs so an MCP client needs no phone or open browser.
9. [`raw-extraction.mjs`](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/mobile/lib/capture/raw-extraction.mjs) retains sanitized source objects separately. Preserve this inspectability through bounded provider data; do not expose credentials or publish expiring signed URLs in durable debug output.

## URL behavior and proposed product contract

| URL family                                                      | Old behavior                                                           | Required new behavior                                                                                                         |
| --------------------------------------------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `/@creator/video/<id>`                                          | Video identity, public extraction                                      | Full post extraction and selected-video actions                                                                               |
| `/@creator/photo/<id>`                                          | Ordered photo post                                                     | Full image carousel extraction, individual original downloads                                                                 |
| `/embed/<id>`, `/embed/v2/<id>`, `/player/v1/<id>`              | Identifies as video; embedded item can reveal photo post               | Resolve actual post type; never force carousel into video                                                                     |
| `/share/video/<id>`, `/share/photo/<id>`                        | Recognized object ID                                                   | Same post result as creator URL where resolvable                                                                              |
| `vm.tiktok.com`, `vt.tiktok.com`, `/t/<token>`                  | Up to five checked redirect steps                                      | Bounded per-hop resolution, then the same classification and extraction                                                       |
| `/@creator`                                                     | Profile identity; may obtain public metadata                           | Explicit profile metadata result, no invented post ID or automatic crawl                                                      |
| `/@creator/live`                                                | Live identity; no stream download                                      | Available public page metadata plus explicit unsupported live capture                                                         |
| `/music/...`, `/tag/...`, other TikTok pages                    | Broad identity recognition; best-effort metadata, possibly unavailable | Recognized page category and available metadata, or explicit unsupported/unavailable outcome; no implicit collection download |
| Private/deleted/login/region/bot restriction                    | Often combined unavailable error                                       | Preserve useful partial metadata and reason evidence; use a generic restriction reason when subtype is unknown                |
| Deceptive host, credentials, unsafe protocol/port/path/redirect | Some old validation exists                                             | Reject safely before fetching or following a derived destination                                                              |

Keep identification synchronous and free of network access. Exact post route patterns and an explicit set of resolvable shortlink hosts belong in the package. Broad TikTok-host recognition can classify page URLs without treating every path as a supported post. Old regexes and subdomain acceptance are research material, not the new security contract. Retain the immutable submitted URL, resolved URL, canonical URL, object type and nullable platform object ID separately. Share-link tracking parameters must not affect identity.

## Data parity ledger

“If exposed” is essential: provider omission stays null/unavailable, and every bounded export reports truncation. No finite schema can promise every future provider field; normalized public fields plus a sanitized bounded provider export prevent silent loss of fields already captured by the source adapter.

| Data group                   | Save for Later obtains                                                                    | Media Extractor mapping / required addition                                                                                                                                                       |
| ---------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity                     | Platform, object type/ID, resolved/canonical URLs                                         | Existing URLs/platform; add profile/page kinds and nullable IDs for non-post pages                                                                                                                |
| Post text                    | Title, body/description, derived fallback title                                           | `title`, `titleOrigin`, `description`; preserve hashtags, mentions, emoji and caption links in full text                                                                                          |
| Creator                      | Nickname or handle, profile URL; richer author fields in raw item                         | Keep `author.name/url`; add optional platform ID, handle, avatar and verification when exposed; leave YouTube `channelId` null                                                                    |
| Time/language                | Creation timestamp, capture time, subtitle language; other language fields may remain raw | `publishedAt`, `extractedAt`, captions language; optional content language with provenance                                                                                                        |
| Engagement                   | Raw stats; older embed aliases for likes/shares/views/comments                            | Map `playCount/views`, `diggCount/likes`, `commentCount/comments`, `shareCount/shares`, `collectCount/saves` where present; add nullable shares/saves and retain remaining stats in provider data |
| Video                        | Play/download source, cover/origin cover, width/height/duration                           | Existing video asset plus provider source identity, exact duration and thumbnail association; maintain alternate acquisition candidates internally                                                |
| Photos/carousels             | Ordered image URLs, dimensions; first usable URL per image                                | Ordered image assets with stable provider IDs/positions and role; distinguish original/display/thumbnail where source proves it; retain alternate URLs internally                                 |
| Cover                        | Video cover, origin cover, oEmbed thumbnail or OG image                                   | Explicit thumbnail asset, linked to video; never substitute for an original photo                                                                                                                 |
| Captions                     | Track list, chosen language, flat text, raw subtitles and state                           | Per-video `captions`; preserve track inventory, genuine cue timing, provenance and selection; expose text/segments/SRT/VTT through shared transcript jobs                                         |
| Speech transcript            | Separate native speech jobs for eligible media                                            | Existing backend caption-first speech pipeline, per-asset jobs, progress, cancellation and exports                                                                                                |
| Sound                        | Music ID/title/author as `sound` relation; richer raw music object                        | Typed sound relation and provider music data; sound ID does not prove an independently downloadable audio file                                                                                    |
| External links               | Caption URL relations                                                                     | Add `linked_url` relation; preserve order/deduplicate safely, do not fetch automatically                                                                                                          |
| Comment count                | Stats only                                                                                | Existing count remains distinct from fetched comment coverage                                                                                                                                     |
| Comment bodies/replies       | **Not fetched by TikTok adapter**                                                         | New bounded acquisition, normalized items, paging, coverage and UI/MCP access; separate feature acceptance                                                                                        |
| Other public provider fields | Sanitized selected item/oEmbed objects                                                    | Bounded `providerData` with provenance, redaction, availability and truncation, accessible via provider section and JSON export                                                                   |
| Diagnostics                  | Source URLs, warnings, extractor version, captured time, limitations                      | Existing diagnostics plus independent metadata/media/captions/comments outcomes; source URL discovered is not artifact delivered                                                                  |

The old adapter does not claim OCR, translation, live recording, collection crawling, guaranteed watermark-free originals, independent soundtrack downloads, or all comments. These must not appear as completed parity features. If audio-only soundtrack delivery is selected later, extend the shared asset/action contract deliberately; it is currently deferred by the platform contract.

## Fit into the current application

### Provider package and shared contracts

Implement `packages/tiktok/` with identity/resolution, checked fetching, parsers, normalization, image/video/audio acquisition, redacted fixtures and dependency checks. No runtime import of the old app. Register one completed adapter in [platforms.ts](../apps/server/src/platforms.ts). Preserve YouTube and `extract_youtube`; use `extract_media` as the generic entry point.

Coordinate these bounded additions to [contracts](../packages/contracts/src/index.ts) before implementation:

- Add explicit profile/page object representations and nullable object IDs. Keep `post` for photo posts with an optional carousel layout/type, and retain existing YouTube kinds unchanged. Do not fabricate IDs or use a video result for a profile.
- Add optional platform author fields, shares/saves, content language, ordered source positions, per-video duration and thumbnail association. Unprovided values stay null; a counter may be approximate independently of comments coverage.
- Widen relation kinds from the current video-only shape to include linked URLs and sound identity. A sound relation need not have a playable URL.
- Add bounded caption track descriptors and source provenance while preserving existing per-asset `captions` and segment bounds. Source timing must survive normalization.
- Add comments items and coverage, and independent feature states/reasons. Existing diagnostics can describe initial parser failures, but consumers need structured coverage for paginated comments.
- Keep provider data optional, sanitized and bounded, with an explicit indicator when not retained or truncated. Its current `record<string, unknown>` shape alone supplies no byte/depth policy. Availability of normalized public fields must not depend on debug mode.

### One service, HTTP and MCP

[ExtractionService](../apps/server/src/service.ts) already selects adapters, assigns public asset IDs, retains provider source identity, starts per-video speech, queues downloads, handles retention and serves artifacts. Extend this service; do not build a second TikTok server.

| User action            | HTTP today                  | MCP today                                                       | TikTok adaptation                                               |
| ---------------------- | --------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------- |
| Inspect a link         | `POST /api/extractions`     | `extract_media`                                                 | Same normalized extraction from TikTok adapter                  |
| Read stored extraction | `GET /api/extractions/:id`  | `get_extraction`                                                | Same sections, add bounded comments/track metadata access       |
| Read original image    | `GET /api/assets/:id`       | `read_asset`                                                    | TikTok checked image fetch; actual bytes, not just CDN metadata |
| Prepare video          | `POST /api/downloads`       | `download_asset`                                                | Stored selected asset, direct source then bounded fallback      |
| Poll/cancel video      | Download routes             | `get_download`, `cancel_download`                               | Existing jobs and limits                                        |
| Transcript             | Transcription routes        | `transcribe_media`, `get_transcription`, `cancel_transcription` | Exact video captions first, shared backend speech fallback      |
| Read provider fields   | Extraction provider section | `get_extraction(section: provider)`                             | Redacted bounded parity export                                  |
| Fetch/page comments    | **Absent**                  | **Absent**                                                      | Proposed shared service operation and paired HTTP/MCP endpoints |

For comments, propose `POST /api/extractions/:id/comments` / `fetch_comments`, then `GET /api/extractions/:id/comments` / `get_comments`. These names are proposals, not existing tools. Use a bounded acquisition job if it exceeds request latency; expose status/cancel consistently. Inputs are stored extraction IDs, limits and opaque service cursors, never arbitrary URLs or provider tokens. Do not silently make initial inspection wait for all comment pages.

`read_asset` currently returns inline image bytes for supported images up to 1 MiB; larger images and prepared videos use expiring HTTP resource links. Prepared downloads have their own file asset IDs. MCP acceptance must fetch that resource with the applicable authorization and inspect bytes. A protected link that the actual MCP client cannot open fails acceptance even if tool JSON looks correct.

### Comment acquisition is additional work

There is no old TikTok comment resolver to copy. First investigate an unauthenticated source that works for the supplied public posts. Do not promise a third-party service, authentication requirement, signing mechanism or additional dependency without documenting the evidence and implementation choice.

Normalize comment ID, parent/root IDs, author identity, text, timestamp, likes and reply count when exposed; retain other public fields in the bounded provider export. Track separately: provider-reported comment count, top-level comments fetched, replies fetched, ordering, cursor/has-more, capture time, configured limits, truncation and reason. Preserve partial pages when later acquisition fails. Zero comments, disabled comments, unavailable access and a truncated response are different results. Reply pagination and deduplication must not imply completeness from a top-level page.

Comment support is part of the requested final scope. If public acquisition cannot be established, report that feature as blocked/unavailable and leave its acceptance open; metadata-only success does not finish the requested integration. Do not invent comment bodies or infer them from counts.

### Frontend behavior

Adapt [App.tsx](../apps/web/src/App.tsx) with the current design system and [UI instructions](../apps/web/AGENTS.md). Its result view currently has a YouTube embed, YouTube labels/export filename, video-specific URL validation and selection of a single video for speech.

- Paste → inspect remains the main flow. Labels, validation and downloads identify the returned platform/content type.
- Video posts show an actual playable preview when available, source cover otherwise, per-asset download and transcript actions. Use a bounded served artifact for playback rather than sending TikTok URLs to the YouTube iframe. Existing artifact Range handling can support playback once prepared.
- Photo posts show ordered images, slide position, thumbnails clearly distinguished, original preview/download and text copy. Do not display a video transcript action for a thumbnail or image-only carousel.
- Profile/page results show only actual available metadata and explicit limitations; they do not expose misleading post actions.
- Keep description/caption separate from spoken transcript. Display caption language/provenance and genuine timing; show speech progress, unavailable/no-audio/no-speech/failure/cancel outcomes and retry.
- Add comments with reported count, fetched coverage, replies and load-more/status. Render provider text as text, not executable markup.
- Expose structured normalized JSON and bounded provider details without forcing the user to inspect raw JSON for common fields.

## Acquisition constraints that must survive the port

Reuse this project's URL/DNS/redirect checks, streamed byte limits, timeouts, cancellation, artifact containment, concurrency and cleanup. The old adapter's `safeUrl`, post-read string length cap and local timeout do not substitute for these controls. Propagate the service abort signal through every page, redirect, subtitle and media operation. Allowlist TikTok page, caption and CDN hosts within the package; never inherit YouTube permissions.

Refresh expired signed sources at most a bounded number of times using the stored post and exact provider asset identity. Preserve the selected slide/video; fail explicitly if a refreshed manifest no longer contains it. Do not use public array position as the only identity or silently download a sibling. Keep signed URLs transient and redacted in logs/provider exports. Fallback `yt-dlp` requests also need the repository's subprocess network boundary, not just initial Node URL validation.

## Implementation and acceptance sequence

1. Record issue #2 owner, current main base, isolated worktree, files, URL types and shared additions. Resolve contract choices above before implementation. Preserve other platform work.
2. Deliver a public-video vertical slice: adapter → shared service → HTTP/MCP → frontend → actual playable bytes. Preserve source captions with real timing and connect existing backend speech.
3. Deliver photo/carousel and URL variants: ordered real images, embed/shortlink equivalence, missing fields, typed links/sound, bounded provider export and profile/page outcomes.
4. Deliver comment acquisition and pagination through the same service, transports and UI. A reliable public source remains a research dependency, not an implemented capability.
5. Complete fixture checks, YouTube regressions, live provider matrix, visual evidence and requested protected review preview. Run `npm run check` for code changes, and retain the same PR/preview for revisions. No merge without maintainer approval.

Acceptance must include:

- Video with captions, video without captions, no-audio/no-speech cases, real cue timing and caption-first speech behavior bound to the chosen video.
- Multiple ordered photos with dimensions, original-versus-cover distinction and actual decoded image bytes.
- Creator, share, embed/player and fresh real vm/vt/t shortlinks; source fixtures alone do not establish live redirect support.
- Profile/page metadata parity, explicit unsupported collection/live capture, unavailable/private/deleted/login/region/bot outcomes without overclaiming subtype detection.
- Counts in both modern and embed shapes, missing values left null, sound/link relations, complete bounded field mapping and provider-data redaction/truncation.
- Comment text, nested replies, empty/disabled/restricted comments, partial pages, duplicates, cursor paging, limits and cancellation; count never presented as fetched coverage.
- Expired media refresh, malicious derived URLs/redirects, interrupted bytes, cancellation, retention and selected-asset identity after manifest changes.
- Equivalent frontend/HTTP/MCP extraction and error states; a real MCP client receives inline image bytes or can retrieve a protected artifact and play the resulting video.
- Existing YouTube video/Short/Community images, legacy MCP behavior and shared transcription regressions remain passing.

## Verification record and remaining uncertainty

The source TikTok fixture suite was rerun with `node --test mobile/lib/tiktok.test.mjs` and exited successfully on 13 November 2026. This verifies the source implementation's deterministic cases, not provider availability or new-tool support. The old [verification report](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/docs/tiktok-capture-verification.md) records historical useful metadata for six links, but no live byte-download or comment-body proof.

A fresh unauthenticated metadata check ran the unchanged source adapter against three URLs concurrently, with a six-second timeout per request, on 13 November 2026:

| Sample                                        | Observed result                                                                                                                                                |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Video below                                   | Video identity, title and one video source; modern `diggCount/shareCount/commentCount/playCount/collectCount` keys; subtitles unavailable; no adapter warnings |
| `https://www.tiktok.com/@butterflymoments.se` | Profile identity and title; no media; transcript not applicable                                                                                                |
| Carousel below                                | Adapter returned public-content unavailable, with private/removed/login/bot restriction not distinguished                                                      |

These checks did not download images/video, inspect caption cues, fetch comments, test new-tool transports or prove any implemented TikTok capability. The carousel failure must remain visible even though historical source fixtures and reports cover photo extraction.

Reference public samples from the source repository:

- Video: `https://www.tiktok.com/@butterflymoments.se/video/7672082875675675926`
- Carousel: `https://www.tiktok.com/@zaylasstore/photo/7653056330592177430`
- Video embed: `https://www.tiktok.com/embed/v2/7672082875675675926`
- Carousel embed: `https://www.tiktok.com/embed/v2/7653056330592177430`
- Share: `https://www.tiktok.com/share/video/7672082875675675926`

Fresh caption-bearing, comment-bearing, restricted and real shortlink samples still need to be selected and recorded during implementation. No TikTok adapter, comments provider, UI change, deployment or new MCP capability was implemented by this documentation audit. The local execution plan is annotated with this audit; GitHub issue #2 has not been synchronized by this task.
