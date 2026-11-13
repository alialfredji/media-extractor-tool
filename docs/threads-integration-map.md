# Threads extraction: source audit and integration map

Prepared 13 November 2026. This is a research and implementation specification, not implemented Threads support.

Source: Save for Later main at `04dab650081baed8ae835e2da90c356e2efb1320` (local checkout matches GitHub main). Target: Media Extractor main at `3fbc331a8438a06718b2d913b82f37e1b10c6e58`. Both checkouts were clean before this document. No runtime code, provider configuration, deployment, or GitHub issue was changed.

## Outcome and scope

Implement a `packages/threads` adapter through the existing ExtractionService so the browser and MCP receive the same normalized extraction and usable media. Preserve all public data Save for Later captures, including nested media and sanitized provider evidence. Add actual server-managed media delivery and backend speech through the existing services.

“Any Threads link” means recognizing supported Threads URL families, resolving safe share links, and returning either available public content or an explicit unavailable/unsupported result. It cannot promise anonymous access to private, deleted, login-only, rate-limited, or otherwise unexposed content. A recognized profile/feed/topic URL does not establish support for downloading every post on that page. Public comment counts do not establish complete comment collection.

The [Threads execution plan](../plans/threads.md) is the platform assignment plan, paired with [the maintainer decision guide](threads-decisions.md). This document supplies the source audit and concrete contract/UI mapping. Accepted choices and the updated execution plan need to be incorporated into issue #4 before implementation. Use current [CONTRIBUTING](../CONTRIBUTING.md) and the [platform contract](platform-development.md) for delivery.

## How Save for Later works

The primary implementation is [the Threads adapter](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/mobile/lib/capture/threads/index.mjs). Its flow is:

1. `identifyThreadsUrl` recognizes six hosts: `threads.com`, `www.threads.com`, `m.threads.com`, and their `.net` equivalents. It classifies post/share/profile/topic/feed/page, switches to HTTPS and `www.threads.com`, removes fragments and common tracking parameters, and normalizes post/embed paths.
2. `fetchPage` fetches anonymously with manual redirects restricted to recognized Threads hosts. Each fetch invocation has a 15-second abort timer, a redirect loop bounded by `redirects <= 5`, and a nominal 5 MiB response limit. The body is currently checked after `response.text()`; port this as a streaming byte limit rather than copying that allocation behavior.
3. `parseThreadsPage` parses script JSON without executing scripts. A depth-bounded walk locates the requested post by shortcode, profile data by username, JSON-LD, Open Graph metadata, and conversation connections. It prefers structured root content, with JSON-LD/Open Graph fallbacks. Generic login shells are excluded from useful results.
4. `enrichThreadsUrl` resolves share destinations, retries once when a post reports replies but the first response exposes none, and tries `/embed` when no useful root post was captured. It selects a useful source, retaining sanitized evidence for page/embed attempts. It does not fully merge every field across those attempts.
5. It returns identity, resolved URL, content, media, relations, transcript, conversation, warnings, extractor version/source/time, and sanitized provider records. No useful source raises `threads_public_content_unavailable`.
6. The [capture pipeline](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/mobile/lib/capture/pipeline.mjs) saves these into its existing capture model, including conversation, related context, raw extraction and enrichment state. Saved-note persistence and mobile sync are separate application concerns.

Media URLs are discovered rather than archived by this adapter. Save for Later has separate [backend downloads](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/api/src/media/download.ts) and a [platform video extractor](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/api/src/media/video-extractor.ts). The latter includes Threads and selects a playlist position for non-YouTube extraction. That is implementation evidence, not proof that yt-dlp resolves every current Threads video or the correct nested asset.

Public transcripts come from `transcription_data` text/transcript/segments, `seo_transcript_for_related_post`, or JSON-LD transcript fallback. Missing public text is explicitly unavailable for video/audio. Separate [mobile speech code](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/mobile/lib/video-transcription.js) and its worker download eligible media and invoke native speech. Media Extractor must use its backend speech implementation; it must not depend on an iPhone, Expo, or an open browser.

## URL coverage

