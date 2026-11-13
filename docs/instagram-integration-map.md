# Instagram extraction: source audit and integration map

**Maintainer: start with [your decisions](instagram-decisions.md).** Implementing agents use the [execution plan](../plans/instagram.md) and [QA checklist](instagram-qa.md). This detailed audit is reference material.

**Confirmed scope:** comment/reply collection is excluded. Use anonymous public access only; when Instagram blocks access, return a clear error. No paid/authenticated provider fallback. This decision replaces the earlier comments/provider expansion proposal.

Prepared 13 November 2026. This is an implementation specification; Instagram remains disabled in Media Extractor.

Source: Save for Later main at `04dab650081baed8ae835e2da90c356e2efb1320`, confirmed against GitHub main during this audit. Target: Media Extractor main at `3fbc331a8438a06718b2d913b82f37e1b10c6e58`. The source checkout was clean. Existing LinkedIn and Threads documentation changes in the target checkout were preserved. This audit changes documentation only.

## Intended outcome

Add `packages/instagram` through the existing ExtractionService. A person or MCP client pastes an Instagram link, inspects the available public data, copies text, retrieves original images, downloads selected videos, and reads per-video transcripts. Both transports use the same extraction, asset IDs, jobs, limits and feature outcomes. Preserve YouTube and `extract_youtube`.

“Any Instagram link” means classify Instagram URL families and return useful public data or a precise unsupported/unavailable outcome. It cannot promise access to private, deleted, expired, login-gated or rate-limited content. Recognizing a profile, Story, audio page or live URL does not prove extraction of its underlying media. Profiles and feeds do not imply recursive account scraping.

The [Instagram execution plan](../plans/instagram.md) remains the assignment plan. This audit supplies the detailed parity inventory; comment counts remain metadata but comment collection is excluded. Before implementation, incorporate the proposed shared changes and confirmed access/comments exclusions into its assigned issue. Follow current [CONTRIBUTING](../CONTRIBUTING.md), [platform contract](platform-development.md), [speech contract](TRANSCRIPTION.md) and preview runbook; older source paths and preview/notification wording in the plan are historical.

## How Save for Later works

Primary source: [Instagram adapter](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/mobile/lib/capture/instagram/index.mjs).

1. `identifyInstagramUrl` accepts `instagram.com`, `www.instagram.com`, `m.instagram.com`, `instagr.am`, `www.instagr.am` and `ig.me`. It classifies paths, normalizes HTTPS and the main hostname, strips fragments and selected tracking parameters, preserves `img_index`, and removes account prefixes from post permalinks.
2. `fetchPage` fetches anonymously, without credentials, with manual same-platform redirects, a 15-second abort timer per invocation and a nominal 5 MiB response limit. The loop allows up to six requests (`redirects <= 5`). The body is checked after `response.text()`; use a streaming byte cap in the new package instead.
3. `parseInstagramPage` parses JSON script contents without executing JavaScript. A depth-bounded walk selects a matching shortcode/code and richer post object, or a matching profile. JSON-LD and Open Graph provide fallbacks. Generic login/Instagram shells are excluded from useful results.
4. Caption preference is `caption.text`, legacy caption edges, profile biography, JSON-LD article/caption/description, then page metadata. Media comes from sidecar edges, `carousel_media`, a single post, structured/Open Graph URLs, or escaped media properties when no structured post exists.
5. `enrichInstagramUrl` resolves share destinations and also tries `embed/captioned/` for post/Reel/video. It merges nonempty content fields, counts and linked relations. It selects the source with the most media rather than unioning all slides. It prefers a complete public transcript from either source. Therefore a successful extraction can still have missing slides or fields.
6. The result includes identity, resolved URL, normalized content/media/relations/transcript, warnings, extractor version/source/time and sanitized source records. No useful source raises `instagram_public_content_unavailable`.
7. The [capture pipeline](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/mobile/lib/capture/pipeline.mjs) converts this into saved-note data and queues eligible video speech work. Persistence, share receipts, sync, collections and saved-note actions are application concerns; they are not extractor capabilities to copy.

