# Integrate Substack extraction adapter

Issue #18 status (11 November 2026): shared speech PR #16 and preview PR #13 are merged. The seven platform issues remain unordered; metadata/parser work may proceed independently. Selected asset/source identity, owned per-asset captions, proxy-bound Groq and durable preview budget integration are documented in [the integration evidence](../docs/issue-18-verification.md). Only dependent speech acceptance is gated on that integration and live proof. Audio-only assets are explicitly deferred until a platform selects that bounded slice; local engines are separate issue #20. No platform is enabled or capacity raised here.

Prepared 9 November 2026 for `alialfredji/media-extractor-tool`. Repository plan: `plans/substack.md`. The corresponding GitHub issue carries the same execution plan for assignment.

## Platform ownership

Own `packages/substack/` and its tests; branch `platform/substack` in an isolated worktree. Coordinate all shared changes. This platform is not implemented at preparation time.

## Complete platform source audit

### Substack — `substack/index.mjs`, `html.mjs`, `urls.mjs`

- **Sources:** public HTML and publication post APIs; reader comment endpoint for supported Note identity; limited public chat information.
- **Data:** Notes/articles/chat identity where supported, public text, title/description, author/publication information, date/language, available likes/comments/reposts, images, links and recognized attachment metadata.
- **Images:** direct discovered image URLs through the shared backend downloader.
- **Video/audio now:** entries can be placeholders without usable source URLs; application video downloads are disabled for Substack.
- **Transcript now:** adapter reports not applicable; no podcast/video transcription pipeline.
- **Standalone change:** resolve actual public attachment/audio/video sources before claiming playback/download or speech support. Reuse the common media/transcription service once source resolution exists.
- **Completeness:** paid/private content and complete discussions/chat replies are not generally retrieved.

## Execution boundary and dependencies

This is an assignable plan, not an implementation report. Only YouTube is enabled at preparation time (9 November 2026). Start from the current accepted main revision; recorded preparation base: `80fcd42889f120b33935c0a5980f733f23f47995`.

Read `README.md`, `AGENTS.md`, `CONTRIBUTING.md`, `docs/platform-development.md`, and `docs/platform-roadmap.md`. The current npm workspace, server, schemas, adapter registry and tool names govern implementation. Earlier all-platform proposals using `web/`, `server/`, `shared/`, a new Fastify scaffold, copying all eight adapters, or building the entire backend before UI are superseded. No server database, collections, publishing, or new app scaffold belongs in this task.

Before starting, record owner, exact base SHA, worktree/branch, owned files, URL/content types, explicit exclusions and required shared changes in the issue. Use one platform per PR. Workers are not alone: preserve others' edits. Own the platform package/tests; coordinate `packages/contracts/`, `apps/server/src/platforms.ts`, ExtractionService, UI, dependency and lockfile edits. Do not implement a duplicate schema, downloader, speech engine or MCP service per platform.

Shared integration and protected-preview proof gate the acceptance cases that depend on them. Metadata/parser work may proceed independently; do not call hosted ASR complete until integration and live proof pass. Reddit/Substack additionally require actual accessible media-source resolution before any audio/video or speech claim. Do not start all platforms together; prove one complete review cycle first, then at most two workers initially.

## Implementation steps

1. Audit the source paths below and existing target code. The reuse checkout is `/Users/alialfredji/dev/projects/save-for-later`; adapter paths are relative to its `mobile/lib/capture/` unless explicitly prefixed `api/`. The older `/Users/alialfredji/dev/projects/social-link-extractor` is optional reuse evidence, not the application to resume. No runtime imports into either older checkout. Source findings dated 22 October are historical; test providers again.
2. Build the platform package's URL recognition, canonicalization, checked fetching, parsers and redacted fixtures. Validate derived URLs, subtitle URLs, shortlink redirects and CDN hosts as well as input URLs. Identify must reject unsafe/unsupported URLs without fetching. Keep provider host/network rules inside the package.
3. Normalize available identity, content, author, counts, ordered media, relationships, documents and caption provenance through the shared runtime contract. Missing counts stay null; count is not comment-body coverage. Propose bounded shared additions for new content/media kinds instead of fabricating YouTube fields. Report truncation and independent feature states.
4. Implement `PlatformAdapter` (`identify`, `extract`, `image`, `video`, `check`) in the current registry contract, with coordinated signature changes if audio requires them. Route stored media operations through the creating platform. Register only a working adapter; keep `extract_media` and legacy `extract_youtube` compatible. HTTP and MCP call the existing ExtractionService.
5. Deliver actual media via the shared bounded job/downloader/file service. Keep original media distinct from thumbnails; use stable media IDs and source ownership. Handle expired sources with bounded safe refresh. Preserve cancellation, byte/time/concurrency limits, artifact containment and cleanup. Do not pass arbitrary caller download URLs or raw server filesystem paths across transports.
6. Prefer source captions, then connect accessible media to the common backend speech slice. Bind transcripts to exact media IDs, retain language/source and real timing, and represent no captions/no audio/no speech/provider errors separately. No phone or open browser may be required. Details below are the shared design, not existing functionality.
7. Adapt the current React/shadcn extraction view for this platform: text copy, ordered media, images/carousels, appropriate playback, explicit per-asset downloads and transcript/progress/error controls. Do not feed non-YouTube URLs to a YouTube player. Update capability/dependency reporting and user documentation honestly.
8. Verify fixtures, service/API/MCP parity, UI, actual artifact bytes and current public-provider outcomes. Complete the cases below and the common acceptance gate. Keep provider failures distinct from fixture successes; return useful metadata when individual features fail.

