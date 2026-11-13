# Threads — Save for Later parity revision

13 November 2026. Continues issue #4 and the same draft PR #30. This supersedes the [initial partial verification](threads.md). No merge.

## What was missed and corrected

The earlier port omitted Save for Later's `Accept: text/html` request header, missing-reply retry, structured embed fallback, and structured-first parsing. Header isolation showed that Accept alone returns structured post data; the default request returns a shell. Consent cookies alone did not fix that. The final extractor sends **no cookies**, uses no account, and never executes provider scripts.

Current public reply connections also nest posts under `direct_replies.edges[].node.posts.edges[]`. Both the historical reference parser and the initial port missed that shape. It is now supported alongside flat modern connections and legacy `thread_items`. Recommendations remain excluded. A real connection is retained as a small sanitized replay fixture, with tokens and media URLs removed.

Reference: Save for Later commit `04dab650081baed8ae835e2da90c356e2efb1320`, specifically its Threads adapter, test suite, link inventory and test script. The reference is used only by an optional QA comparison script; production has no dependency on that checkout.

## Capability audit

| Save for Later extraction capability                                        | Implemented behavior / verification                                                                                                                                                                                                                         |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Post, embed, share, profile, .com/.net/mobile, trackers/hash                | Canonical identity plus submitted/resolved URL. Live mobile/handle-less and embed variants return the same post with 10 conversation items.                                                                                                                 |
| Topic/feed/page metadata                                                    | Strict classification, no enumeration. Fixtures cover recognition. Tested topic/following pages were not publicly available; no success is claimed.                                                                                                         |
| Complete available body, fragments, language, date, author and provider IDs | Structured-first extraction; OG and identity-checked JSON-LD fallback. Missing fields remain null. Root provider ID and reply identity are retained.                                                                                                        |
| Likes, views, direct replies, reposts, quotes; profile followers/bio links  | Numeric zero preserved. Root/reply metadata and profile fields normalized. Browser exposes counts; JSON retains full fields.                                                                                                                                |
| Ordered images, video, audio and previews                                   | Root/quote/reply ownership, source media IDs, positions and service IDs. Video thumbnails are linked to videos and are not original carousel items.                                                                                                         |
| Usable media                                                                | Every original item in the nine-item live carousel retrieved through public MCP: seven real images, two different fully decoded MP4s. Selected MP4/MP3/Ogg/WAV audio has actual acquisition/decoding fixture proof and real HTTP/MCP WAV delivery.          |
| Source transcripts/captions                                                 | Text-only and genuinely timed segments, exact per-asset ownership, post-scoped transcript when ambiguous. Related-post SEO text is retained as unassigned, never silently attached to root media. Fixtures cover missing/invalid timing and multiple media. |
| Quotes/reposts/link previews                                                | Root and reply relations, separate ownership, link description, actionable nested media and context references. External articles are not fetched. Fixtures cover quote/repost media; real linked-page context recovered.                                   |
| Public conversation                                                         | Bounded root-connected legacy/current connections; author continuations, pinned replies, observed parents/context, deduplication and order. Reply author/ID/date/counts/language/media/transcript and relationship evidence retained.                       |
| Snapshot coverage                                                           | State always partial for observed public collections, captured versus reported totals, truncation and reason. No authenticated pagination or guarantee of all comments.                                                                                     |
| Retry/fallback/failures                                                     | One missing-reply retry; exact-post embed fallback after primary failure, including share resolution. Wrong identities reject. Cancellation, total bytes/deadline and independent feature failures covered.                                                 |
| Sanitized evidence                                                          | Capture source/counters/flags, no raw session/auth/script blobs. A small inert parse5 dependency handles embed HTML without executing it.                                                                                                                   |
| Shared backend speech                                                       | Existing caption-first, bounded root policy and budgets preserved. Related captions readable; related generated speech requires its own extraction. No cloud speech enabled for QA.                                                                         |
| Browser / HTTP / MCP                                                        | Paged conversation parity checked through the public protected tunnel. Browser has per-reply text copy, metadata and owned media controls; root and related content are separate. Image bytes and selected artifacts remain usable by clients.              |