The adapter discovers remote URLs; it does not archive media. Separate [video extraction](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/api/src/media/video-extractor.ts) supports Instagram through yt-dlp, selecting non-YouTube playlist item `position + 1`. That is implementation evidence, not proof that a current mixed carousel resolves the correct video. The new adapter must verify provider identity and original slide position.

Public transcript support here is specifically JSON-LD `transcript` **text**, with no language or timings supplied. Separate [mobile speech state](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/mobile/lib/video-transcription-state.mjs), worker and native Apple Speech module handle eligible direct video URLs. Do not bring iOS, Expo or a phone dependency into Media Extractor.

Save for Later MCP is note-oriented (`create_note_from_link`, `get_note`, `get_note_image`, `get_raw_extractions`). Do not reproduce that API: use this project's extraction and artifact tools.

## URL coverage and honest outcomes

| URL family                                                                        | Source behavior                                       | Media Extractor requirement                                                                                                        |
| --------------------------------------------------------------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `/p/:code`, `/reel/:code`, `/reels/:code`, `/tv/:code`                            | Post/Reel/legacy video; plural Reels normalizes       | Complete public single-image, carousel and video slice; path alone does not determine media kind                                   |
| `/:account/p/:code`, `/:account/reel/:code` and equivalent recognized video paths | Account prefix removed                                | Same object identity; preserve submitted URL                                                                                       |
| `?img_index=N`                                                                    | Query retained; parser still extracts full media list | Preserve selected slide separately from full ordered media; validate index and never let it replace the list                       |
| `/share/...`, `/_u/:account`, `ig.me/...`                                         | Share classification and bounded resolution           | Resolve only approved hosts; distinguish content share, profile redirect and messaging-only destination                            |
| `instagr.am/...`, mobile/main hosts                                               | Main-host canonicalization                            | Same identity and safe redirect rules                                                                                              |
| `/:account`                                                                       | Public profile fields when exposed                    | Explicit profile result with biography, identity, follower count and external link; no invented post or account-wide media promise |
| `/stories/:account/:id`, `/stories/highlights/:id`                                | Classified; public-page attempt                       | Recognize and explain expired/login-only/unsupported media; full extraction requires fresh independent proof                       |
| `/:account/live/:id`                                                              | Classified; public-page attempt                       | No live stream recording promise; expose public page context if useful and media limitation explicitly                             |
| `/reels/audio/:id`                                                                | Classified; public-page attempt                       | Audio page context where public; standalone audio acquisition requires a separately bounded audio asset slice                      |
| `/explore/tags/...`, `/explore/locations/...`, `/channel/...`                     | Classified; generic public context fallback           | Explicit context result/limitation; no exhaustive feed or channel crawl                                                            |
| Other paths, home, account/login/challenge/direct routes                          | Broad `page` fallback, sometimes no useful content    | Explicit unsupported result for non-content paths; never label a login shell as an extracted post                                  |

Do not blindly copy the permissive identifier: it accepts extra path components and generic routes. Specify recognized path shapes, supported schemes, identifiers and query keys in fixtures. Reject credentials, custom ports, IP/local/private destinations and deceptive hosts before fetching. Revalidate every redirect and derived URL. For missing page IDs, use an explicit bounded page identity rather than fabricating a post shortcode.

## Complete data parity inventory

The current runtime schema is [contracts](../packages/contracts/src/index.ts). Rows marked “proposed” require coordinated contract/service/UI work; arbitrary provider records alone are not a substitute for usable normalized fields.