## Common acceptance and PR review gate

- [ ] Scope, owner, current base SHA, worktree/branch, files and shared dependencies recorded before implementation.
- [ ] Valid URL variants normalize; malformed, private-network, credential-bearing, unsupported and malicious redirect destinations reject safely, including derived media/subtitle URLs.
- [ ] Metadata preserves absent values, media order, root/quote/related ownership, capture time/provenance, comments coverage and truncation. Feature failures retain useful metadata.
- [ ] Applicable image/video/carousel/document/audio/caption cases and explicit unsupported/private/deleted/login-only/provider failures tested. Expired media, interrupted downloads and cancellation covered.
- [ ] Real browser, HTTP and actual target MCP client obtain equivalent results and actual image bytes/playable media for supported features. An inaccessible URL or server-only file path is not artifact delivery.
- [ ] Captioned/captionless/no-audio/multi-media transcript ownership and real timing tested where applicable; shared ASR integration proven or clearly marked blocked/unsupported. Never invent SRT/VTT timing.
- [ ] Run `npm run check`; preserve video, Short, Community image/carousel and legacy YouTube MCP regressions. Report fixture and live outcomes separately.
- [ ] PR closes the issue and includes exact scope/exclusions, checks, 3–5 public sample URLs, manual test steps and independent limits for metadata/comments/images/downloads/transcripts.
- [ ] A protected isolated platform-labelled preview works; deployed SHA equals PR head and is visible in UI. Preview hostname persists across revisions; process, worktree, storage, ports and resource limits are isolated. Authentication must also work for target MCP/artifact clients.
- [ ] Once configured, Hermes sends one ready notification per working revision. Never report an old deployment as a new successful preview. the maintainer tests and comments; owning worker revises the same PR/preview, reruns checks and handles feedback once.
- [ ] Wait for the maintainer's explicit approval before merge. Promote accepted revision, verify stable YouTube behavior, retire closed/expired preview and temporary files, retain rollback revision.

Preview deployment, Hermes delivery and PR feedback automation are not activated by this plan. Follow the separate shared preview/review plan; use the installed mac13-personal-server skill at execution time. No agents are assigned or started by creating issues.

## Platform acceptance cases

- [ ] Public Note and article/publication: canonical identity, author, body, images and links.
- [ ] Supported Note comment context and public chat metadata only where exposed; report partial discussions.
- [ ] Audio/video attachment: resolve actual accessible sources, implement actual byte delivery then shared speech. Placeholder metadata is not playable media.
- [ ] Custom publication host/redirect validation, paid/private/deleted content and unresolved attachments; no bypass or full chat/reply claim.

## Shared design requirements carried from the roadmap

The following is the complete relevant shared roadmap text. It is proposed capability scope; keep current tool names and incremental execution boundaries above. References to the former YouTube directory mean this repository, now `/Users/alialfredji/dev/projects/media-extractor-tool`.

## 3. Data inventory and normalization

Fields below are optional when a provider omits them. A schema accepting a field does not mean every adapter obtains it. Missing counts must not become zero; a reported comment count is not a collection of comment bodies.