| Input family                                                       | Save for Later behavior                                                 | Required Media Extractor behavior                                                                    |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `/@handle/post/shortcode`, `/post/shortcode`                       | Post identity and structured public extraction                          | Full supported post path: text, media, relations, conversation, public transcript                    |
| Post `/embed` variants                                             | Normalize to post; separate embed acquisition fallback                  | Same post identity; preserve embed fetch path internally                                             |
| `/share/token/`                                                    | Follow checked public redirects; adopt resolved post/profile identity   | Keep submitted URL, resolved URL and final canonical identity separately; fail clearly if unresolved |
| `/@handle`                                                         | Profile JSON/biography, metadata, followers and bio links where exposed | Profile kind and profile fields; do not present a profile card as a post                             |
| `/t/...`                                                           | Topic classification with metadata fallback                             | Bounded topic/page metadata, with explicit coverage                                                  |
| `/f/...`                                                           | Feed classification with metadata fallback                              | Bounded feed/page metadata, with explicit coverage                                                   |
| Other Threads pages                                                | Generic page classification; useful metadata or failure                 | Explicit page metadata or unsupported/unavailable outcome; no claim of arbitrary feed crawling       |
| `.net`, `m.`, `www.`, tracking/hash variants                       | Canonicalize to HTTPS `www.threads.com`                                 | Fixture coverage for each accepted family                                                            |
| Private/deleted/login-only pages                                   | No anonymous access guarantee                                           | Useful partial metadata when available; otherwise a typed reason                                     |
| Non-Threads, credentials, IP/private destinations, malformed paths | Some URL filtering already exists                                       | Strict host/object validation before fetching; validate redirects and derived media independently    |

The source classifier is permissive: finding a `post` path segment can classify otherwise unusual paths as posts. Do not copy that as the target validation contract. Define accepted path grammars and fallback page handling explicitly. Do not silently reinterpret a malformed post URL as a successfully extracted generic post.

## Complete data inventory and target mapping

These are the adapter's normalized fields plus its sanitized raw evidence. “Proposed” fields below do not exist in the target schema today.

| Source data                                                                                                    | Target mapping and behavior                                                                                                                                                                                                    |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Platform, object type, object ID, account, canonical and resolved URL                                          | Existing `platform`, `objectId`, `canonicalUrl`, `submittedUrl`; proposed `objectType`, `resolvedUrl`, and nullable identity where a page has no object ID. Never invent a post ID for a page.                                 |
| Title and body from caption plus text fragments                                                                | Existing `title`, `description`; mark caption-derived titles `derived`, preserve full body/fragments and do not confuse the post caption with spoken captions.                                                                 |
| Display name, handle, author URL                                                                               | Existing `author.name/url`; add `author.handle` and provider author ID where available. Leave `channelId` null for Threads.                                                                                                    |
| Published timestamp, language, duration                                                                        | Existing `publishedAt`, `duration`; add content language. Keep missing values null; asset durations belong on assets too.                                                                                                      |
| Likes, direct replies, reposts, quotes, impressions/views                                                      | Existing `counts.likes/comments/views`; add reposts and quotes, identify comments as provider-reported direct replies. Preserve zero and absence separately.                                                                   |
| Profile ID, username, full name, biography, followers, bio links                                               | Proposed profile payload/object kind; author and description fields remain useful summaries. Followers are distinct from post counts.                                                                                          |
| Ordered image/video carousel entries                                                                           | Existing `assets`, plus explicit source position and group/post identity. A carousel is an ordered group, not one opaque media file. Preserve mixed order.                                                                     |
| Media provider ID, original URL, thumbnail, width, height, alt text, duration                                  | Existing asset/source fields plus proposed duration/position/thumbnail linkage. First exposed candidate is what the source selects; do not claim highest-quality/original resolution unless verified.                          |
| `post.audio.audio_src/url`                                                                                     | Proposed `audio` asset kind and acquisition/playback/download/speech support. This is a real parity requirement, currently deferred in the target.                                                                             |
| Public transcript text, language, engine, segments/state/reason                                                | Asset-owned `captions` and `mediaTranscripts` when ownership is proven; preserve unassigned post-level transcript separately when ambiguous. Store provenance, language and actual timing.                                     |
| External text URLs and link-preview title/description                                                          | Expand `relations` beyond literal `video`; preserve `linked_page` URL/title/description. Do not recursively fetch external links.                                                                                              |
| Quoted/reposted object identity, URL, text, author, counts, media, transcript                                  | Typed `quoted_post` / `reposted_post` relations with their own content and asset references. These are not root assets or direct comments.                                                                                     |
| Public thread items: ID, object ID, parent ID, canonical URL, type, reply-to author, thread index and position | Proposed typed `conversation` payload, preserving provider evidence for relationships. Do not infer missing parentage or relabel author continuations as ordinary comments.                                                    |
| Thread-item content/media/transcript/relations                                                                 | Same reusable content shapes and registered asset references as root/quoted content; nested media must also be inspectable and downloadable.                                                                                   |
| Conversation scope/state/reason/truncation/captured count/reported reply count                                 | Proposed `conversation` coverage fields, always shown with the comment list and exposed over MCP.                                                                                                                              |
| Extractor name/version/source/capture time, warnings                                                           | Existing extraction timestamp and diagnostics, with per-feature availability and source provenance. Metadata success does not imply media or transcript success.                                                               |
| Sanitized metadata, post/profile/JSON-LD, provider IDs, legacy and modern conversation records                 | Bounded redacted `providerData` in debug/raw access. Preserve additional public provider fields without forcing every volatile provider key into the stable contract. Never retain whole HTML or session/auth/tracking values. |

