# Substack review and QA

[PR #33](https://github.com/alialfredji/media-extractor-tool/pull/33), issue #7. Owner @alialfredji / Codex. Base main 3fbc331a8438a06718b2d913b82f37e1b10c6e58; initial checked implementation ed2033d, 13 November 2026. Evidence-only commits may follow. The four handoff files were copied from the original checkout; its other edits, environment and dependencies stayed untouched. The destination had no working edits; its committed plan was older.

## Working public paths

Notes, ordered galleries, citations, article body/subtitle/links, podcast/video files, source captions, partial public comments/replies, reader/open shares and independently verified custom domains. Numeric chats expose public metadata and explicit reply limits. Profiles/publication directories/archives receive scope classification without crawling.

HTTP and MCP share ExtractionService, stored identities, downloads, reservations, cleanup and speech. Audio is a real asset kind. Optional version-1 fields add publication/author identity, body/links/features, roles/order/duration, comment targets and diagnostic issues. Existing required YouTube fields remain valid. Substack acquisition URLs stay private; managed resources give MIME, size, filename, expiry and authentication method.

The supplied [substack-api reference](https://github.com/alialfredji/substack-api/tree/3c631b6245735e2a61221d3fd33da6a2d04b7cc4) revealed useful public profile/reply routes. A custom page supplies candidate handles only; Substack public profile data must independently match its exact domain and publication. Canonical tags alone cannot grant trust. No authenticated Substack session or access bypass was added. The existing Groq speech configuration was subsequently authorized for live QA.

## Evidence

- [Live HTTP/MCP manifest](live.json): all 18 original links plus additional classes, separately recorded YouTube regressions, actual file sizes/hashes and per-transport outcomes. A metadata pass does not prove every action.
- [Protected MCP client proof](protected-client.json): anonymous API/MCP/artifact denial, authenticated tool calls, third carousel image delivered inline, selected video bytes fetched through its returned protected resource, and 940 genuine source-caption segments. The root's HTTP-200 access bootstrap does not expose the application.
- The assistant decoded and visually inspected that third image: a blue Durex folding-wallet layout, 1170 × 1440. This is actual reference-content consumption through an MCP SDK bridge; native target-client installation remains untested.
- Actual decoded images, seven distinct ordered carousel files, two distinct playable Note videos and podcast audio have retrieval hashes. FFprobe validates streams before accepting media.
- [Live desktop](gallery-desktop-light.png), [phone light](gallery-phone-light.png), [phone dark](gallery-phone-dark.png); [phone media/comment fixture](media-fixture-375.png), [desktop fixture](media-fixture-1440.png). Fixture screenshots are not provider proof.
- [320px media fixture](media-fixture-320.png) verifies native audio fits and loads alongside mixed media; fixtures are separate from provider evidence.
- [Check and delivery summary](delivery.json). Reproduce with scripts/qa-substack.ts and scripts/qa-substack-preview.ts. The latter reads a private-link file; never pass or print a grant. Use an isolated PLAYWRIGHT_PORT for npm run check.

## Limits and open acceptance gates

The maintainer authorized merging after review. Remaining coverage/client limits stay documented. Live captionless speech is now verified: S05 through HTTP and S06 through MCP both completed using Groq whisper-large-v3-turbo, with nine timed segments each. Authenticated VTT exports succeeded and anonymous requests returned 401. The maintainer explicitly authorized copying Instagram’s ignored .env.local; the key is never recorded, and its existing $1 daily budget and 3,600-second duration cap were preserved. See [speech evidence](speech-live.json). Source captions work independently. To complete native AI-client acceptance, connect the target client to the protected origin's /mcp using the privately delivered Bearer grant and run the prompts below. Resource fetches need the same authentication. SDK proof does not establish another client's resource handler.

Group-chat syntax is fixture-covered; a genuine public group-thread example is still missing. Numeric-chat replies, deleted/private examples, source expiry and all cancellation/TTL variants lack fresh provider proof; shared lifecycle/safety fixtures cover underlying controls. Public comments are always partial: at most five upstream pages, 500 retained, 50 default/100 maximum per read, deduplication and parent/target context. Provider counts never establish completeness.

Default Substack HTTP/MCP replies are bounded summaries (4,000 body characters, 10 media assets, five links and 10 caption segments), with totals/truncation, section paging and explicit full reads. Retained text/JSON and VTT/SRT exports use authenticated resources. The protected article summary was 19,473 bytes while its retained body was 41,296 characters and timed export contained 940 segments. YouTube defaults remain unchanged.

Body text is capped at 100,000 characters, images/attachments at 50, links at 100, captions at 1M characters/20,000 segments; truncation/preview notices remain visible. Retained body text and sanitized extraction JSON can be prepared as managed document assets, within existing job/storage/expiry limits. Text beyond the configured cap remains explicitly truncated. Exhaustive historical edge-shape parity remains a coverage gap. Paid-preview full-episode captions are withheld without proof of preview timing. Only provider MP4 source acquisition is claimed, not HLS fallback. Live YouTube results are separate from green regression fixtures.

## Review and autonomous decisions

Author self-review escalated URL/DNS/redirect, selected-source, process/file, cancellation and compatibility boundaries; no independent reviewer was used. QA fixes include YouTube-only validation, audio treated as images, binary podcast MIME rejection, guessed S3 paths, custom-domain proof and shared test-server collisions. Substack uses Best: the highest public MP4 rendition within the existing byte cap, preserving provider authorization. The UI does not offer unsupported quality choices. Budgets and capacities were not raised.

The existing notifier first targeted the legacy DM. That preview was stopped and its grant revoked; a worktree-specific config now pins delivery to slack:C0CGY0A8DV3. Final serving and receipt evidence are recorded separately. The preview is mutable dev mode. Human access/acceptance has not been assumed. The maintainer authorized merge on 13 November 2026. Remaining acceptance gaps stay documented; they have not been relabeled as passed.

## Three client prompts

1. Extract https://learngrowmonetize.substack.com/p/39-substack-creators-best-advice and give me available body and links. Expect separate title/subtitle/body and bounded reads.
2. Get the images from https://substack.com/@marketersnotes/note/c-333837840 in order; show the third as a reference. Expect seven assets and actual third-image bytes.
3. Get https://dwarkesh.substack.com/p/robert-caro as playable podcast audio with its transcript. Expect a managed audio job/resource and correctly bound source captions with real timing; configured limits remain visible.

## Final recheck notes

The bulk run encountered HTTP 429. Bounded rechecks after cooldown recovered every rate-limited inventory case. Original outcomes remain in live.json under priorOutcomes; latest Substack totals are 18 passed / 8 partial / 0 blocked / 0 failed / 0 untested through each transport (26 URLs each). This does not count missing live classes as passed. YouTube metadata is partial for all three video/Short/Community regressions per transport; acquisition/speech reliability is not established by those records.

The current protected bridge additionally retrieved the public Dwarkesh podcast audio (58,715,471 bytes) together with its 940 source-caption segments, and an authenticated managed JSON export was decoded successfully. See auth-current.json for targeted rechecks and client-harness.txt for the executed bridge harness snapshot; copy it into .task-evidence/ as a .ts file to rerun with PREVIEW_PRIVATE_LINK_FILE. Native target-client installation remains untested.

## Automated validation

`npm run check` completed on the checked product revision with Node 24.20.0 / npm 11.20.0 and isolated browser port 59133: typecheck, lint, formatting, 155 unit/integration tests (18 files), eight notification tests, three egress tests, production build, 23 browser tests and secret scan passed. Browser download fixtures emitted expected absent-backend proxy diagnostics while their assertions passed; live file retrieval is established separately. The build retains its existing large-chunk advisory. The existing approved Groq service was used for bounded live QA; budget and duration limits were preserved.

The larger S10 article video has public authorized high/medium/low renditions (849,033,631 / 220,214,026 / 101,598,464 bytes observed by bounded range metadata). The provider selects medium within 512 MiB, but two live acquisition attempts timed out under existing transport limits. [Failure evidence](large-video.json) is retained; this video download is partial, not passed. No timeout/byte budget was raised. The earlier expanded bridge run was partial because this extra case failed. The current core bridge passes using public gateway URLs; S10 remains a separate partial acquisition case.

## Speech follow-up and resource-link correction

Live speech QA exposed MCP resources pointing at loopback in the local protected preview. Earlier media bytes were real, but those loopback fetches did not prove external-client resource retrieval. The configured HTTPS gateway hostname now supplies resource origins without changing loopback binding, host checks or forwarded-header policy. Unit/SDK tests cover this origin, and the current protected-client harness rejects non-preview origins and checks anonymous denial before fetching authenticated audio, video and timed captions. Historical evidence retains its original revision; current evidence supersedes its remote-resource claim.

The first speech harness checked a nonexistent segment.end field; validation was corrected to the contract’s start/duration. The same initial jobs were complete; final live QA after the gateway fix separately passed both Notes and their protected VTT exports. Native target-client installation remains untested.

## Main integration

Current main added Instagram, LinkedIn, Threads, X and TikTok while this PR was under review. The merge preserves their adapters, contracts, document/comment/context sections, UI and tests alongside Substack. See [merge validation](merge-ready.md) for the combined check and refreshed visual evidence. Historical provider proofs above retain their original revisions and are separate from this regression check.
