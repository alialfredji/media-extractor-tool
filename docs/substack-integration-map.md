# Substack extraction: source audit and integration map

For routine review, start with [where Ali needs to focus](../plans/substack-decisions.md). The [agent execution plan](../plans/substack.md) and [QA checklist](../plans/substack-qa.md) turn this audit into implementation work; the detail below is reference material.

Prepared 13 November 2026. This document maps existing source behavior and specifies the proposed integration; Substack is not enabled by this work.

Source: Save for Later at `04dab650081baed8ae835e2da90c356e2efb1320`; the clean local checkout matched `git ls-remote origin HEAD` during this audit. Target: Media Extractor main at `3fbc331a8438a06718b2d913b82f37e1b10c6e58`. Existing LinkedIn and Threads documentation changes were present and left untouched. No runtime code, GitHub issue, deployment or provider configuration was changed.

## Intended result

Paste a public Substack link, inspect its text and ordered media, copy text, download actual images/audio/video, and read or export captions/transcripts and available comments. MCP and the browser must expose the same extraction, asset identities, jobs, feature states and limits through ExtractionService.

Preserve every public field the current Substack adapter emits. Extend beyond source parity with actual video/audio acquisition, source captions, backend speech and comment bodies. Metadata-only audio/video entries are useful partial results, but do not satisfy playable-media acceptance.

“Any Substack link” requires broad URL recognition and explicit outcomes. It cannot guarantee anonymous extraction of private, paid, deleted or unexposed material. Single-object links are the primary extraction surface. Profiles, publication homes, feeds, archives and chat directories must receive a classified result explaining their scope, rather than being treated as broken articles or silently starting a bulk crawl. Public landing-page metadata can be supported in this slice where safely available; extracting all objects on a page remains separate work.

The [execution plan](../plans/substack.md) remains the assignment document. This map refines its URL, data, audio and comment requirements. Implementation must first copy the refined scope into the assigned platform issue and follow [CONTRIBUTING](../CONTRIBUTING.md) and the [platform contract](platform-development.md). This is a documentation task under the quick-fix exception; it does not start platform implementation.

## Evidence and source flow

Pinned source references:

- [URL recognition](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/mobile/lib/capture/substack/urls.mjs).
- [Extraction and normalization](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/mobile/lib/capture/substack/index.mjs).
- [HTML, images and page metadata](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/mobile/lib/capture/substack/html.mjs).
- [Capture pipeline](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/mobile/lib/capture/pipeline.mjs), [saved-item mapper](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/mobile/lib/saved-item.mjs), and [raw capture policy](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/mobile/lib/capture/raw-extraction.mjs).
- [Source fixtures](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/mobile/lib/substack.test.mjs) and [original scope](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/docs/substack-integration-plan.md).

The source application saves an item before enrichment. Its Substack adapter then:

1. Identifies an allowed HTTPS Substack host and a supported object path. It preserves the submitted URL, strips fragments and common tracking parameters, and distinguishes `note:<id>`, `post:<id>` and `chat:<uuid>`.
2. Fetches Notes using `https://substack.com/api/v1/reader/comment/<id>`. A Note is internally represented as a comment; this endpoint fetches the requested Note, not its complete reply discussion. The response ID must match. The fallback is identity-checked public page metadata.
3. Resolves ID-based article shares through a public page to a publication/slug. It then requests `https://<publication>.substack.com/api/v1/posts/<slug>`, or the discovered custom publication host. It validates post ID and/or slug before mapping.
4. Converts article HTML to bounded plain text, images and outbound links. Paid-audience articles use `truncated_body_text` instead of the full body. A podcast or video is recorded as a media entry without a playable source URL.
5. Fetches chat Open Graph metadata only when its canonical object matches the requested thread. It returns public preview text where present and a warning that replies require access, or an unavailable/authentication result.
6. Normalizes content, author, engagement, media and links through the shared saved-item mapper. Retryable failures may retain previously captured content. This persistence behavior belongs to Save for Later; Media Extractor has expiring in-memory results and should retain useful fields within a partial extraction without adding saved-item storage.

