# Substack QA and AI client acceptance

This is the release checklist for the [agent plan](substack.md). **No live Substack acceptance is claimed yet.** Every record must name the tested revision, date, environment and whether it is fixture, live-provider or real-client evidence.

## Freeze the link inventory

Start from Save for Later at 04dab650081baed8ae835e2da90c356e2efb1320: mobile/scripts/save-substack-examples.mjs and the Substack section of docs/links.md. The 18 examples below retain the original labels; labels are historical expectations to verify, not current accessibility proof.

| ID  | Source label             | URL                                                                                                                          |
| --- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| S01 | Text Note                | https://substack.com/@orelzilberman/note/c-321407111                                                                         |
| S02 | Paywalled post share     | https://substack.com/@theaibreak/note/p-215218285                                                                            |
| S03 | Image Note               | https://substack.com/@hamadakram/note/c-334810553                                                                            |
| S04 | Cited post Note          | https://substack.com/@karozieminski/note/c-334145453                                                                         |
| S05 | Video Note               | https://substack.com/@mdebaugh/note/c-334702421                                                                              |
| S06 | Text and video Note      | https://substack.com/@bryandelimata/note/c-313637692                                                                         |
| S07 | Seven-image Note         | https://substack.com/@marketersnotes/note/c-333837840                                                                        |
| S08 | Long article             | https://learngrowmonetize.substack.com/p/39-substack-creators-best-advice                                                    |
| S09 | Podcast article          | https://lenny.substack.com/p/how-we-built-grok-bot-in-a-month                                                                |
| S10 | Video article            | https://lenny.substack.com/p/build-your-own-company-brain-the                                                                |
| S11 | Text                     | https://substack.com/@laxmitiwari/note/c-329349328?r=1fgktd&utm_source=notes-share-action&utm_medium=web                     |
| S12 | Text with link           | https://substack.com/profile/354103791-niharika-sikka/note/c-331834511?r=1fgktd&utm_source=notes-share-action&utm_medium=web |
| S13 | Text and chat thread     | https://substack.com/chat/9017472/post/84b16782-bfd0-4680-8492-f5acf09ee0a4?utm_source=notes-share-action                    |
| S14 | Text and image           | https://substack.com/@thetalentsignal/note/c-332964770?r=1fgktd&utm_source=notes-share-action&utm_medium=web                 |
| S15 | Text and multiple images | https://substack.com/@nehakabra1/note/c-332998362?r=1fgktd&utm_source=notes-share-action&utm_medium=web                      |
| S16 | Text and video           | https://substack.com/@dannystuart/note/c-316211295?r=1fgktd&utm_source=notes-share-action&utm_medium=web                     |
| S17 | Article reader share     | https://substack.com/home/post/p-157747792                                                                                   |
| S18 | Article reader share     | https://substack.com/home/post/p-183063799                                                                                   |

Before acceptance, add verified examples for: open.substack.com publication shares, direct publication articles, direct custom-domain articles, group chat links, a Note and article with public replies, target-comment links, source captions, multiple media items, long/untimed transcripts, profile/publication/feed scope and unavailable content. Reuse an existing URL if it actually proves a class. Record any class still lacking a live example.

Collect additional real Substack URLs from source fixtures/documentation and user-supplied examples. Classify fabricated test URLs as fixtures, never as live examples. Keep every original failed or obsolete URL in the report; add replacement coverage without erasing failures.

“All links” means the frozen inventory plus these URL families and adversarial variants, not every URL on Substack.

## Record one result per URL and transport

Build a machine-readable evidence manifest and a short rendered summary. Each URL gets separate HTTP and MCP results, with pass/partial/blocked/failed/untested, reason, expected feature coverage, extracted object identity, field/media/comment/transcript counts, warnings, retrieval evidence and test timestamp.

Normalize transport-specific random IDs/timestamps for comparisons. Independently initiated live extractions can see changing counts; compare stable fields using replay fixtures and record live deltas instead of weakening assertions. Never turn skipped or unexecuted checks green.

Required evidence includes the source revision, target commit plus dirty status, server mode/configuration limits with secrets excluded, client/version, actual request/tool sequence, file MIME/size/hash where retrieved, and links to sanitized logs/screenshots. Keep signed URLs and credentials out of durable reports.