| Source datum                                         | Target mapping and behavior                                                                                                               |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Submitted URL, canonical URL                         | Existing `submittedUrl`, `canonicalUrl`; retain original submission                                                                       |
| Resolved URL, source object type, account, shortcode | Proposed bounded `identity`/resolution fields; preserve redirect origin and selected slide; keep `objectId` as provider identity          |
| Numeric post ID, media IDs                           | Sanitized provider evidence plus exact `asset.source.id`; distinguish shortcode from numeric ID                                           |
| Content title                                        | `title`, accurate `titleOrigin`; distinguish a page-provided title from a derived caption excerpt                                         |
| Full caption/post text or profile biography          | `description` with explicit source object kind; do not replace with an AI summary                                                         |
| Author name, handle, profile URL                     | Existing `author.name/url`; proposed nullable `author.handle` and platform-neutral provider ID; keep `channelId` null when unavailable    |
| Publication timestamp                                | `publishedAt`; keep unknown null; source may have epoch or structured date                                                                |
| Post duration                                        | Existing nullable `duration`; add per-video duration for multi-video content                                                              |
| Likes, comments, views/plays                         | Existing `counts`; preserve zero versus missing and source provenance; unavailable is null                                                |
| Profile followers                                    | Proposed nullable follower count; do not discard or mislabel as views                                                                     |
| Ordered image/video entries and provider position    | Existing `assets` plus proposed explicit content position/carousel identity; preserve original slide numbering even if a slide is missing |
| Original image/video URL                             | Server-held acquisition source; expose controlled asset access, never require clients to use signed CDN URLs                              |
| Video poster/thumbnail                               | Distinct thumbnail asset with proposed link to its owning video; never present it as the original video/image                             |
| Dimensions, accessibility text                       | Existing `width`, `height`, `alt`; preserve unknown values                                                                                |
| Per-media duration                                   | Proposed nullable asset duration; root duration cannot represent several carousel videos                                                  |
| Caption-linked URLs, profile external URL            | Widen `relations.kind` with `linked_page`; validate links and do not recursively fetch them                                               |
| Public transcript text and engine                    | Exact asset `captions` when ownership is established; language null, no invented segments; provenance `instagram_public_page`             |
| Missing transcript state/reason                      | Existing transcript states and per-asset speech jobs; image-only is not applicable                                                        |
| Warnings and independent source failures             | `diagnostics.warnings/partialFailures/fieldAvailability`; a failed embed must not erase successful page content                           |
| Extractor name/version, source labels, captured time | `diagnostics` and `extractedAt`, retaining relevant per-source capture/provenance in bounded evidence                                     |
| Open Graph/description/author metadata               | Sanitized `providerData` with bounded retrieval; metadata may contain fallback facts not normalized elsewhere                             |
| Sanitized post/profile/JSON-LD and structured type   | Bounded provider evidence, including unknown public fields; visible in inspector/export and MCP provider sections                         |
| Comment bodies/replies                               | Excluded by maintainer decision; retain exposed numeric count only                                                                        |

Use a proposed platform-neutral `objectType` for post/Reel/profile/Story/highlight/live/audio/tag/location/channel/page. Extend the existing kind enum only where required by rendering; keep video/short/post behavior compatible. Do not encode a profile as a YouTube video or manufacture chapters/author channel IDs. Empty chapters are valid; linked pages need their own relation kind.

Retain sanitized public facts using the source [redaction approach](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/mobile/lib/capture/raw-extraction.mjs), but enforce depth, item, string and total-byte bounds before storage/serialization. Remove cookies, session/credential/tracking fields and sensitive query values. Do not retain full HTML or executable scripts. Keep operational signed media URLs private and usable until expiry; redacted debug URLs cannot be used for acquisition. Explicitly report evidence truncation. Debug mode must not bypass bounds.

## Carousels, originals and actual media delivery

Preserve a carousel as one extraction with ordered content assets. Both images and videos can occur at any position. Keep provider media ID, parent identity and original index; thumbnails must not shift slide numbering. Save for Later deduplicates by URL and chooses the richest source, which is insufficient as a durable identity strategy.

Use provider identity first when reconciling page/embed media. Do not merge recommendations or unrelated posts into the requested carousel. If identity/ordering cannot be established, return known media with explicit incomplete coverage. Do not infer “all slides” merely because several assets were found. Refresh expiring sources by the same canonical object and selected provider media identity; fail clearly when the selected asset disappeared rather than returning a sibling.

Implement package-owned `image`, `video` and optional `audio`. Prefer a validated direct original URL; use yt-dlp only for supported source paths with exact item selection. Map the original slide index to the extractor's playlist semantics and verify the resulting item before download/transcription. A selected second video must never download or transcribe the first. Probe actual media for MIME/container, dimensions, duration and audio; use current quality rules without upscaling.

