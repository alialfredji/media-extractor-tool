# Integrate Substack into Media Extractor

Updated 13 November 2026. **Status: implemented for draft PR #33; live speech and native AI-client acceptance remain blocked/untested.** This is the current local execution plan for [issue #7](https://github.com/alialfredji/media-extractor-tool/issues/7); it replaces the earlier repetitive plan. The refined issue body was synchronized to GitHub on 13 November 2026. See [review evidence](../docs/verification/substack/README.md) for actual outcomes; unchecked items below retain the full acceptance target.

Ali’s requirements are settled: preserve every public field/function the Save for Later Substack adapter supplies, add actual media delivery and per-asset captions/speech/comments, and expose equivalent behavior through HTTP, MCP and the frontend. Routine shared feature additions are authorized.

Start with the [attention guide](substack-decisions.md). Use the [source audit](../docs/substack-integration-map.md) for exact source fields/URL behavior and the [QA checklist](substack-qa.md) for release acceptance.

## Completion criteria

An AI client can receive a Substack link, obtain its available text and metadata, retrieve ordered images as usable reference files, download playable selected video/podcast audio, obtain captions/transcripts and request available comments. The browser provides the same operations and states. Existing YouTube workflows remain intact.

A poster is not a video; a completed server job is not proof that an AI client downloaded a file; a reply count is not a discussion. Partial results must identify what is missing and why.

## Scope that must be accounted for

| Surface                   | Required behavior                                                                                                                                                    |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Notes                     | Text, author/publication, date/language, reactions/comments/restacks, image galleries, video attachments, citations and links.                                       |
| Articles                  | Body distinct from title/subtitle, public or paid preview coverage, author/publication, cover/inline images, links and available engagement.                         |
| Podcast/video articles    | Actual selected media acquisition/download, episode art/posters, dimensions/duration, captions and backend speech. Audio-only podcasts are explicitly in scope.      |
| Chats                     | Available root preview and canonical identity; explicit reply/authentication limits. Public reply support only where the provider actually exposes it.               |
| Comments                  | Public Note/article replies, parent/target context, deduplication, pagination and honest coverage; this extends the old adapter.                                     |
| URLs                      | Handle/profile Note paths, c-/p- shares, home reader links, open/publication URLs, numeric/group chats, verified custom domains and observed comment/share variants. |
| Other pages/access limits | Classify profile/publication/feed/archive/directory links and inaccessible objects. Never imply bulk crawling or bypass access restrictions.                         |
| AI media use              | Text plus managed image/media bytes, MIME/filename/expiry and ownership. Image analysis, templates and repurposing run in the consuming AI.                          |

Preserve all optional source fields too: source/canonical/resolved identity, author ID/handle/avatar, publication, media position/alt/dimensions/duration/artwork, cited selections, warning code/stage/retryability and fallback/preview provenance. The audit’s parity table is the field checklist. Additional public data can be added without inventing missing values.

## 1. Establish ownership and prove acquisition paths

- [ ] Read current root/nested instructions, CONTRIBUTING, platform contract, speech contract and delivery runbook.
- [ ] Inspect current main and dirty state. Claim issue #7 and record owner, exact base SHA, isolated branch/worktree, supported URL types, exclusions and shared files. Follow the repository worktree workflow.
- [ ] Synchronize this refined plan to the assigned issue; do not assume local Markdown updates change GitHub.
- [ ] Recheck source revision and current target contracts; the audit records Save for Later at 04dab650081baed8ae835e2da90c356e2efb1320. No runtime imports from the old checkout.
- [ ] Freeze the QA URL inventory before testing. Preserve all 18 source examples and add missing URL/content classes.
- [ ] Investigate current public video/audio/caption/comment endpoints with real examples. Prove source resolution before making media promises. Keep provider failures separate from parser failures.

**Exit:** record an acquisition matrix for Note, article, chat, comments, image, video and podcast: public source, resolver identity, available fields, access restrictions and byte-delivery evidence. A blocked required feature triggers a concrete escalation; useful independent work can continue.

## 2. Extend the shared contract without breaking YouTube

| Area                    | Required work                                                                                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Content/identity        | Honest Note/article/chat/page types; separate body, language, publication and provider identity. Keep existing video/short/post types and nullable YouTube fields. |
| Author/engagement/links | Provider ID/handle/avatar, reposts and capture time; general links/cited selections beyond video-only relations.                                                   |
| Assets                  | Audio kind, explicit ordered groups/roles/duration, exact provider asset ID and root/related ownership; poster/cover/art separate from original media.             |
| Feature states          | Typed availability, reason, provenance and truncation for text, media, captions, speech and comments; compatibility diagnostics remain useful.                     |
| Comments                | Comment/parent/object IDs, author, body, date/counts/permalink/media references; fetched count, provider total, ordering, cursor, hasMore and truncation.          |
| Large results           | Bounded body/comment/segment reads and managed full text/JSON exports. Keep a small useful extraction summary for AI clients.                                      |

- [ ] Coordinate contracts, registry, service, transports, UI and lockfile changes in the platform PR. Optional additions should preserve existing YouTube payloads; document new enum values.
- [ ] Decide and record schema-version handling if implementation reveals an actual breaking change. Do not block on asking Ali about field names.
- [ ] Keep feature names and status semantics identical across transports. Never hide required data exclusively in debug provider JSON.

**Exit:** representative YouTube and Substack fixtures validate and retain all required fields without fabricated values.

## 3. Implement the provider and shared media paths

