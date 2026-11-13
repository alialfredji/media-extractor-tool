# LinkedIn extraction: source audit and integration map

Planning entry points: [agent implementation plan](../plans/linkedin.md) and
[maintainer decision guide](../plans/linkedin-decisions.md). This document is the
supporting source and field inventory; the implementation plan defines execution.

Prepared 13 November 2026. This is a code-grounded implementation specification,
not an implemented LinkedIn adapter or a fresh LinkedIn provider verification.

## Scope and evidence

The target is parity with every LinkedIn extraction field in Save for Later,
plus actual media acquisition and shared server speech, through both the browser
and MCP. A first text/image slice is incremental delivery, not completion of this
scope. Comments, document carousels and transcripts are required acceptance areas.

Source audited: [Save for Later at `04dab650`](https://github.com/alialfredji/save-for-later/tree/04dab650081baed8ae835e2da90c356e2efb1320).
Its local checkout matched the GitHub tree HEAD. Target inspected at
`3fbc331a8438a06718b2d913b82f37e1b10c6e58`; only YouTube is registered.

Primary source locations, relative to Save for Later:

- [`mobile/lib/capture/linkedin/index.mjs`](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/mobile/lib/capture/linkedin/index.mjs): identity (lines 1–81), page parser (146–316), checked fetching (318–357), document enrichment (359–439).
- `mobile/lib/capture/pipeline.mjs`: provider registration and capture lifecycle.
- `mobile/lib/linkedin.test.mjs`: eight fixture tests, rerun here: **8 passed, 0 failed**.
- `api/src/media/video-extractor.ts`, `api/src/media/download.ts`: generic backend downloader and yt-dlp path, separate from the LinkedIn parser.
- `mobile/lib/video-transcription.js`: separate device speech workflow, not server speech.
- [`docs/linkedin-capture-report.md`](https://github.com/alialfredji/save-for-later/blob/04dab650081baed8ae835e2da90c356e2efb1320/docs/linkedin-capture-report.md): historical live observations from September 11, not current proof.

## How the source works

1. Identify an allowed LinkedIn/lnkd.in URL, remove tracking/hash, normalize to
   HTTPS/www, classify its path and derive an object ID/URN when present.
2. Fetch the public page without credentials. Revalidate manual redirects;
   use a 15-second timeout, six request attempts and a 2,000,000 response limit.
   The source checks declared bytes and then string length after buffering;
   the new backend must enforce streamed byte bounds instead.
3. Read allowlisted metadata and JSON-LD, flatten `@graph`, and choose the first
   recognized structured object. Fall back to page metadata for title/body.
   Reject recognizable login walls; resolve a safe canonical identity.
4. Collect exposed images, video content URLs, thumbnails, counts, structured
   comment bodies and body hyperlinks. Public structured transcript text is
   separate from both the post caption/body and document text.
5. Follow native document config → document manifest → image manifest and text
   manifest. Choose an image resolution closest to width 810; retain up to 100
   ordered slides and 100 text pages. Document failures become warnings while
   post metadata survives. No OCR or original PDF acquisition is implemented here.
6. Return normalized content/media/relations, redacted source data, capture time
   and extractor provenance. The parser returns remote URLs, not playable files
   or proof that the generic backend downloader succeeds for a given post.

## URL coverage: recognition versus extraction

| Family                                               | Source classification                          | Required target behavior                                                                                                   |
| ---------------------------------------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `/posts/…`, `/feed/update/…`, `/embed/feed/update/…` | Post; activity/ugcPost/share URNs when present | Extract public post and exposed media; preserve source identity                                                            |
| `lnkd.in/…`, including `/p/…`                        | Redirect                                       | Resolve with validated hops; classify final destination; external targets are unsupported                                  |
| `/video/…`                                           | Video                                          | Resolve public object and actual selected video if exposed                                                                 |
| `/pulse/…`                                           | Article                                        | Preserve available article text and attached media                                                                         |
| `/in/…`                                              | Profile                                        | Extract available public structured/metadata fields; label incomplete coverage                                             |
| `/company/…`, `/school/…`, `/showcase/…`             | Organization                                   | Same public-data requirement; no feed crawling implied                                                                     |
| `/jobs/…`, `/events/…`, `/newsletters/…`             | Job, event, newsletter                         | Preserve accessible fields; explicit unsupported/unavailable outcome where no useful public representation exists          |
| Other LinkedIn paths                                 | Generic page                                   | Classify and return an explicit outcome; exclude login/settings/search/feed collections from successful content extraction |

Source hosts are `linkedin.com`, `www.linkedin.com`, two-letter LinkedIn
subdomains and `lnkd.in`; exposed media is restricted to `media.licdn.com` and
`dms.licdn.com`. This is an initial reviewed host set, not evidence that every
current media variant uses those hosts. Add hosts only after source validation.
The source's recognizer accepts every path on these page hosts. That is broader
than proven extraction support. The new `identify` must reject known unsupported
object paths without fetching, per the platform contract.

“Any LinkedIn link” means every submitted link gets a truthful classification
and outcome. It cannot guarantee access to private, deleted, login-only or
provider-blocked content. Full profiles, full discussions, newsletter archives,
job-specific fields, polls, reactions lists, repost graphs, live streams and
collection crawling are not established source capabilities. Keep unknown
public structured fields in bounded diagnostic data; promote additional typed
fields when a verified sample establishes their semantics.

## Complete source field parity

Proposed typed additions below require shared contract review before runtime
implementation. Preserve absent values as null/unavailable; never fabricate
YouTube channel IDs, durations or timed segments.

| Source data                                                                                                | Target mapping / required addition                                                                                                                                                             |
| ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `identity.platform`, `objectType`, `objectId`, `urn`, `canonicalUrl`, `submittedUrl`; `resolvedUrl`        | Existing platform/ID/URLs plus typed object kind and nullable URN/resolved URL. Retain submitted shortlink separately from resolved identity                                                   |
| `content.title`, `body`                                                                                    | Existing title/description with title origin; complete body copy/export, preserving line breaks                                                                                                |
| `author`, `authorUrl`                                                                                      | Existing author name/URL; `channelId: null`; add platform-neutral author ID only when supplied                                                                                                 |
| `publishedAt`, `modifiedAt`                                                                                | Existing publishedAt plus nullable modifiedAt; no invented date from display text                                                                                                              |
| `stats.likes`, `stats.comments`, `followers`, `keywords`                                                   | Existing counts plus author follower count and normalized keyword list; missing views remain null                                                                                              |
| Image `remoteUrl`, `altText` and order                                                                     | Existing image assets plus explicit position/group; actual image-byte delivery                                                                                                                 |
| Video `remoteUrl`, `width`, `height`, ISO duration                                                         | Video assets with selected source identity; parse valid duration to seconds, retain per-video duration; playable download and bounded audio acquisition                                        |
| Thumbnail URLs                                                                                             | Thumbnail assets with explicit video/document role; never substitute a thumbnail for original media                                                                                            |
| Document previews, manifest and page count                                                                 | Typed document group with source identity, reported/captured page counts, availability and truncation                                                                                          |
| Slide `role`, `position`, `remoteUrl`, width/height                                                        | Image assets linked to document/page; preserve original page number even if another page is missing                                                                                            |
| `document_page` relation position/body                                                                     | Typed document page text linked to document/page; distinguish empty text, unavailable text and failed text fetch                                                                               |
| Comment body, author, date, likes; `comments.items`, `reportedCount`                                       | Dedicated bounded comments section; capturedCount, reportedCount, coverage=`sample`, limit/truncation and stable local IDs; deduplicate the source's duplicate comment representations         |
| `linked_page` relation URL                                                                                 | General linked-page relation; store only, do not recursively fetch; validate URLs for safe display                                                                                             |
| Root `transcript` text and engine/state                                                                    | Owned source captions for the exact single root video when unambiguous; text-only stays untimed; multiple videos require explicit ownership                                                    |
| `raw.metadata`, `structured`, native `document`, `documentManifest`, `imageManifest`, `documentTranscript` | Bounded recursively redacted `providerData` in debug mode; typed fields remain usable without debug. Retain relevant unmodeled public fields, exclude credentials and sensitive URL parameters |
| `capturedAt`, extractor name/version/source, warnings                                                      | extractedAt and diagnostics provenance, per-feature availability/failures and explicit source limits                                                                                           |

Comments are the first 50 JSON-LD entries, often fewer. The source does not page
through the full discussion or extract a reply tree. A reported count is not
captured coverage. Its document limit and nearest-810 resolution are implementation
choices, not a guarantee of original-resolution media. Report those choices.

## Fit into the existing architecture

Implement `packages/linkedin/` as the provider owner; use the existing
`PlatformAdapter` in `apps/server/src/platforms.ts` and register it only after
working extraction and acquisition. Do not import the old checkout at runtime.
Provider URL rules, parsing, document manifests, image/video/audio resolution
belong in that package. `ExtractionService` continues to own IDs, retention,
jobs, cancellation, storage and shared speech.

Current schema gaps in `packages/contracts/src/index.ts` are concrete:
`kind` only allows video/short/post; relations only allow videos; assets lack
document grouping/page positions; there is no comments section, modified date,
followers or keyword field. Extend these narrowly and compatibly with bounded
schemas and fixtures. Existing optional `source` and per-asset `captions` already
support selected-media ownership. Keep schemaVersion `1` only for changes
consistent with its compatibility policy; explicitly assess widened enums with
existing clients. Do not rely on `providerData` as the only route to core fields.

### HTTP and MCP

| User operation                      | Existing path to retain / proposed extension                                                                                                     |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Paste/extract                       | `POST /api/extractions` ↔ `extract_media`; both dispatch through ExtractionService                                                               |
| Inspect/copy full result            | `GET /api/extractions/:id` ↔ `get_extraction`; extend section selectors with comments/documents/relations and paginate those arrays consistently |
| Read image or slide                 | `/api/assets/:id` ↔ `read_asset`; use actual image bytes or authenticated expiring links                                                         |
| Download selected video/image/slide | `POST /api/downloads` ↔ `download_asset`; poll/cancel existing jobs; fetch returned file ID/link                                                 |
| Captions/generated speech/export    | Existing transcription endpoints ↔ `transcribe_media`, `get_transcription`, `cancel_transcription`; text always, SRT/VTT only with real timing   |

Update MCP descriptions and capability reporting to describe supported LinkedIn
families and sampled comments. Keep `extract_youtube` compatibility behavior.
Do not introduce a separate LinkedIn MCP service or return arbitrary provider
download URLs as the sole media handoff. MCP responses must stay bounded;
large text/page/comment sections require pagination and truncation signals.

The shared speech infrastructure exists: source captions first, then automatic
bounded speech for eligible root video assets. Supply LinkedIn-specific `audio`
acquisition of the selected stored asset. Reuse common FFprobe/FFmpeg, speech
detection, provider, timing, budgets and cleanup. Do not copy phone-native speech.
Related videos cannot inherit root captions or trigger root speech. Document
text is not video speech. Current protected deployment speech gates in
[TRANSCRIPTION.md](TRANSCRIPTION.md) remain acceptance dependencies.

### Browser

Keep paste → inspect → copy/download. Make result title, source link, JSON
filename and player platform-aware (`App.tsx` currently hardcodes YouTube in
these places). Use appropriate native playback for acquired LinkedIn video.
Render post/article text and metadata; ordered images; a document page viewer
with page count, text copy and individual slide downloads; bounded public
comments with reported versus captured counts; and per-video caption/speech
status, export, retry and cancel. Display independent feature failures while
retaining available content. Empty/missing values must not look like zero counts.
PDF reconstruction, ZIP export, OCR and full-comment crawling are extra features,
not required to match this source. Original PDF download is offered only if a
verified safe original source exists; slide images are not an original PDF.

## Safety and acquisition requirements

Use reviewed package-specific page/CDN rules and the existing transport/relay
infrastructure. Validate inputs, canonical links, redirects, manifests, media
and subtitle resources; pin public network destinations and enforce streamed
byte, redirect, depth, count, time and aggregate resource limits. Propagate
cancellation through every document fetch and subprocess. Redact credentials;
provider content is untrusted data. Review required trusted relay changes
separately under the current delivery workflow.

Prefer validated direct media; use yt-dlp only after current LinkedIn feasibility
and relay checks. Source inclusion in yt-dlp's platform set is not download
proof. Bind selection to asset source identity, never a sibling index after
filtering. Refresh expired URLs at most within a bounded retry for the same
object/asset; reject changed ownership. Retain artifact containment and cleanup.

## Delivery and acceptance matrix

Use existing [issue #3](https://github.com/alialfredji/media-extractor-tool/issues/3)
and an isolated worktree for implementation. This audit changes documentation
only and does not assign workers, edit the issue, start previews or deploy.
The GitHub issue body has not been synchronized with this scope clarification.

1. Agree bounded shared schemas; create redacted fixture coverage for every row
   above, URL family and per-feature failure. Preserve all YouTube fixtures.
2. Deliver provider extraction including documents and comments, then selected
   media acquisition and owned captions/speech through the existing service.
3. Complete browser/MCP sections and verify parity of normalized data, errors,
   pagination, selection and actual bytes. Incremental PR revisions may expose
   partial support, but cannot claim full scope until the matrix is satisfied.
4. Run `npm run check`; record revision, automated results and separate dated
   live results. Provide the requested protected preview and visual evidence
   under the current repository delivery skill. Merge requires approval.

| Case                                                      | Required evidence                                                                                                                                                      |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public text/image and multi-image post                    | Author/body/date/counts; exact image order; copy and actual image file through browser/HTTP/MCP                                                                        |
| Document carousel                                         | Compare reported/captured pages, order and dimensions; open downloaded slide; page text remains attached to correct page; partial manifest/text failures preserve post |
| Public article/profile/organization/job/event/newsletter  | At least one verified sample per claimed family; retain public fields; label metadata-only/partial/unsupported honestly                                                |
| Video and video URL variants                              | Actual playable MP4 with correct selected asset, orientation and supported quality; thumbnail kept separate                                                            |
| Source captions, captionless video, no audio, no speech   | Owned captions or speech result; real export timing; independent failures, cancellation and budget limits                                                              |
| Multiple/related media                                    | No caption leakage, wrong-video download or root speech attribution                                                                                                    |
| Comments                                                  | Exact returned bodies/authors/dates/likes; captured versus reported counts, sample label and bounded pagination; no promise of complete replies                        |
| Shortlinks, locale hosts, tracking, canonical identity    | Safe resolution; preserve submitted URL; reject external redirect and unsupported paths                                                                                |
| Login wall, deleted, blocked, expired or malformed source | Useful errors; bounded refresh/retry; retain independently available features                                                                                          |
| Network and resources                                     | Redirect/CDN/subtitle rejection, oversized streaming body, cancellation, subprocess containment and cleanup                                                            |
| YouTube regressions                                       | Video, Short, Community, legacy MCP alias, media download and shared speech behavior preserved                                                                         |

Historical starting samples are `https://lnkd.in/p/gXrvRHKc` (image),
`https://lnkd.in/p/grnYjjWg` (video), and `https://lnkd.in/p/ghz4V7cy`
(12-page document). These are source-report examples, not freshly tested links.
No current LinkedIn HTTP requests, media downloads, new frontend behavior or
live MCP-client outcomes were verified during this documentation audit.