Native Save for Later note persistence, share receipts, sync and mobile UI are outside this extractor's purpose. They are not new runtime dependencies or promised features.

## Fresh live evidence

- [Same-response reference comparison](threads-parity-live.json): both parsers receive identical HTML. The image post yields 1 item with the reference and 11 with this parser; video 0 versus 10; text-only 0 versus 8. This is current source-shape evidence, not a claim about historical results.
- [URL variants](threads-url-variants-live.json): mobile/.net/handle-less and embed variants resolve to the video post, each with 10 captured conversation items. An additional mixed carousel captures 13 conversation items versus 599 reported direct replies.
- [Public MCP/HTTP proof](threads-client-parity-live.json): 11 captured items versus 36 reported, page parity true, every nested asset reference registered. JPEG inline/HTTP hashes match; selected 3.07 MB video fully decoded. Anonymous API/artifact requests return 401. Legacy extract_youtube rejects Threads.
- [Unavailable-source and cancellation proof](threads-negative-live.json): HTTP returns 404/content_unavailable, MCP returns a tool error, and an explicitly cancelled queued download has no file asset.
- [Nine carousel selections](threads-carousel-live.json): seven WebP images decoded with dimensions; videos at positions 5 and 8 have distinct hashes and pass full FFmpeg decode. Original media order is preserved; thumbnails excluded from the nine originals.
- [Desktop comments](threads/comments-desktop-live.png), [390px dark comments](threads/comments-mobile-live.png): real public extraction, expanded snapshot, author/date/counts/copy/source actions. No horizontal overflow observed. Browser fixtures separately cover reply image/audio controls.

[Latest cookie-free inventory](threads-live-parity.json): six of eight original URLs extract. The two unavailable URLs refer to the same post: `share/EsGSm5HIk` resolves to `@audienceassetlab/post/DdFIUQ1Act4`; its public path redirects to login and its embed says **Thread not available**. Both now receive a useful content-unavailable error. This is not a parser success or a promise that private/deleted content can be recovered.

## Checks, source and preview

The final full npm run check passed: **174 tests in 22 files, 23 browser tests, 8 notification checks, 4 egress checks**, typecheck, lint, formatting, build and secret scan. Node 24.20.0 / npm 11.20.0. Dedicated browser port: 59470. Source HEAD and clean preview refresh are recorded in the PR handoff. The final design review used the global and project DESIGN.md references; redundant provider-ID captions were removed from reply media while IDs remain available in JSON. Earlier checks caught and corrected a cancellation-test race, an incorrect copy-button test label, and a real audio service branch that still routed audio through the image decoder. The new transport regression checks actual audio bytes and a usable `.wav` download filename.

The same protected mutable dev preview is retained. Refresh delivery uses `slack:C0CGY0A8DV3`; no grants are published in this record or the PR. Initial revision refresh receipt: `1794578085.390799`. Final clean source/receipt/expiry are recorded in the PR handoff. Screenshots and live records were captured from the working revision before commit; refresh clears ephemeral extraction IDs.

## Remaining live acceptance limits

- Public collections are snapshots, not complete authenticated comment histories. Private/deleted/unavailable posts cannot be guaranteed by an anonymous extractor.
- No suitable current public audio-only, quoted-media or timed-caption sample was found in the original inventory or additional searches. Those paths have deterministic fixture/actual-byte tests; their live-provider acceptance remains open. No fabricated live pass.
- Generated hosted speech was not enabled. Its existing fixture regressions pass; no new paid processing was authorized.
- Actual public SDK/MCP transport and current-assistant image inspection passed. A separately configured external ChatGPT/Claude MCP client remains unverified.

## Review

1. https://www.threads.com/share/FHnK37wq5/ — expand Public conversation: 11 captured items, author/date/counts and copy actions; image preview/download works.
2. https://www.threads.com/@jpbuilds.dev/post/DdDd_qmDChI — 10 conversation items and playable selected video; missing captions explicit.
3. https://www.threads.com/@zuck/post/Ddt7cL5EfUG — nine ordered original media items, seven images and two videos; each selected item is independently usable.