- [ ] Add packages/substack with network-free URL identification, canonicalization, bounded fetching, parsers, source resolution and tests.
- [ ] Preserve source identity through shares/redirects. Parse comment targets before stripping fragments. Verify custom publication relationships; arbitrary page canonical tags are insufficient.
- [ ] Validate public DNS/IPs, protocols, ports and each redirect/derived URL. Define separate verified image/media/subtitle origins. Enforce streaming byte limits, deadlines, cancellation and manifest/segment/key validation.
- [ ] Normalize Notes, article/public previews and chat previews with independent partial failures. Preserve explicit zero counts and null missing values.
- [ ] Preserve carousel and mixed-media order; separate cover, inline images, image captions/alt, posters and linked/related media.
- [ ] Implement image access and selected video/podcast download through existing storage/jobs/cleanup. Keep fetch-critical signed sources private and support bounded same-asset refresh.
- [ ] Retain provider identity in asset.source.id while service IDs remain transport-facing. Never accept arbitrary download URLs or caller paths.
- [ ] Extend audio-only download and speech eligibility in registry, ExtractionService and speech/jobs; do not send audio through image acquisition.
- [ ] Prefer exact-asset source captions; otherwise use shared backend speech with existing configuration, budget, concurrency, scratch accounting and duration caps.
- [ ] Keep genuine timing/provenance and independent no_audio/no_speech/unavailable/failed/partial/cancelled outcomes. Untimed text never gains invented timestamps.
- [ ] Preserve root/related transcript ownership and the existing single-root-video compatibility fallback. No implicit speech on unrelated/cited media.
- [ ] Implement public comment acquisition with default 50/page, maximum 100/page and 500 retained/extraction as initial application limits, plus byte/request/time caps. Bind cursors to object/order/extraction; cache within TTL and support cancellation for ongoing work.

**Exit:** fixture-covered provider behavior plus actual image/video/audio delivery for accessible live cases. Any limit change needs evidence; do not raise budgets/capacity incidentally.

## 4. Connect HTTP and MCP through ExtractionService

| Operation                     | Existing surface to reuse                                                                                                                                                                  |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Extract/read                  | POST /api/extractions; GET /api/extractions/:id; extract_media; get_extraction.                                                                                                            |
| Image/file access             | GET /api/assets/:id; read_asset.                                                                                                                                                           |
| Download/poll/cancel          | Existing download routes; download_asset, get_download, cancel_download. Extend for audio.                                                                                                 |
| Transcribe/poll/cancel/export | Existing transcription routes and MCP tools, including get_transcription format options.                                                                                                   |
| Comments                      | Add one shared service operation with proposed GET /api/extractions/:id/comments and get_comments. Add a shared job/status/cancel design if acquisition cannot stay bounded synchronously. |

- [ ] Keep legacy extract_youtube compatible. Update platform capabilities and tool/help/error text only when enabled.
- [ ] Add bounded sections for body, links/media, comments summary and per-asset transcripts. Existing start/limit only handles transcript segments; do not return unbounded articles/comments via all.
- [ ] Return structured data and useful bounded text, service IDs and managed resources. No raw filesystem paths or video/audio base64 in tool results.
- [ ] Make file access/expiry/authentication clear. Verify the actual AI client can retrieve bytes through the deployed authentication method.
- [ ] Test equivalent payload semantics and errors through real HTTP routes and an MCP SDK client, normalizing random IDs/timestamps only. Tool names appearing in a list are insufficient parity evidence.

**Exit:** all required actions work from both transports; no duplicate provider implementation or transport-to-transport calls.

## 5. Adapt the frontend

- [ ] Use platform-aware labels, URL help, JSON filenames and preview selection; preserve YouTube’s existing embed behavior.
- [ ] Display readable body/subtitle, author/publication, counts, citations and access/provenance notices. Render plain text or deliberately sanitized rich text.
- [ ] Provide ordered gallery previews/downloads and appropriate video/audio playback. Fix filters treating every non-video asset as an image.
- [ ] Offer download and caption/speech status/actions for each selected asset, including podcasts and multiple videos.
- [ ] Add expandable/load-more comments with coverage, context, retry and independent errors.
- [ ] Keep extraction usable while downloads, comments or transcription fail or continue in the backend.

**Exit:** browser interaction tests and visual evidence cover Note/gallery, article, video, podcast, comments and partial/access states.

## 6. Run QA and deliver a reviewable result

- [ ] Execute the full linked QA checklist: all collected URLs through HTTP and MCP; fixture/network rejection tests; actual bytes/playability; real AI-client workflows; YouTube regressions.
- [ ] Run npm run check. Record exact revision and dirty state, fixture results and dated live outcomes separately.
- [ ] For each required capability, have a passing live example or an explicitly unresolved blocker. A correctly reported access restriction does not prove that capability works elsewhere.
- [ ] Provide the required protected preview and visual evidence using the current repository delivery skill/runbook. No hosting or notification claims without proof.
- [ ] Deliver one platform PR linked to #7, the evidence manifest and a short human report. Preserve the same PR/preview for revisions. Merge only after maintainer approval.

## Escalation and review format

Only ask Ali to decide a concrete change to access, cost, required coverage or workflow. Show the failing URL, observed behavior, options, recommended choice and consequence. Routine implementation choices stay with the agent.

Final review should fit on one screen: working capabilities, exact passed/partial/blocked/untested totals, important limits, preview/PR/evidence links and three AI-client instructions to try. Technical source detail stays in the audit and QA evidence.

Planning validation: source adapter fixtures previously passed 15/15. This revision changes documentation only; live Substack acceptance remains pending implementation.