The source bounded fetch has an eight-second timer, at most two redirects and a nominal 2,000,000-byte response cap. The streaming reader counts bytes; its non-stream fallback checks string length. Notes inspect at most 50 attachments. HTML parsing caps its input at 2,000,000 characters, output text at 100,000 characters, images at 50 and links at 100. Article media adds at most 48 deduplicated cover/body images before possible audio/video. These caps are source behavior, not proof of complete capture; the target must expose truncation explicitly.

Image discovery allows `substack-post-media.s3.amazonaws.com`, `substack-video.s3.amazonaws.com`, `substackcdn.com` and its subdomains. This is evidence for a candidate image allowlist, not permission to fetch all video/CDN destinations. The source removes image query strings; the target must retain fetch-critical transformations/signatures privately when required instead of blindly stripping them.

The adapter emits no `rawSources`, `extractor.raw` or `content.raw`, so the generic raw-extraction wrapper does not currently produce a Substack source capture. Do not promise full original provider JSON parity based on the existence of `get_raw_extractions`.

## URL coverage

Examples below describe syntax; they are not current live-provider verification.

| URL family                                                                              | Source behavior                                                                           | Target behavior                                                                                                                                                                                                    |
| --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `substack.com/@handle/note/c-123`                                                       | Note                                                                                      | Extract requested Note and optionally its public replies.                                                                                                                                                          |
| `substack.com/profile/123-handle/note/c-456`                                            | Note                                                                                      | Same identity and features as handle form.                                                                                                                                                                         |
| Either Note path with `p-123`                                                           | Article share, not a Note                                                                 | Resolve and extract the article; preserve post ID through redirects.                                                                                                                                               |
| `substack.com/home/post/p-123`                                                          | Article share                                                                             | Resolve publication/slug and verify post identity.                                                                                                                                                                 |
| `open.substack.com/pub/name/p/slug`                                                     | Article                                                                                   | Resolve canonical publication URL; retain submitted URL.                                                                                                                                                           |
| `name.substack.com/p/slug`                                                              | Article, including podcast/video posts                                                    | Extract text and selected media independently.                                                                                                                                                                     |
| `substack.com/chat/<numeric-channel>/post/<uuid>`                                       | Chat preview                                                                              | Capture accessible root preview; label reply coverage.                                                                                                                                                             |
| `substack.com/chat/group/<uuid>/post/<uuid>`                                            | Chat preview                                                                              | Same thread identity after supported redirects.                                                                                                                                                                    |
| Direct custom publication `/p/slug`                                                     | Rejected at initial identification; some custom hosts work only after a Substack redirect | Add bounded custom-domain verification before enabling extraction from that host.                                                                                                                                  |
| Comment/reply permalinks or post links with a comment selector                          | No distinct target-comment handling; fragments are discarded                              | Parse and retain the target selector before canonicalization, fetch parent/context where available, and report whether the requested comment was actually found. Verify real formats before enabling each variant. |
| Short/share redirects and unfamiliar post/video/podcast path variants                   | Only the forms above are recognized                                                       | Resolve only verified URL families through bounded checked redirects; add fixtures from observed examples. Never guess IDs from unrelated path segments.                                                           |
| Profile/publication home/archive/feed/chat directory                                    | Rejected                                                                                  | Classify and return available public page metadata or a precise unsupported-object outcome; no implicit crawl.                                                                                                     |
| Non-HTTPS, credentials, explicit ports, deceptive domains, private-network destinations | Rejected for supported input forms                                                        | Reject before provider work; preserve DNS/redirect validation for all derived requests.                                                                                                                            |

The source accepts `www`/`open`/publication Substack hosts at the host-validation level, but each object still has to match a supported path. It does not establish universal support for every page on those hosts.

Custom domains need a deliberate boundary: keep `identify` network-free, classify a syntactically safe candidate, then verify a public Substack publication relationship during bounded extraction. Apply public-IP/DNS checks before the initial request and every redirect, verify post identity, constrain publication API requests to the verified host, and limit subsequent media to independently approved origins. Page-supplied canonical tags alone do not establish trust. Arbitrary HTTPS acceptance in the source redirect helper must not become the target server's security policy.

