# Retest after latest main — 14 November 2026

PR #45 branch merged current main d481c94 without conflicts, producing 39cddb5. No additional application fixes or deployment. The clean merged source was tested; this evidence was added afterwards.

Read the indexed LinkedIn session (01a1d6f0-2259-7ed2-b81c-cc362d14c4b0) and its committed 197-input matrix at ca9bb7b in the separate linkedin-doesn-t-work worktree. Those fixes are in unmerged [PR #46](https://github.com/alialfredji/media-extractor-tool/pull/46), not current main. They were not imported into this branch. PR #46 fixes LinkedIn alias/URN matching and groups nearby speech fragments for recognition context and fewer provider requests. Earlier results are evidence for that branch, not proof of this branch's behavior.

## New live checks

Re-extracted all 197 historical inputs through current platform adapters with four workers and 60-second per-extraction cancellation. This metadata pass did not acquire media, queue speech, or assert public transport parity. Separate HTTP tests exercised actual automatic transcripts on 12 prior media URLs with two workers; two Substack follow-ups ran sequentially. Credentials stayed server-side, with normal speech budgets. [Per-input metadata](metadata.json), [initial speech outcomes](speech.json), [Substack retries](substack-retry.json).

| Platform  | Historical inputs | Returned extraction data | Representative transcript outcome                                                                                    |
| --------- | ----------------: | -----------------------: | -------------------------------------------------------------------------------------------------------------------- |
| Instagram |                17 |                       16 | Supplied reel and DepcKnMpI7O completed Groq speech in 6.112 and 6.170 seconds                                       |
| LinkedIn  |                19 |                        8 | Direct Gen Furukawa video returned source captions; coffee and historical video shortlinks failed                    |
| Threads   |                19 |                       15 | Zuck post: one no-speech asset, one completed speech job in 4.309 seconds                                            |
| Substack  |                94 |                       91 | Two note acquisitions failed initially; both retry jobs completed speech in 23.622 and 13.844 seconds                |
| X         |                30 |                       15 | SkyFootball completed speech in 2.273 seconds; iiiichigo_chan exceeded the 90-second test deadline and was cancelled |
| TikTok    |                12 |                        7 | Prior butterflymoments sample returned no_speech in 5.374 seconds, matching prior evidence                           |
| YouTube   |                 6 |                        6 | Me at the zoo returned source captions                                                                               |

Total: 158/197 returned data. The previous PR #46 sweep returned 166. Eight former successes failed in this run: four LinkedIn shortlinks and a renamed job (pending PR #46 identity fixes), two Substack HTTP 429s, and X /creator profile availability. The inventory also includes deliberate synthetic and unsupported cases and previously recorded public-access denials. Returned data can be partial metadata; it does not establish a transcript or playable download. Negative timestamp differences for source captions in the raw speech summary are not useful latency measures and are excluded above.

Real Codex CLI rechecked the supplied Instagram reel and coffee shortlink against the merged server. Instagram completed speech with 24 timed segments; LinkedIn returned provider_failed. The CLI Instagram job took 17.625 seconds and extraction 15.08 seconds under concurrent testing, illustrating runtime variation relative to the standalone 6-second runs. [Captured CLI answer](cli-result.txt). No new native screenshot or Desktop claim is made.

Direct acquisition retries on both Substack notes succeeded, as did local speech preparation. Server retries subsequently completed Groq speech. The initial transient failures are preserved; their exact cause was not established. The main-scan Substack 429s were separate metadata requests and do not prove the cause of the speech failures. TikTok no_speech is a detector outcome, not proof of speech recognition quality; no speech-bearing TikTok success is established. One X acquisition deadline remains unresolved. Long-form media and all 197 inputs did not receive a fresh complete transcript/download/decode sweep.

## Review implications

PR #45 is now based on current main. PR #46 remains necessary for the reproduced LinkedIn aliases and for its shared speech context improvement. This retest does not justify claiming flawless cross-platform transcripts. Platform access, provider throttling, slow acquisition and speech accuracy still require explicit outcomes and focused corrections where reproducible. No unrelated source changes were made.

## Automated checks and cleanup

On merged source 39cddb5, npm run check passed: 326 unit/integration tests across 37 files, 43 browser tests, eight preview-notify tests, five egress tests, types, lint, formatting, build and secret scan. This does not include the unmerged PR #46 tests. Temporary key material and the isolated test server were removed after verification. Production was not changed.
