# Instagram integration QA

Execution companion to [the agent plan](../plans/instagram.md). This is a required test specification, not completed test evidence.

## Confirmed scope

No comment/reply collection, pagination or UI. Numeric exposed comment counts remain metadata. Anonymous public access only: blocked/login/challenge input returns a clear safe error in HTTP/MCP and the app. No provider escalation or bypass. Verify no comment collection or comments UI was added. Test this error path explicitly; do not require blocked links to become extractable.

## Test manifest and evidence

Before implementation, create a tracked, sanitized fixture/live manifest. Give each case a stable ID, URL family, candidate URL, expected feature coverage and required assertions. Add every Instagram link supplied by the maintainer or found in the source runbook. Keep sensitive submitted URLs and signed media URLs out of committed evidence.

For each run record revision/dirty state, environment, time, fixture or live, case ID, transport, outcome, feature counts, artifact properties and failure reason. Use **pass, fail, blocked, not run**. An honest unavailable response can pass an error-handling case; it cannot pass a positive extraction case. Never mark an entire link successful merely because its title was extracted.

## Existing live candidates

Historical source examples; recheck availability and content type before treating these expectations as current facts. Test each through HTTP and MCP, and include it in browser inspection.

| ID   | Candidate                                   | Intended coverage                                            |
| ---- | ------------------------------------------- | ------------------------------------------------------------ |
| IG01 | https://www.instagram.com/reel/DdCYVC5Bjca/ | Reel, caption, original video, audio/transcript              |
| IG02 | https://www.instagram.com/p/Dc8Fq8OElf3/    | Image carousel, ordering, every original image               |
| IG03 | https://www.instagram.com/p/DcnChHjqVxl/    | Single original image and metadata                           |
| IG04 | https://www.instagram.com/p/DaMjBWeqGuV/    | Video under post URL, correct media kind                     |
| IG05 | https://www.instagram.com/zuck/             | Profile identity, biography, exposed followers/external link |
| IG06 | https://www.instagram.com/_u/zuck/          | Profile share redirect and canonical identity                |
| IG07 | https://www.instagram.com/tv/DaMjBWeqGuV/   | Legacy video route, equivalent underlying item               |

If a candidate disappears, keep its result and add a replacement to prove positive coverage. Do not replace failed results with fixtures or silently remove the case.

## Expanded cases

Use deterministic fixtures for all applicable rows. Obtain real public examples for positive feature claims before product review; synthetic tests alone do not establish provider support.

| Cases                                                                                          | Assertions                                                                                                                        |
| ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Account-prefixed paths, plural `/reels/`, mobile/short hosts, tracking, fragments, `img_index` | Same identity; original submission retained; valid selected index without losing full carousel                                    |
| Content share redirects and `ig.me`                                                            | Safe content/profile resolution or accurate messaging/unsupported result; bounded redirects                                       |
| Mixed carousel: image, video A, image, video B                                                 | Original positions and provider IDs; select/download/transcribe B without returning A; posters do not shift positions             |
| Partial carousel, duplicate URLs, recommendation nodes                                         | No unrelated media; deterministic identities/order; missing-slide warning and coverage                                            |
| Public written caption and spoken transcript differ                                            | Both retained separately; no replacement or cross-slide transcript reuse                                                          |
| Source transcript with timing; text-only; ambiguous carousel ownership                         | Real timings only; text copy works; ambiguous text never assigned to every video                                                  |
| Missing captions, configured backend ASR, no audio, no speech, provider failure                | Correct independent states, language/provenance, retry/cancel; usable metadata retained                                           |
| Story/highlight/live/audio/tag/location/channel                                                | Classification and public context/error for each; media acquisition marked verified only with real proof                          |
| Private/deleted/login/challenge/expired content, 403/429/timeouts                              | Truthful reason; login metadata never masquerades as extracted content; no hidden retries/access bypass                           |
| Expired CDN URL, interrupted transfer, missing selected item                                   | Bounded same-item refresh; no sibling substitution; cleanup/cancel and accurate job state                                         |
| Missing fields/zero counts, hostile text/provider records                                      | Null versus zero preserved; safe rendering; sanitized bounded evidence and explicit truncation                                    |
| Unsafe input, redirect, media and subtitle destinations                                        | Credentials, deceptive hosts, private DNS/IPs and custom ports rejected; DNS/redirect revalidation and subprocess egress enforced |
| Limits and retention                                                                           | Byte/time/output/queue/cost caps, file containment, expired IDs, cleanup and cross-extraction asset mismatch rejection            |