## Data parity checklist

These rows cover the fields emitted by the Substack adapter, including optional and fallback fields. Fields that the target cannot yet represent require typed additions; debug JSON is not a substitute for normal frontend/MCP access.

| Source data                                                                     | Target representation and behavior                                                                                                                                                                                  |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Platform, object type, platform item ID                                         | `platform: substack`, provider object ID and honest content kind; preserve Note/article/chat distinctions.                                                                                                          |
| Submitted/canonical/resolved URLs; slug/publication/channel/thread identifiers  | Preserve submitted and canonical URLs; bounded typed identity details retain provider IDs and resolution provenance. Chat channel is not `author.channelId`.                                                        |
| Body and article title/subtitle/description                                     | Add a separate `text` field for body; keep title and description distinct. Never force the whole article into a description field. Derived titles retain `titleOrigin: derived`.                                    |
| Site/publication name                                                           | Typed publication metadata. Publication ID/URL and additional bylines may be retained when publicly supplied; these are extensions beyond the source's first-byline projection.                                     |
| Author name, provider ID, handle, profile URL and avatar                        | Extend `author` with platform ID, handle and avatar reference. Leave YouTube `channelId` null for Substack. Fetch avatar bytes only through checked media access.                                                   |
| Published time and language                                                     | `publishedAt` and typed language. Keep malformed/missing dates null; do not invent publication times from extraction time.                                                                                          |
| Likes/reactions, comments/replies, restacks                                     | Existing likes/comments plus typed reposts and snapshot time. Preserve explicit zero, use null for missing, and label reaction aggregation. Views remain null unless actually supplied.                             |
| Ordered Note image attachments                                                  | Ordered asset IDs with source identity, position/group, dimensions, alt text, MIME and image preview/download. Preserve carousel order and deduplicate without reordering.                                          |
| Article cover/body images                                                       | Separate cover role from inline body positions; all remain accessible. Original image and thumbnail must have distinct roles/identities. Preserve contextual image captions when publicly supplied as an extension. |
| Video presence, poster, width/height and duration                               | A video asset with private resolver identity, public availability and per-asset metadata. Poster download does not mean video download is available.                                                                |
| Podcast presence, episode art and duration                                      | Add an audio asset kind with its own source identity, art, duration, playback/download and transcript capability. Do not label audio as video.                                                                      |
| Attached/cited post versus general link, URL/title/description/selected passage | Typed `links` with relationship and selection context. Preserve citations separately from root body. Extend relations beyond the current video-only literal. Do not fetch linked external content automatically.    |
| Transcript `not_applicable` in source                                           | Preserve the fact that source extraction provides none; target availability must instead reflect captions/acquisition/speech for each actual media item.                                                            |
| Warning code, message, retryable flag and stage                                 | Typed bounded feature issues plus existing diagnostic strings for compatibility; distinguish extraction/media-manifest/comments/caption/acquisition failures.                                                       |
| Fallback Note text, chat preview and paid preview                               | Keep useful public text and label source/coverage/access limits. Never report a preview as the full object.                                                                                                         |

Additional targets required by this request: public comment bodies/reply relationships, source captions, timed transcripts and actual audio/video files. These are new provider work, not fields already extracted by Save for Later.

## Shared contract and implementation changes

Implement `packages/substack/` with URL identity, bounded network policy, Note/article/chat parsers, comment acquisition, selected-media resolution and focused fixtures. Reuse ExtractionService, file/job storage and shared speech; do not import the old checkout at runtime or reproduce its persistence/MCP server.

Coordinate the following changes in the same platform slice:

