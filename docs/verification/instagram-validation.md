# Instagram content-type and Codex CLI validation

Live checks on 13 November 2026, on the development Mac and the protected public preview for [PR #34](https://github.com/alialfredji/media-extractor-tool/pull/34). This report supersedes the initial content-type blockers where a later positive result is recorded. Earlier failed attempts remain preserved. Nothing was merged.

## Results

| Type                       | Public sample                                              | Actual delivery                                                                           | Speech outcome                                 | Result |
| -------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------- | ------ |
| Single image               | [DcnChHjqVxl](https://www.instagram.com/p/DcnChHjqVxl/)    | Original JPEG, 1448 × 1931; inline MCP image and protected HTTP bytes                     | Not applicable                                 | Pass   |
| Reel                       | [DfhpCg0Jdba](https://www.instagram.com/reel/DfhpCg0Jdba/) | 3,453,940-byte MP4, 720 × 1280, 112.03 seconds; browser playback                          | Live Groq text and timed segments; TXT/SRT/VTT | Pass   |
| Video under `/p/`          | [DaMjBWeqGuV](https://www.instagram.com/p/DaMjBWeqGuV/)    | Playable MP4, 720 × 1280, 38.17 seconds                                                   | Live speech complete                           | Pass   |
| Image carousel             | [DcgTtl7EdaH](https://www.instagram.com/p/DcgTtl7EdaH/)    | All **20** ordered original images retrieved, decoded and checksummed; up to 3072 × 4096  | Not applicable                                 | Pass   |
| Video carousel             | [BQ0eAlwhDrw](https://www.instagram.com/p/BQ0eAlwhDrw/)    | All **3** distinct videos retrieved/probed; browser and Codex CLI selected slide **2**    | All three correctly report `no_audio`          | Pass   |
| Mixed image/video carousel | [DduKfFmDxsG](https://www.instagram.com/p/DduKfFmDxsG/)    | Original image at position 1 and playable video at position 2; browser selection verified | Video correctly reports `no_speech`            | Pass   |

The HTTP/MCP suite retrieved **28 actual assets** across these six cases. Every prepared artifact was fetched using its protected public HTTP resource URL. Images were decoded with Sharp and videos probed with FFprobe. SHA-256 values, dimensions, byte counts, original positions, provider identities, HTTP/MCP comparison and transcript ownership are recorded in [the detailed manifest](instagram-content-types.json). No signed CDN URL or credential is recorded. Quality is a maximum shorter-edge cap; the video-carousel sample's selected source remains 640 × 640 without upscaling.

## Actual Codex CLI on this Mac

**codex-cli 0.167.2** ran two successful live, noninteractive test sessions with an ephemeral HTTP MCP configuration. The normal Codex configuration was not modified. The test server's tools were explicitly approved for the authorized QA session, and its Bearer grant was supplied through an environment variable. The MCP setup follows [official Codex documentation](https://learn.chatgpt.com/docs/extend/mcp?surface=cli).

Codex itself called `extract_media`, `download_asset`, `get_download`, `read_asset` and transcription tools. It then used a supplied bounded retrieval helper to fetch the returned public resource URLs into its own local QA workspace. The helper restricts the destination to the same protected public origin and reads authorization without printing it. FFprobe inspected the actual files. The original single-image call delivered an inline image payload to Codex; the client also retrieved and inspected local image files.

The client covered all six types, including the requested **last image of the 20-image carousel**, **second video of the three-video carousel**, and **both mixed-carousel items**. Seven local files passed independent byte-count and SHA-256 checks. Selected asset IDs can be traced back to their provider IDs and positions in [the sanitized CLI transcript and file proof](instagram-codex-cli.json). The record includes the actual completed MCP calls, extraction asset maps, completed downloads, delivery modes and terminal transcription states.

Local runtime artifacts are retained under `data/verification/codex-client/artifacts/`; full redacted CLI JSONL logs and verdicts are under `data/verification/codex-client/`. These ignored local files are available on the development Mac, not through GitHub. Server extraction/artifact IDs still expire under normal retention.

## Live browser evidence

All screenshots below show live provider results in the protected preview. [Browser observations](instagram-browser-types.json) record the selected provider identity, requested position, actual native video dimensions, advancing playback time, ready state and media errors. Source text/provider content remains untrusted data throughout.

| View                                  | Screenshot                                           |
| ------------------------------------- | ---------------------------------------------------- |
| Single image, phone/dark              | [Open screenshot](instagram-single-image-phone.png)  |
| Reel and native player, desktop/light | [Open screenshot](instagram-reel-desktop.png)        |
| Reel transcript and timed exports     | [Open screenshot](instagram-reel-transcript.png)     |
| Video post, desktop/light             | [Open screenshot](instagram-video-desktop.png)       |
| Image carousel, slide 1               | [Open screenshot](instagram-carousel-slide-1.png)    |
| Image carousel, slide 10              | [Open screenshot](instagram-carousel-slide-10.png)   |
| Image carousel, slide 20              | [Open screenshot](instagram-carousel-slide-20.png)   |
| Image carousel, phone/dark            | [Open screenshot](instagram-carousel-phone-dark.png) |
| Video carousel, selected slide 2      | [Open screenshot](instagram-carousel-desktop.png)    |
| Mixed carousel, image 1               | [Open screenshot](instagram-mixed-image-desktop.png) |
| Mixed carousel, video 2               | [Open screenshot](instagram-mixed-desktop.png)       |

Every one of the 20 image slides was visited in the browser, with its actual decoded dimensions recorded: [navigation evidence](instagram-carousel-browser.json). The user-facing flow uses one active slide, previous/next and an accessible slide selector. It honors the submitted image index and uses the selected video for its transcript. Phone and desktop checks found no horizontal overflow.

## Issues found and fixed during validation

1. **Image embeds used markup rather than the video JSON wrapper.** The adapter now accepts only an identity-matched `GraphImage` embed, selects the largest validated public rendition from `srcset`, and keeps the caption separate from comments. A cover image is not interpreted as an entire carousel. Fixtures cover mismatched ownership, unsafe destinations and exclusion of comment bodies.
2. **MCP returned a localhost artifact URL behind the preview gateway.** Codex CLI's retrieval helper rejected it. Artifact links now use the validated configured gateway origin while the API remains loopback-only. No forwarded Host header is trusted. Both inline-image URLs and resource links were retested across the public origin. [The earlier failed type run](instagram-content-types-before-origin-fix.json) remains preserved.
3. **Twenty simultaneous image previews exceeded the four-read boundary.** The live browser decoded 4 and failed 16 before the fix. The gallery now loads one selected original at a time and waits for image load/error before navigation; all 20 then decoded successfully. The existing server limit is unchanged.
4. **Simultaneous bulk QA and Codex video preparation exhausted scratch reservations.** That failed attempt is retained in the CLI record. The final Codex run was serialized and succeeded without raising storage or speech limits.

The first noninteractive CLI attempt also needed test-server tool approval configured explicitly. This was a client setup issue and was not counted as successful extraction. Previous rejection/failure traces remain in the private runtime evidence directory.

## Automated verification and configuration

`npm run check` passed: **145 unit/integration tests, 27 browser tests**, TypeScript, ESLint, formatting, production build, 8 notification-helper tests, 3 relay tests and pinned secret scanning. [Check record and tested source digests](instagram-validation-checks.json). Existing YouTube video, Short, Community, speech and legacy MCP regressions remain in the suite.

The unused `.env` was byte-identical to the active `.env.local`. It was moved to a private backup outside the checkout; `.env.local` and its key/settings were unchanged. This resolved the full-tree scan failure without weakening secret checks. Credentials never entered commits, screenshots or client logs. Existing speech budget, duration, concurrency and artifact limits were retained.

## Boundaries still open

- These are dated live results for the listed samples. The historical image-carousel candidate [Dc8Fq8OElf3](https://www.instagram.com/p/Dc8Fq8OElf3/) remained unavailable anonymously; it has not been relabeled as a success. Private/login-only/deleted content is still unsupported and access errors remain explicit.
- A mixed **image plus multiple speaking videos** carousel still needs an accessible live example. This run separately proves mixed image/one-video delivery and exact selection among three sibling videos, whose files genuinely have no audio. Multi-video speaking ownership also has deterministic integration coverage.
- HTML-only single-image embeds retain identity, caption, author and the largest exposed image; some display-only counts/dates can remain null. JSON-backed posts/carousels retain their exposed structured counts.
- Ambiguous source transcripts are not shared between siblings; public structured transcripts currently support owned text only. Timed exports in the live spoken-video checks use actual backend speech segments.
- No image generation, provider bypass, comments collection, production deployment or merge was performed. Downstream editors were not tested; actual Codex image/video retrieval and inline-image delivery were tested.

## Reproduce

Start from this PR's worktree with the documented local dependencies and its protected preview. Set `INSTAGRAM_QA_LINK_FILE` to the server-only preview access-link file, then run `npx tsx scripts/qa-instagram-types.ts` with FFmpeg/FFprobe available on PATH or the configured Mac binary paths. This script performs real provider extraction, downloads and configured automatic speech; it preserves the normal resource limits. Credential values and private access links must remain outside reports and PRs.

For human review: paste the single image, the 20-image carousel and the mixed carousel above. Check image navigation, then select video slide 2 and explicitly prepare its MP4. For the Reel, expand Transcript after automatic speech finishes and try SRT or VTT export. Report the exact sample and selected slide with any failure.

## Main integration before authorized merge — 13 November 2026

Integrated main through `e5a1ac9` (LinkedIn and TikTok merges), preserving their adapters, contracts, UI and tests alongside Instagram and YouTube. Reused main’s validated public-resource origin configuration and its FFmpeg/FFprobe CI installation. The preview gateway error message retains the useful HTTP status and both regression expectations. No resource limits were raised.

The combined `npm run check` passed: **181 unit/integration tests and 35 browser tests**, plus types, lint, formatting, build, notification/relay tests and secret scanning. [Checked source hashes and results](instagram-main-integration.json). [Phone screenshot from the combined browser fixture run](instagram-main-integration-phone.png); the live-provider evidence above remains separately dated.

Main subsequently advanced to `4f2ec93` with the X integration while the merge was being prepared. Integrated that revision as well, preserving X owned/related media, rich fields, reply coverage and the `media` section alongside Instagram’s `assets` section. The final combined `npm run check` passed: **209 unit/integration tests and 37 browser tests**, plus all other checks listed above. The source-hash record and fixture phone screenshot now identify this final combined run.