Only fields actually present in a response can be captured. This inventory does not claim all possible Threads product features: polls, location, topic annotations or future attachment types have no dedicated normalized support in the audited adapter. If present in public records, preserve safe bounded evidence and report unsupported attachment types rather than silently dropping them or inventing media.

## Conversation semantics

The source collects legacy thread connections containing the requested root, plus current `self_thread.posts`, `direct_replies` and `pinned_replies` connections matched to the root's numeric identity. It deduplicates by shortcode and emits at most 50 items. It excludes recommendations. For a saved reply, its legacy path skips items before/at the saved position so parents/siblings are not emitted as replies to that reply. Surrounding records can remain in raw evidence; normalized parent/sibling coverage is not guaranteed.

Its conversation state is always `partial` when connections exist, otherwise `unavailable`. `truncated` also accounts for missing/positive pagination evidence, but reported reply count can exceed captured count independently. Never reinterpret `truncated: false` as a complete discussion. The modern path loses which connection kind supplied an item and assigns root parentage; the new adapter should retain connection kind and distinguish observed parent identity from inferred context.

Add a typed conversation shape with `scope`, `state`, `reason`, `capturedCount`, `reportedReplyCount`, `truncated`, and ordered items. Retain source IDs, role/relationship evidence, author/text/date/counts, asset references and nested relations. Represent parent/sibling context explicitly when exposed; do not promise reconstruction where evidence is absent. Keep the public 50-item snapshot cap initially, with an explicit byte/text/media cap and any additional truncation reasons. No authenticated pagination or complete-discussion claim.

## Changes to the existing target

