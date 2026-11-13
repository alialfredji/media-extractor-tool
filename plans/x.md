# X integration agent execution plan

**Outcome:** preserve every useful X data point Save for Later can extract, add the current YouTube-style media/speech workflow, and deliver usable content and files through browser, HTTP and MCP. Reply-body acquisition is additional required work. New shared features are allowed where needed.

Status: implemented for review in [PR #35](https://github.com/alialfredji/media-extractor-tool/pull/35), 13 November 2026; [issue #5](https://github.com/alialfredji/media-extractor-tool/issues/5) owns the integration. YouTube and public X posts/profiles are enabled on this branch. Required acceptance remains incomplete; see the [updated review and QA record](../docs/verification/x-review-2026-11-13.md). The requirements below remain the acceptance baseline, subject to the maintainer's public-only access decision.

For Ali: [attention and decision guide](x-decisions.md). For detailed source evidence: [field and URL audit](../docs/x-integration-map.md), pinned to Save for Later revision 04dab650081baed8ae835e2da90c356e2efb1320. This plan replaces the older repeated X/shared-design instructions. Current code and the platform/speech contracts govern implementation.

## 1. Required scope

| Capability                                      | Expected result                                                                                                            |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Post text and metadata                          | Full available text, identity, author/account, language, dates, available engagement values and provenance                 |
| Images and carousels                            | Actual original image bytes, order, dimensions and alt text; mixed images/video remain ordered                             |
| Video and animated GIF                          | Exact selected asset, playable download, preview, available variants, duration and animation identity                      |
| Quotes, parent references and attached Articles | Separate owned content/media, relationships, article body/preview distinction and independent failures                     |
| Profiles, polls, community notes and cards      | All source-exposed fields preserved with readable inspection and structured AI access                                      |
| Captions and transcripts                        | Real exposed captions first; existing shared backend speech for eligible missing-caption videos; exact per-video ownership |
| Comments/replies                                | Body acquisition, owned media, pagination, captured/reported counts and honest coverage; counts alone do not pass          |
| Every X/Twitter URL family                      | Normalize supported aliases; explicit unsupported/unavailable/invalid outcomes for others                                  |
| Browser, HTTP and MCP                           | Same service behavior, structured data, visible images and retrievable media artifacts                                     |
| YouTube                                         | Preserve video, Short, Community, download, speech and legacy MCP behavior                                                 |

Every field in the source audit needs a recorded destination: normalized product field, bounded redacted detail, unavailable, or explicitly truncated. Core text/media/relationship features must be usable without digging through raw JSON. Do not omit fields because the current contract lacks them.

Full extraction of private content, complete timelines, arbitrary external websites, standalone Spaces or standalone Articles is not established by the source. Give explicit outcomes and escalate required coverage gaps; recognition does not mean extraction. Audio-only content needs a bounded additional slice if a required X case needs it. Analysis, template redesign and repurposing remain in consuming AI tools; provide their actual image/video/text inputs here.

## 2. Start and coordinate

1. Read root instructions, CONTRIBUTING.md, README.md, [architecture](../docs/architecture.md), [platform contract](../docs/platform-development.md), [speech contract](../docs/TRANSCRIPTION.md) and the source audit. Read nested instructions only for edited areas and DESIGN.md before UI work.
2. Inspect current main, status and concurrent platform work. Claim issue #5 and record owner, exact base, URL/content scope, owned files, shared changes and limits. Use isolated branch/worktree platform/x and one platform per PR. Follow Orca worktree instructions where applicable.
3. Own packages/x/ and tests. Coordinate contracts, registry, service, UI and dependency/lockfile edits. Preserve concurrent work; no runtime imports from the old checkout.
4. Reuse shared speech and current preview infrastructure. Older directions to build an engine/controller are superseded. Recheck integration and deployment evidence before claiming hosted speech works.

## 3. Work packages and gates

| Step                        | Work                                                                                      | Gate                                                                            |
| --------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| A. Coverage and acquisition | Freeze URL corpus, inventory fields, probe sources and investigate reply-body acquisition | Evidence-backed coverage matrix; concrete access/cost blockers raised early     |
| B. Shared contracts         | Compatible rich content, ownership, coverage and pagination                               | Every source field mapped; YouTube fixtures and clients preserved               |
| C. X adapter                | Strict URL recognition, providers, profiles, mixed media, quotes/Articles and diagnostics | Deterministic parser, URL, security and partial-failure tests pass              |
| D. Media and speech         | Image/video/audio acquisition, variants, refresh, captions and shared speech              | Actual bytes, selected ownership, playback and genuine transcript timing proven |
| E. Transports and UI        | Registry, shared service, HTTP/MCP and current browser                                    | Equivalent fields/actions, usable AI artifacts, independent feature states      |
| F. Replies                  | Proven acquisition, bounded pagination and owned reply media                              | Real bodies and coverage across HTTP/MCP; unavailable remains an open gate      |
| G. Full QA and review       | Entire corpus, regressions, target AI client and protected preview                        | Required evidence passes; omissions visible; maintainer approves merge          |

Investigate F during A. Do not wait until delivery to discover a login/paid dependency. Continue independent work while a concrete blocker is pending.

## 4. Shared contract changes

Extend existing Zod contracts and ExtractionService. Keep fields compatible; assess enum/client compatibility and use explicit migration/versioning where additions cannot remain compatible. Do not create a parallel X schema or MCP server.

| Area             | Required additions                                                                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity/content | Profile/article kinds where needed; author ID/handle, language, extra engagement/profile counts, bounded poll/community-note detail               |
| Media            | Position/group, owning object identity, provider asset identity, animation subtype, per-asset duration/thumbnail association and bounded variants |
| Relationships    | Typed quote, reply-to, article and linked-URL edges; bounded child content and independent state                                                  |
| Coverage         | Feature status/reason/source; captured/reported counts, truncation and cursor where relevant                                                      |
| Retrieval        | Bounded sections/pages for related content, replies and rich detail; initial extraction and all-section responses also bounded                    |

Retain asset.source.id, root/related ownership and per-asset captions. Add enough owning-object identity for multiple quotes/Articles/replies. Missing quote IDs must not reuse root IDs. Neither a root URL nor a sibling index proves selected-media identity.

Leave absent values null/unavailable; do not fabricate YouTube channel IDs. Profiles and Article children must not trigger root-video behavior. Retain provider-specific extras in bounded redacted detail and expose useful structured fields in both transports.

Keep records/jobs/artifacts in their current lifecycle. No database, library/history or publishing service is needed. Expose actionable expired-record/media outcomes and retry/re-extract guidance.

## 5. X adapter and acquisition

- Use platform ID x. Identify/canonicalize without fetching; resolve trusted t.co receipts during extraction. Preserve submitted URL and photo/video selection hints. Classify unsupported families explicitly.
- Implement exact host/path validation, string snowflakes, streamed response bounds, total deadlines, cancellation and redacted raw/error evidence. Validate DNS, redirects and derived media/caption URLs.
- Use audited X syndication and FxTwitter public behavior. Retain third-party configuration/provenance; disabling it prevents its requests. Profiles currently depend on FxTwitter. Test richer/poorer source results, disagreement and returned post IDs.
- Preserve long text, author/account fields, all available counts, polls/notes, ordered photos/video/GIFs and variants, quotes/parents, attached Article blocks/body/preview/cover/media/links, cards and bounded raw evidence. Report partial results and limits.
- Implement adapter image, video, audio and check with X-specific acquisition. Reuse central jobs/artifacts/concurrency/quotas/cancellation/cleanup. Do not add X hosts to YouTube policies to bypass the boundary.
- Retrieve original image bytes separately from thumbnails. Select requested supported video quality and report actual quality. Keep available variants rather than copying the old lowest-bitrate selection.
- Guard yt-dlp fallback and subprocess egress. Verify exact object/media selection; mixed-media/quote indices alone are insufficient. Probe files. Refresh expired sources once with stable-identity reconciliation; never substitute a sibling.
- Parse actual exposed caption tracks where available, with language/provenance and real timing attached to the exact video. Post text/alt text is not subtitles.
- Connect eligible missing-caption root videos to implemented shared speech using current configuration/budgets/disclosure. Probe audio and detect speech; preserve no-audio/no-speech/partial/failed/cancelled states. Text exports need no timing; SRT/VTT requires genuine cues.
- Related media never inherits root captions or automatically invokes root speech. Any requested related transcription must use an explicit supported service policy; coordinate a bounded policy addition if required.
- Register only a working adapter. Report missing dependencies per operation without discarding useful text/images.

## 6. Comments and conversation

The old X adapter supplies reply counts and reply-to edges, not reply bodies. Prove a public reply source or explicitly configured official API route. Check current access, cost, terms and pagination against primary provider information during implementation; this plan establishes no endpoint or entitlement.

Normalize reply ID, parent/root ID, text, author, timestamps, available counts and owned media. Request by extraction ID, bounded page size and service-issued opaque cursor. Bound pages/depth/bytes/time, support cancellation and deduplicate by reply ID. Return ordering/source, captured/reported counts, truncation and continuation. A ranked sample or complete fetched page is not necessarily a complete conversation.

Expose the same service action through HTTP/MCP and browser load-more. Parent/thread expansion is explicit and bounded. Reply media uses the shared asset service without automatic bulk speech. If no source works, show unavailable, keep reply acceptance open and bring Ali a concrete recommendation. Do not silently drop the requirement or introduce logged-in browser cookies.

## 7. AI and browser integration

| Surface                           | Required behavior                                                                                                    |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| extract_media and HTTP extraction | Bounded rich results, independent feature states, discoverable follow-up IDs/actions and automatic speech disclosure |
| get_extraction and HTTP retrieval | Matching sections/pages for text, media, relationships, replies, transcripts and detail                              |
| Asset/download tools and HTTP     | Exact stored asset, actual image bytes/playable artifact, progress/cancel and correct MIME/quality                   |
| Transcription tools and HTTP      | Exact video job, captions versus speech, language, segments, retries/cancel and usable exports                       |
| Reply acquisition                 | Generic service-backed action with matching HTTP/MCP schemas, cursor and coverage                                    |
| extract_youtube                   | Preserve the existing YouTube contract and regressions                                                               |

Update tool descriptions/capabilities only for working behavior. Provider content is untrusted data. Do not expose raw server paths or accept caller-supplied acquisition URLs. Images must be visible to the AI through bounded image content or an actually usable client retrieval path; a JSON URL alone is insufficient. Large outputs use pages/resource links retrievable through protected authentication.

Preserve paste → inspect → copy/download in the existing React app. Add readable rich fields, ordered mixed gallery, separate quotes/Articles, replies load-more and per-video playback/download/transcript controls. Never pass X URLs to a YouTube iframe. Include copy, retry/cancel and text/SRT/VTT export where applicable. One failure must not hide other extracted content.

## 8. Freeze the full link corpus

Create a versioned implementation manifest, suggested packages/x/test-data/live-links.json. Union every user-supplied X link, Save for Later docs/links.md, its Twitter live script/tests, audit examples, target examples and later review links. Preserve original URL, canonical identity, expected features and expected negative outcomes. Never remove a failed example to improve pass totals.

Starting historical inputs, each retained as a test case even when normalization duplicates another:

| URL                                                          | Starting expectation                               |
| ------------------------------------------------------------ | -------------------------------------------------- |
| https://x.com/DarkFactorr/status/2097758520313544818?s=20    | Post/video/quote                                   |
| https://x.com/iiiichigo_chan/status/2097752959526330501?s=20 | Reinspect content/media                            |
| https://x.com/SkyFootball/status/2097798508476555343?s=20    | Reinspect content/media                            |
| https://x.com/KnotsOfSol/status/2097815313454973233?s=20     | Historical unavailable example; retain and recheck |
| https://x.com/BarackObama/status/2086830104500474343?s=20    | Reinspect post/relationships                       |
| https://x.com/BarackObama/status/2086830099408519195         | Reinspect post/relationships                       |
| https://x.com/NASA/status/2098078917751951729                | Two-image gallery                                  |
| https://x.com/BarackObama                                    | Profile                                            |
| https://x.com/0xCodez/status/2092647745802617186             | Attached native Article                            |
| https://x.com/DarkFactorr/status/2097758520313544818/video/1 | Suffix selection/full manifest                     |

Refresh availability and expectations during implementation. Add live cases for uncovered supported features: long text, mixed carousel, multiple videos, animated GIF, poll/note when available, nested/unavailable quote, missing-caption speech, no-audio/no-speech and reply pagination. Add mobile/Twitter/mirror/statuses/i-web aliases, real t.co, direct Article, Space and unsupported pages.

Hard-to-find states need deterministic fixtures; missing live coverage is unverified, never fabricated. “All links” means every collected example, not proof that every possible X object is publicly accessible.

## 9. Mandatory QA

| Layer                | Required evidence                                                                                                                                                       |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fixtures             | Every field/alias, missing values, order/ownership, partial/preview content, fallback/disagreement, bounds/truncation and redaction                                     |
| Security/lifecycle   | Malformed/lookalike/private-network URLs, credentials/ports, unsafe redirects/CDNs/captions, file containment, expiry, limits, cancellation and cleanup                 |
| Every corpus URL     | Actual HTTP and MCP extraction plus section retrieval; exercise applicable features and record expected-negative outcomes                                               |
| Parity               | Compare schema/fields/order/coverage/errors; read the same extraction ID across transports to avoid misleading live count/timestamp differences                         |
| Actual media         | Retrieve/decode images; retrieve/probe/play selected videos; compare HTTP/MCP artifacts, MIME/dimensions/ownership and actual quality; distinguish originals/thumbnails |
| Captions/speech      | Caption-first/fresh speech, root/related/multi-video ownership, real language/timing, no-audio/no-speech, partial/cancel and text/timed exports                         |
| Replies              | Real bodies, parent/root/media ownership, deduplication, continuation, ranking/coverage and truncation; count-only/unavailable is incomplete                            |
| Browser              | Desktop/phone text copy, gallery order, playback/download, independent jobs/errors, replies and transcripts; visual evidence                                            |
| Target AI/MCP client | Genuinely read text, see images, retrieve usable video/exports and follow pagination through protected auth                                                             |
| YouTube regressions  | Video, Short, Community image/carousel, legacy MCP, download and shared speech; required repository checks                                                              |

Run npm run check for code changes. Keep automated/fixture, live provider, target-client and browser evidence separate. SDK-only tests do not prove the user's actual AI client can retrieve artifacts. Changing live fields need not be byte-identical; semantics, order, ownership and retrieved artifact bytes must match.

Create a QA record, suggested docs/verification/x-<date>.md: revision/dirty status, environment/time, source/configuration, corpus totals, per-link/per-feature/per-transport pass/fail/blocked/unverified and redacted command/artifact evidence. Keep secrets and protected capability URLs out of public logs. Classify failures as expected unsupported content, provider failure, product defect or missing access, with retry/remaining acceptance.

The audit's four successful source metadata probes do not count as current target HTTP/MCP/media/speech/reply acceptance. Comments remain incomplete until bodies are proven or Ali explicitly accepts a scope revision.

## 10. Defaults and trade-offs

| Choice             | Agent default and consequence                                                                                              |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Public providers   | Preserve public-only behavior and configurable FxTwitter; third-party availability/privacy dependence remains visible      |
| Reply completeness | Bounded pagination avoids unlimited crawling; restrictions/ranking may limit coverage, which must be reported              |
| Quality            | Preserve originals/variants; larger files take more time/storage, so retain existing limits and report actual selection    |
| Speech             | Existing caption-first/cloud fallback can upload audio and spend configured budget; do not change provider/limits silently |
| Rich fields        | Typed core fields aid AI; bounded redacted detail preserves extras without an unbounded raw dump                           |
| Long jobs/outputs  | IDs/polling/pages keep extraction responsive; clients must follow up before expiry                                         |
| Other URL families | Honest unsupported outcomes until a new resolver and its acceptance cases are proven                                       |

Use engineering judgment within these defaults. Escalate only a concrete access/cost/current-behavior change or required coverage reduction. Show failed cases, options, recommendation, impact and remaining blockers; continue independent work. No new subscription, login/session scraping, budget increase or silent scope reduction is authorized.

## 11. Delivery and review

- Follow the [delivery skill](../.agents/skills/media-extractor-review/SKILL.md) and [current preview runbook](../docs/previews.md). Keep one PR/worktree and the same protected preview for revisions; retain current preview capacity limits.
- Before product review provide a working isolated preview, revision/dirty status, mode/expiry and verified protection/artifact access. Verify authorized notifications separately. Creating a PR does not start hosting.
- Keep the PR concise: issue, resulting behavior, material limits, QA record and 3–5 review examples. Refresh the same preview after revisions and rerun affected checks.
- Ali receives only **passed / failed / decision needed**, with five AI prompts: “Extract the full post text”; “Show every original carousel image in order”; “Download video 2”; “Give me the transcript for that exact video”; “Get the next page of replies and state coverage.” Supply matching examples.
- Completion requires all required parity/data/media/speech/reply checks, or an explicitly accepted scope revision. Mark blocked/unverified features honestly. Await maintainer approval before merge; no automatic promotion.
