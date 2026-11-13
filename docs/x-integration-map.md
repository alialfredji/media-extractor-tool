# X / Twitter extraction: source audit and integration map

For a short review, start with [Ali's attention guide](../plans/x-decisions.md). The [agent execution plan](../plans/x.md) owns implementation and QA; this audit is supporting reference material.

Audited 13 November 2026. This is a source-backed design and acceptance map, not an implemented platform. Only YouTube is enabled in Media Extractor Tool.

Save for Later source revision: [`04dab650081baed8ae835e2da90c356e2efb1320`](https://github.com/alialfredji/save-for-later/tree/04dab650081baed8ae835e2da90c356e2efb1320). Target inspected at `3fbc331a8438a06718b2d913b82f37e1b10c6e58` (verify the exact base again before implementation). Existing unrelated LinkedIn/Threads planning edits were left intact. Execution belongs to [plans/x.md](../plans/x.md) and the [platform contract](platform-development.md).

## 1. What Save for Later actually does

The principal implementation is [`mobile/lib/capture/twitter/index.mjs`](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/mobile/lib/capture/twitter/index.mjs). Its flow is:

1. `identifyTwitterUrl` recognizes and canonicalizes the URL without fetching.
2. A t.co input uses a manual, allowlisted redirect resolver, at most six requests and a maximum 12-second overall timeout. A recognized post/profile destination can go directly to enrichment without fetching its HTML page.
3. For posts, request X syndication at `cdn.syndication.twimg.com/tweet-result` and, unless disabled, `api.fxtwitter.com/status/<id>`. Both are requested sequentially even if syndication succeeds. This is enrichment, not simply fallback-on-error. Prefer `fallback.tweet`; otherwise use syndication with text. Check the returned post ID against the requested ID.
4. Normalize post text, metadata, ordered media, links, quote children and attached article children. Expand nested quotes only to a depth below two. Record a reply-to reference without fetching its parent or replies.
5. For profiles, request `api.fxtwitter.com/<handle>`; there is no syndication profile fallback. Return public name, bio, handle and available follower/following/post counts, with sanitized user data.
6. Link cards become relations and partial child records. An optional injected safe linked-page extractor can enrich external pages. It is not automatically available.
7. The generic [capture pipeline](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/mobile/lib/capture/pipeline.mjs) preserves submitted URL, related items, extraction state and raw-source evidence, then [canonicalizes saved data](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/mobile/lib/saved-item.mjs). The API social worker can invoke the same pipeline server-side.

Important distinction: broad URL recognition does not imply extraction support. Standalone Articles, Spaces and other pages are recognized but their enrichment throws an unsupported-public-extraction error; the old app can still save the receipt first. Our app has no equivalent persistent inbox, so it needs an explicit unsupported outcome rather than claiming content was extracted.

The source adapter does not extract subtitle tracks or reply bodies. It returns an unavailable transcript for root videos. Separate [native speech processing](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/mobile/lib/video-transcription-worker.js) can process eligible captured videos on the phone. The [server video path](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/api/src/media/video-service.ts) queues direct media or a page URL; its [extractor](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/api/src/media/video-extractor.ts) supports Twitter through yt-dlp and playlist position. Neither a platform allowlist entry nor a returned URL proves playable downloads or exact multi-video selection.

## 2. URL-family coverage

Recommended target platform ID: `x`, matching `packages/x/` and the existing plan; document the legacy source label `twitter`. The same recognition and outcomes must apply through browser, HTTP and MCP.

| Input family                                                                          | Save for Later behavior                               | Target requirement                                                                                                            |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `x.com/<handle>/status/<id>`; Twitter desktop/mobile aliases                          | Extract post                                          | Canonicalize to HTTPS X; preserve submitted URL separately                                                                    |
| `/statuses/<id>`; `/i/web/status/<id>`                                                | Extract post                                          | Normalize aliases; string IDs, never JS numeric snowflakes                                                                    |
| Post `/photo/<n>` or `/video/<n>` suffix                                              | Normalize to whole post                               | Preserve optional selected-media hint separately; return the entire ordered manifest                                          |
| `fxtwitter.com`, `fixupx.com` post links                                              | Canonicalize to X                                     | Accept as input aliases; do not fetch arbitrary mirror pages                                                                  |
| `t.co/<code>`                                                                         | Resolve trusted X/Twitter destinations                | Bounded manual redirects; reject external destinations with an explicit reason                                                |
| `/<handle>` profile                                                                   | Public profile enrichment                             | Name/bio/handle and available counts; no implication of timeline enumeration                                                  |
| `/i/article/<id>`                                                                     | Recognized; direct extraction unsupported             | Explicit unsupported state until an independently proven direct resolver exists                                               |
| Native Article attached to a post or quote                                            | Full body/preview plus images and links when supplied | Preserve as an owned child, including preview-only status                                                                     |
| `/i/spaces/<id>` and other Spaces forms                                               | Recognized; unsupported extraction                    | Identify Space; explicit unsupported state, no recording/transcript claim                                                     |
| Search, lists, communities, timelines, bookmarks, settings, intents, other pages      | Generic page recognition; unsupported extraction      | Classify known families and return unsupported; no fabricated post data or hidden crawling                                    |
| Protected, deleted, suspended, restricted or unavailable objects                      | Public extraction can fail                            | Preserve known identity and independent failure reason; distinguish confirmed provider evidence from uncertain access failure |
| Malformed/lookalike host, credentials, port, non-HTTP(S), private-network destination | Rejected by relevant checks                           | Reject before fetch; check redirects and derived media URLs too                                                               |

Use exact hostname sets, strict path grammars and reserved-handle names. The source status regex accepts arbitrary trailing paths and its article regex is not end-anchored; do not copy those permissive expressions unchanged. Case and supported suffix behavior need fixtures. Remove tracking/hash safely without losing meaningful selection metadata. HTTP inputs may canonicalize to HTTPS, but all provider/CDN acquisition uses HTTPS.

“Any X link” means every input gets a deterministic supported, partial, unavailable, unsupported or invalid outcome. Extracting private content, a complete timeline, every reply, or a Space recording is not established by this source. Expanding those requires a separate proven acquisition capability.

## 3. Complete source-field inventory and proposed destinations

The destinations below are proposed additions unless described as existing. Do not hide product fields solely in debug JSON. Null/unavailable stays distinct from zero/empty; all provider fields are optional and untrusted.

| Source data                                                     | Source behavior                                                                                      | Target destination / behavior                                                                                                                 |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Platform, object type/ID, canonical/resolved URL                | Post/profile/article identities                                                                      | Existing identity fields plus new profile/article kinds; keep IDs as strings                                                                  |
| Original receipt and capture time                               | Generic pipeline retains receipt; extractor timestamps post capture                                  | Existing `submittedUrl`, `canonicalUrl`, `extractedAt`; provenance for each child/source                                                      |
| Post text/full text; derived title                              | Body plus first 180 characters as title                                                              | Existing `description` for full body and `titleOrigin: derived`; do not mistake a preview for a full long post                                |
| Author display name, handle, account ID, URL                    | Post normalizer exposes these; additional user attributes can remain in raw data                     | Extend author with platform-neutral `id` and `handle`; leave YouTube `channelId` null for X                                                   |
| Published time, language                                        | Provider fields                                                                                      | Existing `publishedAt` plus content language; valid date normalization and unknown state                                                      |
| Likes, reposts, replies, views, bookmarks, quotes               | Available values only                                                                                | Extend counts for reposts/bookmarks/quotes; replies map to existing comments count, explicitly distinct from fetched reply bodies             |
| Profile name/bio/handle; follower/following/post counts         | Structured profile content plus sanitized raw user                                                   | New profile data group; preserve available account attributes from raw separately without inventing a timeline                                |
| Poll and community note                                         | Sanitized payloads, no rigid source sub-schema                                                       | Bounded structured groups, raw detail retained safely; render as source-provided data without implying independent verification               |
| Photo URL, dimensions, alt text, order                          | `media.all`, else `mediaDetails`, else photo/video arrays                                            | Existing image asset fields plus explicit position/group; preserve mixed-media ordering from the best source                                  |
| Video or animated GIF identity                                  | `video` / `gif`, not interchangeable with stills                                                     | Video asset with an animation subtype; preserve animation identity without requiring a separate download engine                               |
| Video URL, MP4 variants/bitrates                                | Allowlisted MP4s sorted ascending; lowest bitrate selected                                           | Retain full bounded variant manifest and selection provenance; choose requested supported quality, report actual dimensions/quality           |
| Video thumbnail, duration, availability                         | Separate preview, seconds and available/unavailable                                                  | Per-asset thumbnail association, duration and availability; missing playable URL does not erase metadata                                      |
| Quote post; nested quote/article; unavailable quote             | Child objects and relations, source depth bound                                                      | Bounded `relatedItems` with IDs, ownership, text, author, media and independent state; typed quote relation                                   |
| Reply-to parent ID                                              | Reference only                                                                                       | Typed `reply_to` edge; parent text remains unavailable until fetched                                                                          |
| External URLs, expansions, card title/description/image         | Up to ten deduplicated relations; partial child context                                              | Typed links/cards with original and canonical URL; card images need validation before retrieval; external-page full text stays separate scope |
| Article ID/title/body/preview, author, created/modified time    | Blocks joined to paragraphs; atomic markdown supported                                               | Owned article child with body/preview coverage, timestamps and title                                                                          |
| Article cover and media entities, dimensions, linked URLs       | Up to 50 images, deduplicated; up to 50 links                                                        | Article media group and links with explicit limits/truncation; preserve supplied structured blocks in bounded detail data                     |
| Source names, source errors, warnings, version, extraction time | `extractor`, `warnings`, raw source responses                                                        | Existing diagnostics plus field/feature provenance and independent outcomes                                                                   |
| Selected raw post/profile/article objects                       | Adapter sanitizer filters secret-like keys/URLs; source also exposes raw source responses separately | Optional redacted `providerData` through debug/provider section; apply sanitization again at the service boundary                             |
| Captions / transcript                                           | X adapter has no source subtitle implementation                                                      | New X caption parser only for real exposed tracks; connect exact selected video to existing shared speech                                     |
| Comments / replies                                              | Count and reply-to edge only                                                                         | New acquisition path plus paginated comment group; never convert a count into body coverage                                                   |

Losslessness needs care: the old canonical media mapper drops variants, source labels and availability; polls, community notes and relationship detail are not all first-class saved fields. Its generic bounds are 50 media, 500 comments, 1 MiB transcript, and up to three extracted articles. The X adapter also bounds quotes, links and article media. Preserve every useful source data point in either a documented structured field or bounded redacted provider detail, and report truncation. These limits are evidence of bounded capture, not evidence that all content was captured.

## 4. Target architecture and contract changes

Keep the current request path: browser/HTTP/MCP → `ExtractionService` → `packages/x` → public providers; subsequent operations route using the stored platform. No runtime imports from Save for Later, persistent library/database, mobile dependency or second MCP server.

Current [contracts](../packages/contracts/src/index.ts) support only video/short/post objects, thumbnail/image/video assets, YouTube-style author fields, views/likes/comments, video-only relations and a single legacy transcript. They already support `asset.source.id`, root/related ownership, per-asset captions and per-media transcription records. `providerData` is optional debug data, not a substitute for a usable normalized contract.

Coordinate these bounded shared changes before implementation:

1. Extend object kinds for profiles and article children; add author ID/handle, language, extra engagement/profile fields and optional poll/community-note groups. Keep existing fields compatible, including old fixtures and legacy tools. Assess schema-version compatibility with clients before broadening enums; add explicit versioning if compatibility cannot be maintained.
2. Add media position/group, exact source identity, owning object ID, animation subtype, per-asset duration/thumbnail association and bounded variants. The existing binary root/related source owner remains useful but is insufficient to identify multiple quoted objects alone.
3. Extend relations to quote/reply/article/linked URL with object IDs; retain bounded related-item content and independent media ownership. Missing quote IDs must not silently reuse root IDs. A sibling index is not a durable source identity.
4. Add feature coverage for text, images, video, captions, speech, comments and related content. Return status, reason, source, captured/reported count, cursor and truncation where relevant. Exact field names need a coordinated schema patch; this document is not a second runtime schema.
5. Add paginated retrieval for comments, related content and large detail/variant manifests; extend `get_extraction` sections consistently across HTTP/MCP. Keep initial extraction and `all` responses bounded. Existing `start`/`limit` primarily paginates transcript segments and does not solve replies.

`identify` stays synchronous and performs no network I/O, including for t.co. It returns a recognized supported receipt; `extract` resolves it safely and records the final identity. Recognized but unsupported families need a typed outcome, rather than a generic “unsupported platform” error that loses their identity. Register only the completed adapter. Keep dependencies and `check` capability reporting specific to supported operations.

## 5. Actual media, captions and speech

Implement X `image`, `video`, optional `audio` and `check` behind the current adapter interface. Reuse central jobs, artifacts, limits, cancellation, polling and cleanup. Provider network/acquisition remains in `packages/x`.

- Fetch original photo bytes from validated X image hosts; thumbnail bytes are a separate asset. Preserve alt text, dimensions and order for carousels, including mixed image/video sets.
- Acquire the exact selected video/GIF variant from `video.twimg.com`, probe it and return contained playable bytes. Preserve GIF animation semantics even when the file is MP4. Silent GIFs must not create a successful speech claim.
- Use a guarded yt-dlp fallback only when its selected object/media can be verified. Do not copy the old positional selector as proof of identity: root/quoted videos and mixed photos can shift indices. Refresh an expired URL once with identity reconciliation; never substitute a sibling.
- Implement X-specific bounded audio acquisition for shared speech. The current YouTube acquisition proxy/host policy cannot be reused for X URLs unchanged. Respect the subprocess egress boundary as well as Node HTTP checks.
- Prefer genuine source caption tracks if supplied. Keep caption text, language, autogenerated/source provenance and real cue timing on the exact video. The source currently supplies no subtitle parser; do not promise universal captions or treat post text/alt text as captions.
- Reuse the implemented [shared speech contract](TRANSCRIPTION.md): missing/failed captions automatically queue eligible root-video speech; fresh transcription is explicit; audio is probed, speech detected locally, detected windows sent to configured Groq, results retain true offsets. No new speech engine is needed. Related media does not inherit root captions or automatically follow root speech; expose a selected related-media action only within the existing service policy.
- Keep no audio, no speech, unavailable source, provider failure, partial text and cancellation distinct. Text export works without segment times; SRT/VTT requires real timing. Metadata and images remain useful after video/speech failure.

Cloud audio handling remains disclosed through both UI and MCP. This audit made no transcription requests. Availability of the shared implementation does not establish a live X audio acquisition path or deployment credentials.

## 6. Comments and conversation: additional acquisition work

Comments are requested product scope and a gap in the source. Neither the inspected X adapter nor its tested syndication/FxTwitter flow supplies a reply-body collection. A reply count, quoted post or parent reference is not that collection.

Before claiming comment support, prove a public reply provider or an explicitly configured official X API path. Provider access, authentication, cost, terms and pagination must be checked at implementation time; this audit does not establish an endpoint, entitlement or a complete anonymous conversation crawler. Do not silently introduce logged-in browser cookies. Keep optional credentials server-side. If no usable path exists, ship an honest unavailable status and keep comment extraction acceptance open.

Proposed reply operation: request by extraction ID, bounded page size and service-issued opaque cursor; normalize reply ID, parent/root IDs, text, author, timestamp, counts, owned media and source evidence. Deduplicate by reply ID, bound depth/pages/bytes/time, allow cancellation, and label ordering and coverage (provider-ranked sample versus fetched pages). Reply media uses the same asset service and does not automatically trigger bulk speech. Explicitly requested thread/parent expansion should have its own coverage, rather than silently fetching an entire account.

Return `reportedCount`, `capturedCount`, `truncated`, `nextCursor`, status and reason. A complete fetched page does not prove a complete conversation; deleted/hidden/restricted replies and provider ranking can limit coverage. Browser and MCP expose the same page and state. Add a service-backed HTTP/MCP comment action if acquisition is asynchronous; avoid a Twitter-specific MCP service.

## 7. Browser, HTTP and MCP behavior

Preserve paste → inspect → copy/download. After pasting an X post, show its full text, author/time/counts, ordered gallery, independent quotes/articles, and per-media preview/download/transcript states. Use platform-aware media rendering: the current YouTube iframe must never receive an X URL. Native video playback uses verified artifact URLs and shows pending/download failure without hiding other fields.

Provide copy actions for post/article text, selected transcript, replies and structured detail. Polls, community notes, profile facts, links and field-availability information need readable inspection, with bounded raw detail available separately. Comments need load-more and coverage indicators. Each video needs its own speech progress, retry/cancel and text/SRT/VTT exports. A single extraction-level transcript must not conflate multiple videos or quotes.

Reuse these existing MCP tools:

| Tool                                                            | X behavior                                                                                                        |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `extract_media`                                                 | Recognize X; return bounded normalized extraction and independent feature states; disclose automatic cloud speech |
| `get_extraction`                                                | Same data as HTTP; extend sections/pagination for replies, related items and rich fields                          |
| `download_asset`, `get_download`, `cancel_download`             | Selected stored X asset, actual quality/progress/contained artifact; preserve ownership                           |
| `read_asset`                                                    | Bounded image bytes or retrievable artifact resource link as appropriate; never a raw server path                 |
| `transcribe_media`, `get_transcription`, `cancel_transcription` | Exact selected media; source captions versus shared speech, real timings and independent errors                   |
| `get_speech_settings`, `set_speech_concurrency`                 | Existing shared limits; no X-specific engine                                                                      |
| `extract_youtube`                                               | Preserve the legacy YouTube-only contract and regressions                                                         |

Actual artifact retrieval must work from the target MCP client through the same protected route, not merely exist on the server. Update tool descriptions and capability diagnostics only when the feature works. Comments may require a new generic tool backed by the same service operation; no exact new tool name is committed by this plan.

## 8. Safety and source improvements required during the port

Retain exact source/CDN allowlists, no-cookie public requests, URL/DNS/redirect validation, bounded streamed responses, total deadlines and propagated cancellation. The old `requestJson` checks the size after reading `response.text()` and only has local timeout controllers; improve these boundaries rather than copying them. Redact raw responses and errors before debug output as well as normalized content. Article/card links are data and must not trigger arbitrary fetches.

Keep third-party usage configurable and disclose FxTwitter provenance. `allowThirdParty: false` must prevent FxTwitter requests; profiles then have an explicit dependency limitation. Provider selection must not replace richer evidence with poorer data silently. Test per-field fallback and provider disagreement. Do not generalize all outages, 404s or tombstones into a confidently diagnosed deleted/protected object.

## 9. Evidence collected in this audit

Source tests and [historical verification](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/docs/twitter-capture-verification.md) were inspected, not rerun as the target integration. The inspected test file contains 16 X tests covering aliases, ordered media, lowest-bitrate selection, quoted articles, profile, source fallback, redaction, shortlink restrictions, repeat capture and failure retention. Historical test counts and provider outcomes are not current target proof.

Fresh anonymous source-adapter metadata probes at **2026-11-13 12:29 UTC**, with four concurrent inputs and four-second per-request timeouts:

| Public example                                                               | Observed result                                                          |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| [Video with quote](https://x.com/DarkFactorr/status/2097758520313544818)     | 535-character root text, one video, quoted child; transcript unavailable |
| [NASA gallery](https://x.com/NASA/status/2098078917751951729)                | 267-character text, two ordered images; linked page partial              |
| [Post with native Article](https://x.com/0xCodez/status/2092647745802617186) | 43-character post and complete article child with 13,087 body characters |
| [Public profile](https://x.com/BarackObama)                                  | Profile name/bio, no root media; FxTwitter source                        |

All four returned metadata. Posts reported both syndication and FxTwitter sources. These are source-adapter results, not Media Extractor results. No image/video bytes, playback, caption tracks, comment bodies, speech, HTTP/MCP parity, browser interaction or protected preview was verified. Temporary summary: `/tmp/media-extractor-x-live-audit.json` (non-durable).

## 10. Implementation sequence and completion gate

1. Assign the existing X issue, record owner/base, and create isolated `platform/x` worktree. Confirm comments are an additional acceptance item; preserve concurrent platform work.
2. Land coordinated compatible contracts and fixtures for the inventory above. Enumerate every field as normalized, bounded provider detail, unavailable, or intentionally truncated. Keep old YouTube fixtures/clients working.
3. Implement strict URL-family handling, public provider parsers, profiles, ordered media, quotes/articles, links and diagnostics in `packages/x`. Unsupported families return explicit outcomes.
4. Prove selected-media image/video/audio acquisition, expiry reconciliation and shared caption/speech ownership. Register the completed adapter and connect browser/HTTP/MCP together.
5. Prove a reply source and add bounded comment acquisition/pagination; until then report unavailable and leave comment acceptance incomplete. Direct Article/Space extraction remains separately unsupported until proven.
6. Verify the entire slice using deterministic fixtures and fresh provider examples separately. Include text/long post, mixed carousel, video, animated GIF, profile, quote/article, missing quote, parent edge, t.co, unsupported families, provider disagreement/outage, restricted content, expiry, cancellation and malformed/unsafe URLs.
7. Verify actual image bytes/playable media from browser and target MCP client, matching HTTP/MCP fields, independent failures, exact per-video transcripts, no-audio/no-speech outcomes and real export timing. Add reply pagination/ranking/truncation evidence before calling comments supported.
8. Run `npm run check`, retain YouTube video/Short/Community and legacy MCP regressions, supply visual evidence for UI changes and a revision-matched protected preview for product review. Follow the current preview runbook; older plan automation wording is not proof of active hosting or notifications. Keep the same PR for revisions and await maintainer approval before merge.

This audit changes documentation only. No runtime adapter, provider credential, account permission, PR, deployment or notification was created.