## HTTP and MCP parity

- [ ] Run every positive live manifest case through `POST /api/extractions` and `extract_media`. Compare canonical/provider identity, available fields, original media order and transcript ownership; ignore generated IDs/times. If live provider responses differ, preserve both snapshots and explain the difference.
- [ ] Use deterministic service fixtures for exact transport parity, including partial errors. Test full output plus paginated text/assets/relations/provider sections added by this slice. Bounded initial output must disclose omitted data and how to retrieve it.
- [ ] HTTP: download every image; prepare selected video with `/api/downloads`, poll and retrieve the completed artifact. Probe files rather than trusting extensions or job status.
- [ ] MCP: `read_asset` returns actual small-image content; larger images/prepared videos yield usable resource links. `download_asset` → `get_download` → `read_asset(fileAssetId)` yields the selected original bytes. Test inline and resource-link paths, cancellation and expiry.
- [ ] Confirm content type, nonempty bytes, image decoding/dimensions, playable video/audio and exact slide identity. Compare checksums where both paths retrieve the same rendition; re-encoded output needs identity/probe evidence instead.
- [ ] Per-video caption/ASR jobs work through HTTP and `transcribe_media`/`get_transcription`; test fresh/retry, partial states and cancellation. Text export works; timed exports reject missing genuine timing.
- [ ] Test a real target MCP client, not only a server test harness. Protected artifact retrieval includes required authorization and works outside the server filesystem. Record client/tool versions and a redacted transcript.

## AI user journeys

1. **Image template:** ask the client to extract IG02, list the slides, retrieve a selected original image and make it available to the consuming image tool. Record the exact slide and retrieved bytes/local file or supported URL. Model-visible inline content alone is not proof that a downstream editor received the image. A disposable edit may be tested if that tool and generation authorization are available; record any downstream limitation separately.
2. **Video and speech:** ask for video B from a mixed carousel and its transcript. Verify the file and speech belong to B; poll jobs to terminal state without requiring an open app. A missing transcript must remain explicit.

If a downstream image tool cannot accept the artifact, identify whether the failure is extraction, authorization, client retrieval or editor input compatibility. Do not require Media Extractor to implement image generation to pass extraction QA.

## Browser, regressions and release

- [ ] Browser: all seven original links, full mixed carousel, access errors, per-video speech, download/copy/export, null fields and partial errors. Confirm selected index, safe native playback, keyboard usability, mobile layout and no Instagram URL sent to a YouTube embed. Capture revision-labelled visual evidence.
- [ ] Preserve YouTube video, Short and Community image/carousel behavior, captions/speech, downloads and legacy `extract_youtube`; test enabled-platform validation and registry dispatch.
- [ ] Run `npm run check` after code changes and record the result. Source Save for Later fixture results are separate supporting evidence.
- [ ] Produce a feature scorecard with each required capability verified/partial/blocked, live manifest outcomes for both transports, actual-byte/media proof, client/browser evidence, costs/limits and concrete remaining blockers.
- [ ] Complete repository review/preview delivery. No release-ready claim with a failed required positive feature proof, unproven required client delivery or a silently dropped capability. Publicly blocked inputs are expected error-path cases: record them, prove error parity and add accessible examples for positive media proof. If no accessible example exists, report live verification blocked; do not add paid/authenticated access. Merge only after maintainer approval.