| Target                                        | Required change                                                                                                                                                                                                                                                                                       |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/contracts/src/index.ts`             | Add optional body/language/publication/author fields, reposts, link relationships, typed feature states, comments coverage and audio assets. Add honest article/Note/chat/page kinds without removing video/short/post. Add asset position/group/role/duration and caption provenance as needed.      |
| `apps/server/src/platforms.ts`                | Register Substack only once the adapter works. Generalize YouTube-derived method types only as needed. Existing `audio` means acquisition for speech; an audio-file download needs an explicit compatible operation, not an overloaded image fetch.                                                   |
| `apps/server/src/service.ts`                  | Extend automatic and explicit transcription eligibility beyond `kind === video`; route audio downloads through the creating adapter; add bounded comments access and include new text fields in section reads. Preserve ID ownership, TTL, cancellation, job/storage limits and independent failures. |
| `apps/server/src/speech/jobs.ts`              | Remove video-only eligibility where appropriate; use exact asset captions and selected-source audio. Preserve the current related-media rule and shared resource/budget accounting.                                                                                                                   |
| `apps/server/src/http.ts` and `mcp.ts`        | Keep shared service calls, update schemas/descriptions/capabilities, expose bounded comments and per-asset transcript/download results. Preserve existing tool names and the legacy alias.                                                                                                            |
| `apps/web/src/App.tsx` and related components | Render new content/media types, body text, publication/author, comments and per-asset state. Replace YouTube-specific labels, JSON filename, URL help and player decisions with platform-aware behavior.                                                                                              |
| Documentation, fixtures, workspace/lockfile   | Update enabled capabilities only when implemented; preserve YouTube fixtures/regressions and coordinate workspace dependencies.                                                                                                                                                                       |

Make additions optional/backward-compatible for existing YouTube results where possible. New enum values must be documented for clients; do not silently change `schemaVersion: 1` semantics if a breaking restructuring becomes necessary. A schema-version decision belongs in the implementation issue before coding shared changes.

Use typed per-feature status and reason, such as `available`, `partial`, `unavailable`, `unsupported`, `not_requested`, `failed`, plus the existing job states. A metadata success must not imply comments, captions or media succeeded. Distinguish paywall/authentication, not found, provider block/rate limit, schema change and transient failure; do not infer deleted content from every generic fetch error.

## Media, captions and transcripts

1. Build an ordered manifest for Note galleries and mixed media, article covers/inline images, video posts/attachments and podcast audio. Retain exact upload/media IDs privately, including multiple assets; the source's one-video-or-one-podcast article projection is a baseline, not an upper limit on the new manifest.
2. Resolve actual public image/audio/video sources using verified provider evidence. A public upload ID, poster or guessed transcoded filename is insufficient proof of playable media. Validate direct files, redirect chains and every manifest/segment/key origin used for streaming formats. Signed URLs remain ephemeral backend details, redacted from logs and exported provider evidence.
3. Route operations using service asset IDs. Keep provider identity in `asset.source.id` and explicit `source.owner`. Refresh expired sources with a bounded identity-checked lookup of the same item, never by substituting another attachment. Preserve existing artifact containment, MIME/byte checks, subprocess egress controls and cleanup.
4. Prefer exact-asset source captions when exposed. Preserve language, label, autogenerated/source provenance, text and genuine timings. Published article text is not automatically a spoken transcript. Untimed source transcript text remains untimed; image captions/alt text remain image metadata.
5. For media without captions, acquire that selected asset's audio and use the shared backend speech pipeline described in [TRANSCRIPTION.md](TRANSCRIPTION.md). This map explicitly selects the previously deferred **audio-only slice** for Substack podcasts. Extend both service and speech eligibility, file downloads and UI; adding an audio enum alone is insufficient.
6. Preserve source-caption precedence, explicit fresh-speech behavior, backend execution, cancellation, cloud settings/budget and existing duration/storage limits. Long podcasts may exceed configured limits; return a reason rather than silently truncating or raising capacity. Missing captions, unresolved source, no audio, no speech, partial speech and failed speech are separate outcomes.
7. Root media never shares a transcript implicitly with sibling videos/audio. Keep legacy extraction transcript fallback only for its existing single-root-video case. Related/cited media retains owned captions but does not automatically invoke root speech under the current contract.
8. Prove downloaded image bytes and playable video/audio in the browser and through an actual MCP client retrieval. A job completion or server-side file path alone is insufficient.

## Comments and conversations

Comment counts and the Note reader endpoint do not establish reply coverage. The source Substack adapter does not emit a comment-body collection.

Add public discussion retrieval as a distinct capability for Notes and article posts, including replies and target-comment context where publicly exposed. Chat previews keep their separate coverage label; authenticated chat replies remain unavailable in this public-link slice. Research the actual endpoints and payloads with current public examples before committing endpoint names or claiming complete coverage.

Proposed normalized comment fields: provider ID, parent ID, root object ID, author ID/name/handle/profile URL, plain text, published/updated time where supplied, reaction/reply counts, permalink, attachment asset references and provenance. Deduplicate by provider ID, preserve provider ordering, and report unknown/deleted parents without fabricating their bodies. Keep root Note text separate from its replies.

Use explicit coverage: provider total when supplied, fetched count, `hasMore`, continuation cursor, ordering, truncation and reason. Zero fetched comments with a blocked request is not a complete empty discussion. A public reply count may include hidden replies and does not establish an attainable total.

Proposed bounded first slice: fetch on explicit comments request or browser expansion, default 50 comments per page, maximum 100 per page and 500 retained per extraction, with byte/time/request limits. Return cursors bound to the extraction/object/order; never accept an arbitrary provider URL as a cursor. Expose cancellation for ongoing acquisition, cache within extraction TTL, and keep root extraction usable if comments fail. Classify more-than-cap discussions as partial. These are proposed application limits, not measured provider limits.

## HTTP, MCP and frontend behavior

Keep the request path `browser/AI client → existing transport → ExtractionService → Substack adapter`. Do not add a second Substack MCP server or call one public transport from the other.

| Action                                              | HTTP                                                             | MCP                                                                      |
| --------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Extract public link                                 | Existing `POST /api/extractions`                                 | Existing `extract_media`                                                 |
| Read text, manifest, diagnostics                    | Existing `GET /api/extractions/:id` with expanded section schema | Existing `get_extraction` with expanded sections                         |
| Preview/read image bytes or retrieve completed file | Existing `GET /api/assets/:id`                                   | Existing `read_asset`                                                    |
| Request image/video/audio file                      | Existing `POST /api/downloads`, extended for audio               | Existing `download_asset`, extended for audio                            |
| Poll/cancel download                                | Existing download status/cancel routes                           | Existing `get_download` / `cancel_download`                              |
| Read/retry, poll/cancel transcript                  | Existing transcription routes                                    | Existing `transcribe_media`, `get_transcription`, `cancel_transcription` |
| Export transcript                                   | Existing transcription export route                              | Existing `get_transcription` format option                               |
| Fetch a page of comments                            | Proposed `GET /api/extractions/:id/comments`                     | Proposed `get_comments`                                                  |

The comments row is a proposed transport addition; the extraction's comments summary must describe that feature even before it is requested. Both routes must use one service method with identical pagination, limits and error states. If provider latency requires a comments job, design one shared job/status/cancel surface rather than blocking extraction indefinitely.

Keep `extract_youtube` backward-compatible; direct new Substack callers to `extract_media`. Update capability/error/help text currently saying only YouTube after Substack is actually enabled.

MCP extraction should return bounded text, metadata, ordered asset IDs and feature summaries. Paginate lengthy body/comments/transcript data; the current `get_extraction` start/limit only paginates transcript segments and does not bound an article body or `all` result. Define body character offsets and explicit truncation separately, keep `all` bounded, and offer full text/JSON export via a managed file when needed. Keep provider evidence opt-in, bounded and redacted.

For files, return usable resource/download descriptors with MIME, filename, size, expiry and required access method. Preserve existing image content support within byte limits. Never embed entire audio/video/base64 payloads or expose raw server paths. Verify the target MCP client can retrieve bytes using the preview/service authentication method.

Frontend acceptance:

- One paste/inspect flow with content-kind badge, author/publication, date, engagement and access/coverage notices.
- Copyable article/Note/chat text, separate subtitle, citations and outbound links. Render plain text or a deliberately sanitized rich-text representation; never inject provider HTML directly.
- Ordered galleries with position indicators, full-image preview and per-image downloads. Mixed videos/audio keep their order and exact selection.
- Native appropriate video/audio playback using managed sources; preserve the existing YouTube embed only for actual YouTube assets. Podcast episode art is distinct from playable audio.
- Captions/transcripts and progress/cancel/retry/export controls on each eligible media item, including multiple videos and audio-only podcasts.
- Expandable comments with load-more, target-comment context, coverage counts and independent retry/errors. Root text remains readable during discussion failures.
- Audio is excluded from image galleries. Update existing filters using `kind !== video`, which would otherwise render an audio asset as an image.

## Implementation order and acceptance evidence

1. Update the assigned Substack issue with this scope, current base SHA, owner, isolated worktree/branch and shared schema decisions. Follow nested instructions when editing each area. Keep the existing one-platform PR workflow.
2. Port URL recognition and public Note/article/chat extraction, preserving every parity-table field and exposing truncation/fallback/access states. Add verified custom-domain and comment-target recognition incrementally with adversarial URL fixtures.
3. Add ordered images/carousels and resolve actual selected video/audio sources. Extend audio acquisition/download and per-asset speech. Do not declare media acceptance passed on manifest fixtures alone.
4. Add public comments/replies with bounded pagination and explicit coverage, then connect identical HTTP/MCP access and frontend controls.
5. Verify regressions, public-provider outcomes, actual client file retrieval and visual behavior. Register the adapter and advertise only capabilities proven by these checks.

Required coverage:

| Scenario                                            | Evidence required                                                                                                       |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Text Note; image Note; ordered gallery; cited post  | Exact identity/text/author/counts/links and order, image bytes, HTTP/MCP parity.                                        |
| Video Note and multiple media attachments           | Correct selected-media bytes, poster distinction, captions/transcript ownership, independent failures.                  |
| Public article with cover/inline images and links   | Body/subtitle separation, image roles, missing metadata and explicit truncation.                                        |
| Podcast and video article                           | Playable source files, audio-only download/transcription, source captions or speech, true timestamps and export.        |
| Public comments/replies and comment-target URL      | Root/parent identity, ordering, pagination/deduplication, partial/gated states and transport parity.                    |
| Numeric and group chat links                        | Correct thread after redirects, available preview, gated replies labelled.                                              |
| Share/reader/custom-domain links                    | Safe resolution and matching object; deceptive domains, private IPs, malicious redirects and changed identity rejected. |
| Paid/private/deleted/blocked/schema-changed content | Honest feature reasons and useful public partial metadata; no access bypass.                                            |
| Profiles/publication directories/unrecognized paths | Explicit classified scope or unsupported outcome; no accidental article request or bulk crawl.                          |
| Expired sources/jobs, cancellation and limits       | Same-asset refresh, cleanup/TTL, storage/queue/budget limits and no leaked signed URLs.                                 |
| YouTube video/Short/Community post                  | Existing extraction/download/caption/speech/MCP behavior remains covered.                                               |

Run `npm run check` for implementation. Every UI change needs visual evidence, and the platform review needs the protected preview under the current delivery runbook. Record fixture results separately from current live-provider checks. Obtain maintainer approval before merge.

## Verification of this map

- Audited the source adapter, URL/HTML helpers, pipeline, saved-item/raw mapping, MCP and video/transcription eligibility code against the pinned source revision.
- Ran `node --test mobile/lib/substack.test.mjs` in Save for Later: 15 passed, zero failed. These are deterministic source fixtures, not live Substack checks.
- Inspected target contracts, registry, service, HTTP/MCP, speech eligibility, frontend assumptions and existing platform/speech plans.
- No fresh Substack provider calls, playable-media checks, MCP client file retrieval or UI preview were performed. No implementation or runtime capability is claimed by this map.
