# Threads integration execution plan

Status: full public feature parity, YouTube-style behavior and browser/HTTP/MCP QA are required. See [the short maintainer brief](../docs/threads-decisions.md). Updated 13 November 2026. Tracking issue: [#4](https://github.com/alialfredji/media-extractor-tool/issues/4). This replaces the older Threads execution plan locally; the GitHub issue body has not been synchronized.

## Goal and completion boundary

Add Threads to the existing Media Extractor application and MCP server, preserving paste → inspect → copy/download and existing YouTube behavior. Deliver every public capability identified in [the source integration map](../docs/threads-integration-map.md): post/profile/page identity, text and author information, available counts, ordered images/video/audio, public transcripts, quoted/reposted/link context, a bounded public conversation snapshot, sanitized provider evidence, and actual media retrieval.

Support all audited URL families with explicit outcomes, rather than promising successful anonymous extraction from every URL. Private/deleted/login-only/rate-limited content, unexposed replies and missing media have truthful unavailable or partial states. Audio is part of the full parity target, even though the current server does not support audio-only assets.

The map is source evidence; this file governs implementation order and gates; the maintainer brief identifies the few outcomes requiring user attention. Existing project safety, delivery and merge rules still apply. Do not start deployment or change runtime credentials merely because they are mentioned here.

## Starting state and authority

Planning base: Media Extractor main `3fbc331a8438a06718b2d913b82f37e1b10c6e58`. Source audited: Save for Later `04dab650081baed8ae835e2da90c356e2efb1320`. Refresh main and inspect code again when implementation starts; these hashes are evidence, not prescribed future branch bases.

Only YouTube is enabled. HTTP and MCP already share ExtractionService, stored asset IDs, download jobs and speech jobs. Source asset identity and root/related caption ownership exist. Missing functionality includes typed conversations, richer relations, profile/page kinds, audio assets, mixed-media ordering and complete per-asset transcript controls.

Shared speech code exists, but current protected-runtime/provider availability must be verified separately. Existing historical speech tests do not prove a new Threads audio acquisition method or hosted operation.

This is planning work only. It does not assign a worker, synchronize an issue, install a provider, publish a preview, or approve a merge.

## Agent startup checklist

- Read root and applicable nested instructions, CONTRIBUTING, the platform contract, source map, decision guide and current delivery runbook.
- Claim #4, record owner, exact current base SHA, branch/worktree, owned files, supported URL families, exclusions and the required scope and any explicitly approved exceptions.
- Use one isolated Threads branch/worktree and one platform PR. Preserve unrelated work in the main checkout.
- Inspect concurrent platform work before editing shared contracts/service/UI. LinkedIn planning is present in the current workspace; do not replace its files or assume its proposed shared model has shipped.
- Record shared-file ownership in the issue. If another platform is changing the same contract, agree one compatible shape before editing; do not introduce duplicate author/conversation/audio models.
- Update the existing issue with this plan and accepted decisions when authorized to do so; do not create a duplicate platform issue.
- No parallel agents are required. Shared-file writes and acceptance are sequential.

## Product contract

### URL and content coverage

| Family                                        | Expected result                                                                  |
| --------------------------------------------- | -------------------------------------------------------------------------------- |
| Post permalink with or without handle         | Post identity and all available public fields/media/context                      |
| Post embed URL                                | Same post identity, with embed acquisition as a fallback                         |
| Share URL                                     | Bounded checked redirect resolution; submitted/resolved/canonical URLs retained  |
| Profile                                       | Profile identity, biography/author/followers/bio links and exposed metadata      |
| Topic/feed/other public page                  | Classified page with exposed metadata and explicit coverage; no feed enumeration |
| .com/.net, www/mobile, tracking/hash variants | Canonical equivalence with strict supported path grammar                         |
| Inaccessible or unsupported content           | Typed reason, useful partial data when available, no false complete extraction   |

Do not recursively crawl profiles/feeds, fetch linked articles, collect private replies or use login credentials under the recommended scope. A future richer capture mode requires its own decision and bounded design.

### Coverage and failure semantics

Use separate states for metadata, conversation, source captions, media resolution/download and generated speech. Preserve missing values and zero counts correctly. One feature failing must not discard other useful fields.

Conversation carries scope, state, reason, capturedCount, reportedReplyCount, truncation and ordered items. Public collection remains partial even if no further exposed page is reported. Preserve observed parent/continuation/reply/pinned/context evidence; do not invent parentage or treat recommendations as comments.

Unavailable is a provider/access outcome; unsupported is an intentionally unimplemented content type; failed is an attempted operation error. Not requested is distinct from unavailable. Expose reasons and source provenance without copying auth or session data.

## Technical defaults owned by the agent

Use public anonymous acquisition, full audited parity including audio and nested media, caption-first bounded automatic root speech as in YouTube, and no automatic related-media speech. Preserve existing YouTube/client behavior; a versioned Threads result is a candidate to validate, not a schema decision for the user. Keep conversation capture bounded and truthful, profiles/feeds metadata-only, direct acquisition first with proven exact-item fallback, existing ephemeral retention/global budgets, and reusable shared contracts with provider behavior in the Threads package. Explain material departures and their user impact.

## Phase 0 Confirm provider feasibility

Record the required full-parity scope and the technical defaults below in the issue. The agent owns architecture and compatibility choices. Do not ask the maintainer to select schemas, internal data models or routine implementation details. Return only for a concrete scope reduction, new paid dependency/account access, material budget increase or a user-visible breaking change.

Before committing to fallback acquisition, collect current public examples for text, image, mixed carousel, video, reply/context, quote/repost and profile. Locate an audio attachment example and page metadata examples. Record availability and actual exposed source types without treating missing examples as proven support.

Probe direct public media acquisition and exact selected-item identity first. Evaluate yt-dlp only if needed; do not make it a required Threads dependency based on historical source code alone. If no audio source example is accessible, report the missing live proof and keep full audio parity open.

Exit: agreed release scope, contract compatibility choice, speech policy, bounded limits, and a supported/blocked capability matrix.

## Phase 1 Shared data contract

Own coordinated edits to `packages/contracts/src/index.ts`, fixtures and consumers. Validate the compatibility approach before finalizing wire shapes.

Required logical model:

| Shape          | Required information                                                                                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity       | Platform, object type, provider ID when present, submitted/resolved/canonical URL                                                                             |
| Author/profile | Name, handle, provider ID, profile URL; biography/followers/bio links for profiles                                                                            |
| Content        | Body, derived title provenance, language, published time, optional duration/counts                                                                            |
| Counts         | Likes/views/direct replies/reposts/quotes; followers belong to profile; unavailable remains null                                                              |
| Asset          | Public service ID, provider source identity, owner/post/group reference, order, kind, MIME, dimensions, alt, duration, thumbnail reference, available actions |
| Captions       | Exact asset ownership when known, text, language, source, genuine timing or text-only status                                                                  |
| Relation       | Linked page, quoted post, reposted post or observed thread context; owned content and service asset references                                                |
| Conversation   | Coverage fields plus stable source item identity, ordering, parent/relationship evidence, content and service asset references                                |
| Diagnostics    | Capture time, sources, warnings, feature states, truncation reasons and sanitized bounded evidence                                                            |

Retain root/related source ownership and add enough owner identity to distinguish each quote/conversation item. No provider URL supplied by the caller may become an acquisition input. All actionable nested assets must be registered by the service, and all nested references must point to its public IDs.

Candidate compatibility design: retain the existing YouTube version 1 serialization and legacy alias behavior; introduce a version 2 Threads extraction shape behind a discriminated extraction union in updated consumers. Keep common fields compatible and avoid duplicating service logic. Verify tool output-schema/client support for that union before committing. If client support or other platform work favors a different migration, choose and verify the compatible approach; surface a decision only if it requires a user-visible breaking change.

Do not fill YouTube `channelId` with a Threads handle, fabricate a post ID for a page, or use a video-only relation to represent a quote. Make nullability and kind changes explicit. Zod must preserve the intended fields rather than silently stripping new provider data.

Exit: fixture examples for each object/media type; old YouTube fixtures/tool calls still parse unchanged; new HTTP/MCP schemas and UI types agree.

## Phase 2 Threads package and safe extraction

Create `packages/threads/` with nearby TypeScript conventions. Keep URL recognition, parser, network rules and acquisition in that package; no runtime import from the old application.

Implement strict host/path validation and anonymous checked redirect handling. Preserve original submission, resolve share links, strip tracking and fragments for canonical identity, and preserve the actual embed request path for fallback acquisition.

Port the useful extraction logic: embedded JSON, modern and legacy post/conversation structures, profile data, JSON-LD/Open Graph fallback, login-shell rejection, bounded missing-reply retry and embed fallback. Never execute provider scripts.

Improve source ambiguities deliberately: retain connection kind, prefer proven root identity, preserve post-level text when caption ownership is ambiguous, and merge fallback fields only when identity agrees. Do not silently mix metadata from an unrelated post or recommendation.

Implement streaming byte/time limits, caller cancellation, depth/item/text caps, safe DNS/redirect/media rules, and sanitized diagnostics. Check aggregate extraction limits across retries and fallback requests, not only each request in isolation.

Exit: deterministic fixtures cover URL families, private/login shell, malformed provider data, all media kinds, relations, conversation deduplication/ordering/truncation, identity mismatches, cancellation and unsafe/oversized responses.

## Phase 3 Asset registration and media delivery

Extend the current adapter/service boundaries only as needed for Threads. Register the adapter once after it works through the service; do not expose a placeholder integration.

Preserve mixed media order and group ownership, with thumbnails linked to their media rather than treated as original carousel images. Register root, quote/repost and captured conversation assets. Remap every nested asset reference when public UUIDs are assigned.

Implement checked image delivery and selected video/audio acquisition. Prove actual image signatures, playable containers, MIME, probed dimensions/duration and bounded audio presence. Advertise available quality choices honestly; a single exposed rendition is not a quality ladder or a guaranteed original.

Keep direct discovered URLs server-side for actions. Where expired sources can be refreshed, reconcile the original provider/post/position identity. A changed or missing asset must fail rather than silently return its sibling. A fallback downloader must resolve the selected nested item, not just the root URL.

Reuse the shared job queue, cancellation, byte/time/concurrency/storage limits, file containment, expiry and cleanup. Extend video-specific download/read branches to handle audio without passing audio through an image decoder. Preserve subprocess egress controls if a subprocess is used.

Exit: fixture failures plus live actual-byte retrieval for image, each carousel selection, video and any supported audio; wrong extraction/asset pairs and stale IDs reject safely.

## Phase 4 Caption and speech integration

Keep post caption/body, public spoken transcript and generated speech distinct.

Use source captions only when asset ownership is established. A post-scoped public transcript on a multi-video post remains unassigned until there is evidence linking it; never duplicate it across assets. Do not assign related-post SEO transcript text to the root by assumption.

Normalize genuine timing; text without valid times remains text-only. Offer SRT/VTT only for real timed segments. Keep public caption language/source and generated provider/model provenance.

Implement Threads `adapter.audio` for the exact selected stored asset. Extend audio-only asset eligibility through contracts, service, speech acquisition and UI. Reuse current speech processing/provider/budget code rather than adding a Threads speech engine.

Speech policy: preserve existing caption-first automatic root-media behavior within existing global limits, extended to supported root audio; do not auto-transcribe quote/reply media. Provide a separately bounded policy for any explicit related-media speech later. Per-item source captions remain readable regardless of speech policy.

No-audio, no-speech, disabled/unavailable provider, failed acquisition, exhausted budget, partial text and cancellation retain separate states. Metadata and source captions survive generated-speech failures. Browser closure must not own job lifetime.

Exit: fixture coverage for caption-first/text-only/timed/multiple-media/no-audio/no-speech/cancel/failure paths, plus current live proof for the accepted hosted speech cases. No phone or active browser is required.

## Phase 5 HTTP and MCP parity

Reuse existing tools: `extract_media`, `get_extraction`, `read_asset`, `download_asset`, polling/cancel tools and existing speech tools. Preserve `extract_youtube` compatibility; no dedicated Threads tool/service is necessary.

Add bounded conversation and relations sections to `get_extraction` and equivalent HTTP retrieval, with total/captured/returned counts and coverage on each page. Asset-referenced transcript jobs remain available through the existing per-asset tools. Keep provider/debug retrieval bounded as well.

Return an initial bounded summary with the service IDs needed for follow-up. Do not put full raw evidence and all nested content into both MCP text and structured output without an aggregate response budget. Keep HTTP/MCP output semantics identical; the UI may fetch the bounded sections lazily.

Ensure actual target MCP clients can retrieve images, completed media and transcript exports with configured preview authentication. Server-only filesystem paths and inaccessible resource links do not meet delivery acceptance.

Exit: equivalent structured data and failure semantics for browser/HTTP/MCP; actual target-client retrieval; unchanged legacy YouTube calls.

## Phase 6 Frontend integration

Preserve the current interaction flow and design system. Change only the shared pieces Threads requires.

- Accept supported Threads URLs and use platform-aware labels, validation messages, source links and export names.
- Render text/author/counts or clearly identified profile/page summaries; keep missing fields honest.
- Use one ordered media sequence for images/video/audio. Keep thumbnails as previews of their media.
- Give every actionable item its own download, transcript state, retry/cancel and export controls.
- Use validated direct/artifact playback for Threads and retain the YouTube-specific iframe only for YouTube.
- Add conversation/context inspection with visible snapshot coverage, roles, counts and truncation. Include media actions and copy of captured text.
- Show quotes/reposts/linked-page previews with distinct ownership. Never silently fetch external article content.
- Export comprehensive normalized JSON; make inclusion of sanitized provider evidence explicit and bounded.
- Support keyboard navigation, focus management, accessible media labels, narrow screens, loading/partial/error states and zero-media results.

Exit: visual evidence and browser tests for text, profile, mixed carousel, selected transcripts, partial conversation and failed/expired media. The first video must no longer control all transcript actions.

## Phase 7 Verification and review delivery

Run `npm run check` after code changes. Add tests that verify behavior/trust boundaries, not snapshots that merely repeat implementation. Preserve YouTube video/Short/Community/legacy MCP regression coverage.

Use the acceptance matrix in the source map and record each case as fixture-passed, live-passed, failed, unavailable or not run. Include exact revision, date, source URL, transport/client, selected asset and observed outcome for live checks. Do not equate a returned media URL with actual delivery.

Keep one PR/worktree across feedback. Follow current CONTRIBUTING, the delivery skill and preview runbook; the old controller/Hermes enrollment design is not required. When a protected preview is requested, start and verify the current PR worktree, record HEAD/dirty status/mode/expiry and delivery evidence, and refresh it after requested revisions. Do not claim an immutable deployment from a mutable dev preview. Do not send notifications merely from this planning task.

Before product review, provide the required working protected preview and visual/media evidence. Follow the current authorized destination policy, not old plan text. Keep protected access links out of public issue/PR bodies.

Exit: maintainer receives the actual reviewable result, open limits and reproducible steps. Merge requires maintainer approval; deployment/cleanup follows the accepted delivery process with rollback evidence.

### Required link and AI-client QA record

Build an explicit inventory from every Threads link in Save for Later docs/links.md and its Threads test script. Add live examples for missing types: mixed carousel, multiple videos, quote/repost, audio and available conversation variants. Cover accepted URL variants in fixtures and representative live checks. Every inventoried link must have separate browser/HTTP/MCP outcomes, date/revision, extracted fields, selected asset IDs, actual retrieval checks and failure reasons. Do not generalize passing a sample to every possible Threads URL.

Exercise instruction-driven use in an actual AI/MCP client: request text only; select one carousel image; retrieve the intended video/audio; request available captions/transcript and public comments. Verify the AI receives usable image content/resources and retrievable media, not only descriptions, source URLs or server paths. Include an image with readable design/template content when available and verify its source bytes are usable by the consuming AI. Interpretation/repurposing belongs to that AI, outside the extractor.

If the target client or a required example is unavailable, record the exact blocked case and keep that acceptance gate open. Never substitute mocked transport tests for actual-client proof. Report a compact pass/fail/blocked table and only decisions requiring user action.

## Proposed initial operating limits

These are proposed application defaults, not statements of Threads limits. Reuse stricter current global limits and avoid independent queues/budgets.

| Resource                                        | Proposed starting bound                                                                       |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Public page body                                | 5 MiB streamed bytes                                                                          |
| Page request                                    | 15 seconds each, within the existing service extraction deadline                              |
| Redirects                                       | At most 5 followed hops, all checked                                                          |
| Missing-reply retry / embed fallback            | One each, within aggregate deadline                                                           |
| Conversation                                    | 50 normalized items, deduplicated with coverage preserved                                     |
| Registered media                                | 200 total per extraction across root and context                                              |
| Relations                                       | 100 total; at most 2 normalized relation levels; preserve safe truncated evidence             |
| Normalized public text                          | 1 million characters total per extraction, including context                                  |
| Section response                                | Default 20 items, maximum 50; enforce byte limit before serialization                         |
| Initial/section structured payload              | Target maximum 1 MiB UTF-8 each; summarize and report truncation before exceeding it          |
| Provider evidence                               | 1 MiB retained sanitized bytes per extraction; paged chunks up to 64 KiB, explicit truncation |
| Captions, speech, downloads, storage, retention | Existing shared bounds; no raised cost/storage limits in the platform PR                      |

Apply budgets to parsing/retention as well as response construction. Binary media uses the asset endpoint, not the structured-result budget. Huge single fields need deterministic truncation with original/retained sizes and a reason. Never silently drop a root media item to make room for context: retain root first, then explicitly bounded related content.

## Agent handoff and stop conditions

At each phase record changed files, tests, behavior changes, remaining decisions and fixture/live distinctions in the issue or verification record. No unrelated cleanup is required.

Return to the maintainer before adding authenticated scraping, paid extraction providers, recursive crawling, durable storage/history, a different speech provider, raised budgets, or a breaking schema migration that breaks existing client behavior. Also return if exact selected-asset acquisition cannot be proven, source ownership is ambiguous, or a shared contract conflicts with another active platform change.

Do not stop all work for a missing public audio example or unavailable speech provider: finish independent fixtures/metadata/UI work and report the affected acceptance gate. Do not declare full parity complete while a required capability remains unsupported. Any scope reduction must be recorded as a maintainer decision, not hidden in diagnostics.

### Completion checklist

- [ ] Required full-parity scope and any explicitly approved exceptions recorded; issue and local plan reconciled.
- [ ] All source inventory rows map to normalized fields, registered assets or bounded sanitized evidence.
- [ ] All audited URL families have explicit supported/metadata-only/unavailable handling.
- [ ] Conversations and related media retain coverage and ownership.
- [ ] Image/video/audio delivery and caption/speech policies match accepted scope.
- [ ] Shared contracts, HTTP, MCP, frontend and exports agree.
- [ ] All required automated checks pass with YouTube regressions preserved.
- [ ] Revision-matched live media/client evidence and UI visual evidence are recorded.
- [ ] Requested protected preview/revisions are verified through the current runbook.
- [ ] Remaining limitations and any departures are accepted before merge.