| Owning area                                                             | Required change                                                                                                                                                                                                                                                                                                          |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/threads/` (new)                                               | Strict URL grammar, bounded anonymous page/embed fetching, parser, safe media acquisition, selected-asset audio acquisition, dependency/capability checks, fixtures. No runtime import from Save for Later.                                                                                                              |
| [Shared contracts](../packages/contracts/src/index.ts)                  | Add profile/page/topic/feed kinds, nullable page identity where needed, author handle/ID, language and extra counts; typed conversation and relations; asset order/group/thumbnail linkage/duration and audio. Keep existing YouTube fields and tool inputs compatible; deliberately version any breaking schema change. |
| [Adapter registry](../apps/server/src/platforms.ts)                     | Register Threads only after a working end-to-end slice; identify failures remain bounded and platform-aware. Keep all Threads page/CDN rules inside its package.                                                                                                                                                         |
| [ExtractionService](../apps/server/src/service.ts)                      | Continue issuing public UUIDs and retaining provider `source.id`; register root, quote and conversation assets consistently; map nested references to the issued IDs. Extend video-only transcription/download branches for selected audio. Add bounded conversation/relations retrieval.                                |
| Speech backend                                                          | Reuse the current caption-first jobs, budgets, no-audio/no-speech outcomes, cancellation and export. Implement `adapter.audio` for exact Threads asset bytes, rather than routing through YouTube acquisition.                                                                                                           |
| [HTTP](../apps/server/src/http.ts) and [MCP](../apps/server/src/mcp.ts) | Reuse shared service behavior and jobs, extend schemas/sections/capability descriptions together. No parallel Threads service or standalone extraction stack.                                                                                                                                                            |
| [React view](../apps/web/src/App.tsx)                                   | Platform-aware identity/playback, mixed-media order, per-asset speech controls, comments/context and related-content views, profile/page states and all relevant copy/export actions.                                                                                                                                    |

`source.owner` currently supports only `root` and `related`. Preserve that distinction, adding a relation/conversation-item reference to disambiguate individual owners. The public service asset ID changes on extraction, so source identity must carry enough provider/post/position information to reacquire exactly the selected asset. If the provider supplies no ID, use a deterministic internal compound source identity with its provenance; do not invent provider IDs.

All assets must be in the service registry, including nested quote/reply assets. A nested provider URL hidden inside JSON is not an equivalent download capability. Keep serialized references consistent after public UUID assignment.

## Captions, transcripts and actual media

1. Preserve post caption/body independently from speech. Prefer a public transcript only when its ownership is established. The old adapter's transcript is post-scoped even for multiple media items; never duplicate that text across every carousel video. Related-post SEO text is not automatic proof of root ownership.
2. Attach proven source captions to the exact video/audio asset, retaining language and provenance. Normalize valid times to `{start, duration, text}`; reject negative/non-finite/reversed values. The source defaults some missing segment times to zero; do not carry those defaults forward as real timestamps. Text without genuine timing supports text export only.
3. Reuse the shared backend speech job when an eligible root asset lacks captions. Current related-media policy allows owned captions but does not run root speech on related assets. Preserve that boundary; return explicit status/reason for quoted/reply media, and treat optional explicit related-media ASR as a separately coordinated policy change. Do not send all captured reply media for automatic speech.
4. Audio-only support requires coordinated schema, service dispatch, downloader, speech eligibility and UI changes. The current target accepts video-only source assets in `transcribe`; exposing an audio URL alone does not meet parity. Keep the existing adapter `audio` method's role (audio acquisition from a selected asset) distinct from adding an audio asset kind.
5. Fetch exposed media through checked Threads/CDN rules (the old mobile flow recognizes `cdninstagram.com`/`fbcdn.net`); validate actual hosts, DNS, redirects, bytes and MIME/container signatures. Thumbnails remain separate from downloadable video originals. CDN patterns are candidates for verified allowlists, not blanket permissions inherited from another platform.
6. Prefer direct exposed media; consider yt-dlp only if its current Threads behavior and exact selected asset mapping are proven. A carousel position alone must not resolve to a root/sibling/quoted asset by mistake. No successful fallback is assumed from the old source code.
7. On expiry, allow a bounded source refresh and reconcile identity before retrying. If the selected item changed/disappeared, fail clearly instead of substituting another item. Keep cancellation, output containment, storage reservations, cleanup and subprocess egress controls.

## HTTP and MCP behavior

Keep existing tool names: `extract_media`, `get_extraction`, `read_asset`, `download_asset`, `get_download`, `cancel_download`, `transcribe_media`, `get_transcription`, `cancel_transcription`, `get_speech_settings`, `set_speech_concurrency`, and the compatibility alias `extract_youtube`. No dedicated `extract_threads` tool is needed. Preserve existing YouTube calls and outputs.

Expected client flow:

1. `extract_media({url})` returns platform/object metadata, ordered service asset IDs, coverage, relation/conversation summaries and independent per-media transcript job status.
2. `get_extraction({id, section: "conversation", start, limit})` and a corresponding `relations` section are proposed additions for bounded nested content. Include total/captured counts and coverage in each page. Keep existing text/transcript/segments/provider sections; make bounded raw-provider access effective rather than returning unlimited evidence.
3. Images use `read_asset` for actual bytes or a retrievable resource. Video/audio use `download_asset({extractionId, assetId})`, polling, then retrieval of the completed artifact through the existing asset endpoint. Advertise only qualities actually available.
4. Speech uses exact extraction/asset IDs and `get_transcription` polling. Existing HTTP text/SRT/VTT exports remain available when valid; target MCP clients must be able to retrieve them with configured authentication. A link that only the server can open is not delivery.

HTTP equivalents remain `/api/extractions`, `/api/extractions/:id`, `/api/assets/:id`, `/api/downloads`, and `/api/transcriptions`, with their existing polling/cancel/export routes. Add the same section semantics to HTTP retrieval. Both transports must serialize the same stored extraction and feature outcomes.

Keep initial extraction results bounded even when debug is enabled: summarize/paginate conversation and provider evidence rather than duplicating nested records unboundedly in MCP content and structured output. Partial metadata remains useful when downloads, comments or speech fail. Return explicit unsupported/unavailable reasons per feature; do not manufacture a new global success state to hide them.

## Frontend behavior

Preserve paste → inspect → copy/download. Update validation text, supported-platform copy and export filenames, which currently say YouTube. Render provider-derived text as data, with safe links and no provider-script execution.

- Show the post caption and author/handle/date/counts, or a clearly identified profile/page summary.
- Render one ordered mixed-media sequence, retaining thumbnails as video previews rather than extra carousel slides. Give each image/video/audio its own preview, download and relevant transcript state/action.
- Use direct validated media/artifact playback for Threads; the YouTube iframe is platform-specific. Preserve current YouTube embedding.
- Replace the current first-video transcript selection with per-asset selection/cards. Root, quoted and conversation media need visible ownership. Show source captions versus generated speech, language, timing availability, progress and independent errors.
- Add a conversation view with snapshot scope, captured/reported counts and truncation; label author continuations, direct replies, and any observed parent/sibling context correctly. Expose text copy and associated media actions.
- Show quotes/reposts/link previews separately with their retained content and media; do not fetch linked articles automatically.
- Export normalized JSON with all captured public context and IDs, plus bounded sanitized provider data when explicitly requested. Add readable copy actions for post, selected transcript and captured conversation; do not imply persistent history.

## Implementation sequence and acceptance

1. Claim/update the existing Threads issue; record current main, isolated branch/worktree, ownership, URL families, limits and the shared additions above. Keep one platform PR. This audit did not create or synchronize an issue.
2. Land contracts and parser/URL fixtures in that slice, preserving legacy YouTube behavior. Include root/profile/metadata fallback and modern/legacy conversation variants. Do not register a placeholder adapter.
3. Complete media registration/acquisition and backend speech integration, including audio-only parity and exact root/quote/reply source identity.
4. Wire HTTP/MCP section access and frontend inspection/actions, then verify actual client delivery and independent feature failures.
5. Run `npm run check`, obtain UI visual evidence, and perform the current platform delivery/preview process before product review. Merge only after maintainer approval.

Required acceptance matrix:

| Case                                                                       | Required evidence                                                                                                  |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Text post, Unicode/entities/text fragments                                 | Complete body and provenance; absent values remain absent/null                                                     |
| Single image, image carousel, mixed image/video, multiple videos           | Exact order and distinct source IDs; actual image bytes and individually playable downloads                        |
| Public audio attachment                                                    | Actual audio bytes/playback/download and selected-asset speech result, or explicitly incomplete parity             |
| Root, quote/repost, author continuation, saved reply                       | Ownership and relationship evidence preserved; no recommendation/sibling mislabeled as direct comment              |
| Modern self/direct/pinned replies and legacy connections                   | Deduplication, 50-item cap, pagination uncertainty and reported/captured count semantics                           |
| Public transcript, missing transcript, ambiguous multi-video text          | Caption-first behavior, no cross-asset assignment; text-only versus real-timing exports                            |
| No audio, no speech, provider error, cancellation                          | Independent truthful job state; metadata retained; no fabricated transcript                                        |
| Share/embed/profile/topic/feed/generic URL variants                        | Explicit object identity and supported/metadata-only/unavailable outcome                                           |
| Login/private/deleted/rate-limited/generic login shell                     | No false complete extraction; useful partial metadata or typed reason                                              |
| External redirects, unsafe derived URLs, expired media, oversized response | Bounded rejection/refresh, selected-asset integrity and no caller-controlled acquisition URLs                      |
| Browser, HTTP and actual target MCP client                                 | Same fields/states/asset ownership and successful artifact retrieval, with preview authentication where applicable |
| YouTube video/Short/Community and `extract_youtube`                        | Existing regression coverage passes unchanged                                                                      |

## Evidence and limits of this audit

Fresh fixture check on 13 November 2026: `node --test mobile/lib/threads.test.mjs` in Save for Later passed **14/14**, exit 0. Coverage includes URL families, ordered media, modern/legacy conversations, quote context, public transcript/privacy redaction, redirects/retry/embed, size limits and capture persistence. Node emitted a module-type performance warning in that source project. This is deterministic fixture evidence, not current live Threads access or Media Extractor integration proof.

The source [verification record](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/docs/capture-threads-verification.md) records eight live links passing on 11 September 2026, including share links, carousel/video, profile and an author reply. Its video had no public transcript. Those results are historical; this audit did not rerun public-provider extraction, media download, ASR, browser, or MCP-client checks. No Threads adapter is enabled here, and existing hosted speech limitations remain governed by [TRANSCRIPTION](TRANSCRIPTION.md).

Public candidates for the implementation's fresh live matrix, taken from the source fixtures/runbook (availability and content type must be rechecked):

- [Share redirect](https://www.threads.com/share/EsGSm5HIk/)
- [Post candidate](https://www.threads.com/@audienceassetlab/post/DdFIUQ1Act4)
- [Video candidate](https://www.threads.com/@jpbuilds.dev/post/DdDd_qmDChI)
- [Profile](https://www.threads.com/@jpbuilds.dev)
- [Reply/context candidate](https://www.threads.com/@habitblueprint09/post/DdENjiwDM1y)

Audio-only, quoted mixed media, and topic/feed pages need additional real examples before those features can be called live verified. Fixtures alone cannot establish provider coverage.