| Group                      | Data to expose                                                                                                                                 |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity                   | Input URL, resolved/canonical URL, platform, object type, platform item ID, capture timestamp                                                  |
| Content                    | Title, text/caption/body, description, site/publication name, publication date, language, kind                                                 |
| Author                     | Platform ID, display name, handle, profile URL, avatar, follower count when exposed                                                            |
| Engagement                 | Views, likes, score, comments, shares, reposts, quotes, saves when exposed; capture timestamp                                                  |
| Media, ordered             | Stable extraction media ID, type, position, source URL, stored file reference, thumbnail, width, height, duration, alt text                    |
| Transcript, per media item | Availability, text, language, timed segments when actually available, origin/engine, processing state and errors                               |
| Comments/context           | Captured comment bodies, authors, parent IDs, dates, likes, attached media; reported count, captured count, truncation/partial state           |
| Related content            | Quotes, parent/reply references, linked videos, outbound links, article content and document information where extracted                       |
| Provenance and jobs        | Which source/method supplied data, adapter version, capture time, warnings, refresh state, download/transcription progress and failure reasons |

Today the canonical model supports most common groups, but rich adapter results are not a lossless export. Caption transcripts can be attached to a media item; native speech uses a separate top-level transcript/job structure. Chapters, document manifests, and relationship details need explicit retention if they are product features rather than relying on raw capture data.

Current API bounds include 50 media entries, 500 comments and a 1 MiB transcript limit. These are safety bounds, not completeness guarantees. LinkedIn document enrichment can inspect more pages than the canonical media limit retains. A new tool must explicitly report truncation or add bounded pagination, rather than claim every slide/image was returned.

## 5. Downloading and transcription are different pipelines

### What the tools actually do

| Tool                                  | Responsibility                                                                           | Does it produce speech text?                                                                                                  |
| ------------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Platform adapter                      | Resolve identity, fetch public sources, parse data and discover media/caption references | Only by retrieving a transcript/caption already exposed                                                                       |
| Undici/Node HTTP downloader           | Fetch and store a known image/video URL, validating redirects, size and file type        | No                                                                                                                            |
| yt-dlp                                | Resolve a platform page into downloadable media streams and download them                | Not speech recognition; it can retrieve captions where available, but the current app's main caption path is adapter-specific |
| FFmpeg                                | Merge/remux streams, extract audio, convert formats, split audio for upload              | No                                                                                                                            |
| Apple SpeechTranscriber               | Turn downloaded media's speech into text on supported iOS devices                        | Yes; current native social-video fallback                                                                                     |
| Groq Whisper `whisper-large-v3-turbo` | Turn uploaded audio into text                                                            | Yes; current backend route accepts audio uploads up to 25 MB, but does not resolve social URLs                                |

### Recommended shared backend sequence

1. Extract public data and discover media/caption references.
2. Return metadata quickly, including per-feature availability. Do not download every full video automatically.
3. On transcript request, prefer an available platform transcript/caption. Preserve its actual language/timing and provenance.
4. If missing, resolve an audio stream or download accessible media with yt-dlp/direct HTTP. The transcript job should not require a user to download a full video first when an audio-only source is available.
5. Use FFmpeg to obtain supported audio; split oversized/long audio into bounded chunks.
6. Send audio to the configured speech provider. Integrate Groq `whisper-large-v3-turbo` as a required provider; local providers are optional additions. Keep the provider key on the server.
7. Merge chunk results with corrected offsets if real timing was returned. Preserve partial failures; never invent word/segment timestamps.
8. Store a transcript result linked to the exact media ID, with method, language and capture time. Offer plain text first; offer SRT/VTT only when genuine timed segments exist.

Caption text and machine speech recognition can differ. Return which method produced the result and allow an explicit fresh speech-transcription request when useful.

### Speech providers: keep flexibility small

The service accepts an audio file and optional language, progress and cancellation inputs; each provider returns the same transcript shape with text, language, real segments if available, provider/model and errors. The HTTP and MCP layers do not depend on a particular provider. Use explicit dispatch to installed adapters; no provider-plugin framework is needed.

| Provider                                     | Value                                                                                              | Cost and deployment boundary                                                                                                                                                                                                                                       | Priority                                               |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| **Groq Whisper Large v3 Turbo**              | Straightforward cloud baseline, portable across operating systems                                  | Published price checked 2026-10-22: **$0.04/audio hour**, with a 10-second minimum billed request. Free-tier quotas may suffice for small use but are not unlimited. Audio leaves the server. Current app route imposes 25 MB even where provider plans allow more | Required first integration                             |
| **whisper.cpp**                              | Local Whisper inference, cross-platform, optimized for Apple Silicon; CPU operation also available | No hosted per-minute API fee; requires downloaded model files, RAM, disk and compute. macOS Metal/Core ML acceleration needs a native host process; do not assume Apple's GPU acceleration inside Linux Docker                                                     | First local candidate after baseline                   |
| **Apple SpeechAnalyzer / SpeechTranscriber** | Reuse the same family of on-device speech technology used by the native iOS app                    | Native macOS 26+ helper with supported hardware, language assets and runtime availability checks. No per-minute speech API billing; platform-specific. The Expo/iOS module itself cannot simply be imported by Node or a Linux container                           | Focused mac13 feasibility check, then optional adapter |