Keep global download/speech queues, cancellation, retention, concurrency, size/time bounds and artifact containment in the backend. Restrict Instagram media access to justified CDN hosts, including validated `cdninstagram.com`/`fbcdn.net` subdomains where needed, with DNS/private-address checks on every hop. Page-host and CDN rules differ. Apply subprocess egress controls as well as Node fetch validation; YouTube permissions are not Instagram permissions.

## Captions and transcripts

Keep the written post caption (`description`) separate from spoken video captions/transcripts. They are different content even when similar.

Prefer owned source captions, then use the existing backend speech flow. The current ExtractionService starts speech per video, while `PlatformAdapter.audio` supplies selected-asset audio acquisition. Implement that method for Instagram instead of duplicating speech orchestration. Use each video's stable source identity, language/source metadata and real timing. Preserve `no_audio`, `no_speech`, unavailable, failed, partial and cancelled outcomes.

The source JSON-LD transcript is extraction-level and selects the first matching structured type, without proving multi-video ownership. Attach it to one video only when the structured identity/content URL establishes that association. For an ambiguous carousel, retain it as unassigned public evidence and report that limitation; never copy the text to every video or suppress speech for all slides. Preserve the existing single-root-video legacy transcript fallback only where ownership is valid.

Text-only public transcripts remain copyable with empty segments. Timed exports require genuine segment timing. Existing HTTP transcription export supports text/SRT/VTT; MCP can read transcript text/segments through jobs. If MCP needs a downloadable transcript file, add a bounded export/resource action through the same service rather than pretending a current export tool exists. Respect current configured-provider and audio-upload disclosure behavior.

## Comments and access policy

The source captures comment counts, not a normalized comments/replies collection. The maintainer excluded comment collection. Preserve numeric counts where exposed; do not add comment records, pagination, jobs, tools or UI. Incidental sanitized provider fields remain evidence rather than a collection feature.

Public access only. Use bounded ordinary page/embed fallback; when Instagram blocks public access, return a clear error through the shared service and both transports. Do not add login/cookies, paid providers or authenticated access. Distinguish a confirmed denial from an uncertain unavailable result. Retain independently useful partial data when a media operation alone fails.

## MCP and HTTP integration

Reuse the existing adapter registry and ExtractionService; no second Instagram server or frontend scraping path.

| Existing MCP operation                                    | Instagram behavior / HTTP counterpart                                                                                                        |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `extract_media({url})`                                    | Identify Instagram, extract/store normalized data, register assets, queue eligible speech; `POST /api/extractions`                           |
| `get_extraction({id,section,start,limit})`                | Same stored results as `GET /api/extractions/:id`; retain existing sections and propose `assets`, `relations` plus bounded provider evidence |
| `read_asset({id,mode})`                                   | Actual image bytes when supported and within the 1 MiB inline threshold; otherwise expiring resource link; `GET /api/assets/:id`             |
| `download_asset({extractionId,assetId,quality})`          | Prepare the selected original image/video; `POST /api/downloads`                                                                             |
| `get_download`, `cancel_download`                         | Shared job state/cancellation; existing download read/cancel HTTP routes                                                                     |
| `transcribe_media({extractionId,assetId,fresh,language})` | Existing exact-video source captions or backend speech/retry; `POST /api/transcriptions`                                                     |
| `get_transcription`, `cancel_transcription`               | Per-video text, segments and states; existing transcription read/cancel HTTP routes                                                          |

Keep `extract_youtube` a compatibility alias with its established behavior; Instagram enters through `extract_media`. Update supported-platform descriptions and errors, dependency/health reporting, and browser validation when the adapter is ready, not before.

Both transports must serialize the same identity, asset ordering, transcript ownership and independent failures. Initial output and `section="all"` must remain bounded; new provider data must not be duplicated unboundedly in MCP text and structured content. Specify section response schemas and export/truncation semantics together with contract additions.

A completed backend job is not a client download. Verify an actual target MCP client retrieves image/video bytes, including authorization on protected resource links. Do not return server-only paths. Files and extraction IDs expire under existing retention; no durable hosting/history is implied.

## Frontend behavior

Preserve paste → inspect → copy/download, with Instagram included in validation and supported-platform copy only after implementation.