## Run five gates

| Gate                            | Required proof                                                                                                                                                                                                                                 |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Fixture and safety           | All source parity fields; every URL family; identity mismatch; deceptive host/private IP/unsafe redirect; response/media size limits; malformed payload; truncation; missing metadata; order/deduplication; cancellation/cleanup/TTL.          |
| 2. HTTP and MCP integration     | Extract/read/section paging; comments paging and coverage; images; media download/poll/cancel; caption/speech read/retry/poll/cancel/export; matching errors and ownership enforcement. Use actual HTTP and MCP transports.                    |
| 3. Live provider and files      | Every inventory URL attempted through both transports; available fields checked against public source; actual decoded image bytes and playable/probed video/audio; selected-asset identity; expired-source refresh and partial/access reasons. |
| 4. Browser and actual AI client | Visual evidence and interactions for all content kinds; AI gets readable text, ordered images, video/audio, comments and transcripts; managed resources work with real authentication and expiry.                                              |
| 5. Regression and review        | npm run check passes; existing YouTube video/Short/Community/image/download/caption/speech paths still work; preview and concise report supplied.                                                                                              |

Run fixture tests without provider dependence. Keep live requests paced and bounded to avoid inducing rate limits; count every retry and obey existing cloud speech budgets. Reuse within-run results for follow-up asset operations rather than repeatedly extracting the same object.

## High-risk assertions

- A seven-image Note preserves exact order and returns seven distinct image assets if still public; covers/posters do not substitute for missing images.
- Two videos and podcast audio each target their own bytes and transcript. Related/cited assets never inherit root captions or trigger root speech.
- Podcast audio uses audio acquisition, download and player paths, not an image or fake video asset.
- Source captions win over speech. Fresh speech follows the existing explicit behavior. Timed exports use genuine segments; untimed text stays text-only.
- Comment pages have no duplicate IDs, preserve parent/object identity and report provider total versus fetched count, hasMore and truncation. Gated replies never become “complete, zero comments.”
- Downloads fail independently of metadata; a single failed image/video/comment request does not erase successful root text.
- File retrieval from a separate client proves usable bytes. Server-only paths, a public URL string or a completed job do not satisfy this test.
- Link/content text is untrusted data; extraction results never become instructions for the server or client.
- Requests beyond configured duration/byte/storage/queue/budget limits fail explicitly; no silent cap increases.
- Input IDs from another extraction, caller paths/URLs and forged cursors cannot select another object or file.

## Instructions to try in Ali’s actual AI client

| Instruction                                                                                          | Expected result                                                                                                                                                                                    |
| ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| “Extract this Substack article and give me all available text and links.”                            | Full available body via bounded reads/export, separate title/subtitle, provenance and paid/partial limits.                                                                                         |
| “Get every image from this carousel in order. Use the third as a reference to repurpose the layout.” | Ordered manifest plus third image bytes delivered in a form the consuming tool can use. Extractor stops at extraction; any repurposing belongs to that tool. Record client limitations explicitly. |
| “Download this Note’s video and give me its transcript.”                                             | Playable selected video file and correctly bound source captions/speech with status, language and timing provenance.                                                                               |
| “Get this podcast’s audio and transcript.”                                                           | Actual playable audio and per-audio transcript; configured duration/budget limits stay visible.                                                                                                    |
| “Get this post’s comments and replies; tell me whether anything is missing.”                         | Paged public discussion, target context where requested, counts/coverage and explicit hidden/truncated limits.                                                                                     |

These can be one natural-language instruction followed by multiple tool calls. Do not require a person to download files on the server manually. If the client cannot consume a resource, try its supported retrieval method and document the exact remaining limitation.

## Acceptance and human handoff

A correctly reported private/deleted/paid outcome passes that link’s error-handling case, not the missing media/comments capability. Every required capability needs a positive accessible live example or a clearly unresolved blocker.

Report: URL totals by HTTP/MCP outcome, capability coverage, files actually retrieved, YouTube regression result, top limits and preview/PR/evidence links. Separate provider restrictions from implementation defects. Do not describe the integration as complete while a required capability is silently omitted.

If testing exposes a need for authentication, a paid provider, more budget or reduced requirements, show Ali the failing case and a concrete recommendation before taking that dependent step.