Sources: [Groq speech-to-text pricing, formats and limits](https://console.groq.com/docs/speech-to-text), [whisper.cpp platforms and acceleration](https://github.com/ggml-org/whisper.cpp), [Apple SpeechAnalyzer model and file-transcription explanation](https://developer.apple.com/videos/play/wwdc2025/277/), [Apple SpeechTranscriber reference](https://developer.apple.com/documentation/speech/speechtranscriber). Prices and availability can change. No accuracy/speed winner is claimed without comparing representative files on the target host.

For initial configuration, support a deployment default such as `SPEECH_PROVIDER=groq` and a choice among installed/configured providers. Caption-first behavior applies regardless of that choice. Add per-request override only if needed, with the same setting in HTTP and MCP. Report configured/available/unavailable providers and reasons. A deployment configured for local-only must not silently upload audio to Groq after a local failure; cloud fallback must be explicitly enabled.

The mac13 hardware, installed macOS, model/language availability and unattended native execution have **not** been checked in this review. Prove a short local-file transcription under the actual service account before selecting Apple speech. If the web backend remains containerized, use one private host-native worker managed by launchd and reachable through the existing host-service pattern. It receives bounded jobs/files from the backend; it is not another public extraction API. Keep Groq as the portable option for GitHub users, and document local-model installation separately.

## 6. Recommended standalone architecture

```mermaid
flowchart TD
  Web[Web app: paste link / preview / select action] --> HTTP[HTTP API]
  Agent[MCP agent] --> MCP[MCP tools]
  HTTP --> Service[Shared extraction service]
  MCP --> Service
  Service --> Adapters[Platform adapters]
  Service --> Jobs[Bounded background jobs]
  Jobs --> Media[Direct HTTP / yt-dlp / FFmpeg]
  Jobs --> ASR[Speech provider]
  Adapters --> Results[Results and temporary files]
  Media --> Results
  ASR --> Results
  Results --> HTTP
  Results --> MCP
```

One backend can host HTTP, MCP and an in-process bounded job queue. Start with temporary job records and a local file directory with expiry. Persistent user history/accounts/collections are optional product features, not prerequisites. A separate queue service or microservices are unnecessary initially.

Follow the existing YouTube plan's workspace rather than creating a competing folder structure:

```text
apps/web/          React, Vite, shadcn input and result workspace
apps/server/       shared service, HTTP, MCP, jobs, files, speech adapters
packages/youtube/  framework-independent YouTube extraction module
packages/contracts/  runtime schemas and browser-safe public types
# Add another platform package only when that platform's slice begins.
```

The browser owns input, rendering, selections, playback, copy, progress and saving returned files. The backend owns platform fetching/parsing, URL refresh, original downloads, transcription and file preparation. Browser-based speech inference can be an optional later mode, but it would not provide parity for unattended agents and introduces model/device/browser constraints. It should not be the required path.

Serve stored media through backend file endpoints for reliable preview and downloads. Source URLs may expire or reject browser requests; keep a source URL, stored artifact and thumbnail separate. Preserve post order and ownership. Do not describe a thumbnail as the original image/video.

## 7. HTTP and MCP parity

Both transports must call the same service functions, enforce the same permissions/limits and return the same result IDs and states. MCP must not scrape the web UI or invoke another public transport internally.

| Service operation             | Web behavior                                                  | Proposed MCP tool    |
| ----------------------------- | ------------------------------------------------------------- | -------------------- |
| Inspect platform capabilities | Explain supported/missing actions before work                 | `get_capabilities`   |
| Extract one URL               | Paste link and load structured result                         | `extract_link`       |
| Read result/job               | Render current metadata and progress                          | `get_extraction`     |
| Refresh extraction            | Re-fetch expired sources, retaining previous useful result    | `refresh_extraction` |
| Prepare selected media        | Download one image/video or selected assets                   | `prepare_media`      |
| Read transcript               | Show existing transcript and its source                       | `get_transcript`     |
| Request transcript job        | Extract speech when needed; optional language/method          | `transcribe_media`   |
| Prepare export                | Download all selected media plus JSON/transcript if requested | `prepare_export`     |
| Read pending operation        | Poll download/transcription/export progress                   | `get_job`            |
| Cancel pending work           | Stop an unnecessary long job                                  | `cancel_job`         |

These are a capability roadmap, not a requirement to create every tool before the first slice. The active YouTube plan names its initial tools `extract_youtube`, `get_extraction`, `download_asset`, `get_download`, `cancel_download`, and `read_asset`. Keep those working names and contracts for that slice; reconcile names once when adding multi-platform dispatch. Add explicit transcript operations with the speech slice, and selected/bulk export later. Do not create duplicate tools for the same operation merely because this roadmap uses broader names.

Existing Save for Later MCP exposes `create_note_from_link`, `get_note`, `get_note_image`, `get_raw_extractions` and retry/note actions, but no dedicated video-download or transcription job tool.

Return bounded structured metadata directly to agents. Return file descriptors containing media ID, MIME type, filename, size when known, and an accessible download URL or MCP resource. Do not return a server-only filesystem path as an agent download. Provide inline image content only when useful and within bounds; avoid video/base64 payloads in tool responses. File lifetime and authorization must be explicit, including how an agent downloads private files.

### What an agent actually receives

| Task                       | MCP result                                                                                               | What the client/agent does next                                                                    |
| -------------------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Understand a post or video | Structured metadata and transcript text, bounded/paged for long content                                  | Uses text directly in its reasoning/writing workflow                                               |
| Look at one image          | `read_asset` can return bounded MCP image content (base64 plus MIME type on the wire) and asset identity | A supporting multimodal client displays/passes the image to its model                              |
| Download original image(s) | File descriptor and authorized downloadable URL or supported resource reference                          | Client downloads the actual bytes to a local file or forwards them to a tool that accepts that URL |
| Download a video           | Background job followed by file descriptor/URL; no giant base64 video in the tool message                | Client fetches the file for editing or use by a video-capable tool                                 |
| Modify media elsewhere     | Same original file reference/download plus source identity                                               | Agent supplies the input format required by its separate image/video tool                          |

MCP supports structured results, image content and resource links, but client support and downstream tool input formats vary. A model seeing an image is not proof that its image editor has received an editable local file. Downloading on the server is not downloading onto the user's computer. Verify both paths with the actual target agent client. If a tool requires a local path, that client must save the bytes locally; if it accepts a URL, it must be able to access the authorization method. Do not make arbitrary downstream tool integration a requirement of the extractor. See [official MCP tool-result formats](https://modelcontextprotocol.io/specification/2025-11-25/server/tools).

Example result shape (proposed):

```json
{
  "id": "extraction-id",
  "platform": "instagram",
  "status": "partial",
  "content": {},
  "author": {},
  "engagement": {},
  "media": [
    {
      "id": "media-id",
      "type": "video",
      "position": 0,
      "download": { "status": "not_requested" },
      "transcript": { "status": "not_requested" }
    }
  ],
  "comments": { "status": "unavailable", "items": [] },
  "warnings": [],
  "provenance": []
}
```

Use independent feature states such as `available`, `not_requested`, `pending`, `running`, `complete`, `partial`, `unavailable`, `unsupported` and `failed`. Give unavailable/failed features a reason. A successful metadata fetch must not imply successful video/transcript extraction.

## 8. Safety and operating limits

- Authenticate both transports if the service is exposed. Keep provider secrets and platform credentials server-side.
- Retain current public-URL/DNS/redirect/file validation, byte/time limits and temporary-file cleanup. yt-dlp makes its own network requests, so Node's HTTP checks alone do not constrain subprocess network access; add a subprocess egress boundary before public deployment.
- Bound concurrent media/speech jobs, file retention, export size and transcription cost. Long operations return job IDs.
- Redact secrets and sensitive signed URLs from logs and durable browser history. Retain only what is needed to complete the job.
- Preserve stable extraction media IDs and invalidate/reconcile them explicitly when a refresh changes media. Transcription and download actions must target IDs rather than arbitrary caller-supplied download URLs.
- Treat login-required, deleted, unavailable, unsupported and temporarily failed content as distinct outcomes. Do not silently bypass access restrictions.

## Linked execution dependencies

- Shared speech: https://github.com/alialfredji/media-extractor-tool/issues/9; required for backend missing-caption speech acceptance.
- Protected preview and feedback loop: https://github.com/alialfredji/media-extractor-tool/issues/10; required for product review.
- YouTube baseline: https://github.com/alialfredji/media-extractor-tool/issues/8; preserve regressions throughout.