- Render caption/biography, author handle/profile, publication time and available counts. Show absent counts honestly. Use platform-aware labels, source links and JSON filenames; current text and filenames are YouTube-specific.
- Present the carousel in original order, respecting a valid submitted `img_index` as initial selection. Include per-slide dimensions/alt text, original image download, video poster/playback, selected video download and per-video transcript/progress controls.
- Use safe native media playback or server-delivered files. The current non-post branch uses a YouTube embed; Instagram must never enter that branch implicitly. Distinguish unavailable preview from unavailable download.
- Preserve text/JSON copy and export, including bounded provider evidence. Source captions and speech get accurate provenance and timing controls. Unsupported Story/live/audio/profile actions explain the specific limitation.

## Implementation sequence and acceptance

1. Update/claim the assigned Instagram issue and record current main, isolated branch/worktree, owner, owned files, URL families and exclusions. Coordinate shared changes; no worker, issue or preview was started by this audit.
2. Agree on bounded schema additions: object identity/kinds, author handle/followers, linked-page relations, per-asset position/duration/poster relation, access-error states and section pagination. Preserve YouTube fixtures and legacy aliases.
3. Port and improve public URL/parser behavior into `packages/instagram`, with sanitized fixtures and package-owned network validation. Include profile/page outcomes without enabling unsupported media actions. Register only a working adapter.
4. Implement original media and selected-asset audio acquisition, exact carousel identity, safe refresh, backend speech and actual file delivery. Enforce the confirmed public-access error policy.
5. Wire HTTP/MCP parity and frontend inspection/actions. Run `npm run check`, capture UI visual evidence and complete current protected-preview delivery for product review. Wait for maintainer approval before merge.

Acceptance must cover:

- All URL families above, canonicalization/redirects/index preservation and rejection of unsafe inputs/derived URLs; login/challenge shells never pass as posts.
- Single image, Reel, video under `/p/`, legacy `/tv/`, image carousel and mixed carousel with multiple videos; selected media ID/index, true originals, playable video and expired-source behavior.
- Caption, author, profile biography/followers/external link, zero/missing counts, alt text/dimensions, metadata/evidence redaction, ordering and truncation.
- Public text-only transcript, timed captions when actually exposed, missing captions, backend speech, no audio/no speech, provider failure and interrupted/cancelled jobs; no transcript bleed across slides.
- HTTP/MCP equivalence and actual client image/video retrieval; browser copy/download/transcript controls with visual evidence. Preserve YouTube video/Short/Community and legacy MCP coverage.
- Private/deleted/login-only/rate-limited/Story-expired content and unsupported live/audio/feed acquisition produce accurate outcomes while retaining useful partial metadata.

## Evidence and remaining limits

Fresh deterministic source check on 13 November 2026: `node --test mobile/lib/instagram.test.mjs` passed **10/10**, exit 0. It covers URL classification, mixed-carousel order, caption preference, richer post selection, public transcript parsing, share/embed fallback, redirect/size/login rejection, capture persistence/retry and unsafe media targets. This is source fixture evidence, not Media Extractor implementation or current Instagram access proof.

The source [verification record](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/docs/capture-instagram-verification.md) reports seven public examples passing on 11 September 2026, including ten carousel images and video/image/profile examples. It explicitly excludes enumerated comments/replies and live proof for Story/highlight/live/audio. Those results are historical.

Candidates from the source runbook for fresh implementation-time testing, with tracking removed:

- [Reel](https://www.instagram.com/reel/DdCYVC5Bjca/)
- [Image carousel](https://www.instagram.com/p/Dc8Fq8OElf3/)
- [Single image](https://www.instagram.com/p/DcnChHjqVxl/)
- [Video under post route](https://www.instagram.com/p/DaMjBWeqGuV/)
- [Public profile](https://www.instagram.com/zuck/), [profile redirect](https://www.instagram.com/_u/zuck/) and [legacy video route](https://www.instagram.com/tv/DaMjBWeqGuV/)

Recheck availability and media type; add real mixed multi-video, content-share and transcript samples. This audit did not call Instagram, download media, invoke ASR, test a browser/MCP client, change provider settings, or deploy a preview. No live support claim follows from this document.
