# Verification

## 2026-10-23 follow-up: monochrome themes and result controls

The working baseline was committed as `6d268ee` before the follow-up. The result layout and extraction/download service remain unchanged. The app is now named Media Extractor, with YouTube as its current adapter. The transcript starts collapsed, its existing full-text/timestamp views remain available, the source link sits above the title at the right of the card, and a thumbnail download sits beside the MP4 action. Light/dark mode uses the system preference initially and persists an explicit choice. Both themes use neutral colors.

`npm run check` passes 53 unit/integration tests and 15 browser tests, TypeScript, lint, formatting, production build and pinned secret scanning. New browser coverage checks collapsed transcript behavior, theme persistence and rendered colors, source-link placement with long titles, independent thumbnail-download requests, and origin-only iframe Referer headers even when the page URL contains a query. Existing responsive cases cover 320, 375, 414, 768 and 1440 pixels.

The app's `no-referrer` policy suppressed the identity YouTube requires for embedded players, producing Error 153. Both the production response and iframe now use `strict-origin-when-cross-origin`; the embed also includes its origin. The real-browser check receives `http://127.0.0.1:4310/` as the embed Referer, without a path or query, and no longer shows Error 153. See [YouTube's player identity requirements](https://developers.google.com/youtube/terms/required-minimum-functionality#embedded-player-api-client-identity). The sign-in gateway retains its separate no-referrer policy for token-bearing login responses.

The optional `npx tsx scripts/verify-player.ts` verifies the production app against `bls8ZJ_INMQ`, saves a real 640 × 480 JPEG thumbnail, captures both themes, and records provider playback state honestly in ignored `data/verification/player/` artifacts. The final app check recorded `readyState=4`, `paused=false`, advancing playback time and no media error. An independent Chromium embed check using the production origin and the same iframe policy played this video for 9.43 seconds, with captions visible. YouTube's overlay can render before its interaction handler is ready; the live script retries that initial click once.

## 2026-10-23 revision: minimal UI, captions and downloads

The user-reported examples now pass real browser extraction, automatic file saving, ffprobe validation, and local playback at both 720p and 1080p. Receipts and generated public-video files are ignored under `data/verification/revision-browser/`.

| Source              | Requested quality | Actual dimensions | Downloaded bytes | Playback                  |
| ------------------- | ----------------- | ----------------- | ---------------- | ------------------------- |
| Short `9ltVH8RQYFk` | 720p              | 720 × 1280        | 67,769,424       | H.264/AAC; no media error |
| Video `bls8ZJ_INMQ` | 720p              | 1280 × 720        | 35,670,213       | H.264/AAC; no media error |
| Short `9ltVH8RQYFk` | 1080p             | 1080 × 1920       | 110,924,707      | H.264/AAC; no media error |
| Video `bls8ZJ_INMQ` | 1080p             | 1920 × 1080       | 79,046,174       | H.264/AAC; no media error |

Both examples also succeeded in direct 480p acquisition checks. Those preceded the portrait shorter-edge correction; final portrait sizing was proved at 720p/1080p above. Both real transcripts are available with zero remaining HTML entity sequences: 2,930 characters for the Short and 19,389 for the video. Numeric/named/double-escaped entities, control whitespace and rolling ASR overlap have regression coverage; Unicode speech is preserved. The page adds display-only paragraph breaks; Copy returns the complete normalized source text.

Root causes: the installed yt-dlp 2026.03.17 was stale, and service error handling hid its actionable failure reasons. Homebrew now supplies yt-dlp 2026.8.19 with its matching solver dependencies; acquisition explicitly uses the current Node runtime. Native HTTPS source formats can fall back to guarded local H.264/AAC conversion. Size, time, cancellation, cleanup and path/network boundaries remain enforced. Known error categories return fixed, useful messages without exposing raw stderr, local paths or signed URLs.

The browser defaults to 720p; choices are Best, 480p, 720p and 1080p. HTTP and MCP accept the same `quality` values, preserve the selection in job state, and interpret resolution as a maximum shorter edge, including portrait Shorts. There is no upscaling. Best can be substantially slower or larger and remains bounded; an optional long-video Best test failed acquisition, so this report does not claim universal highest-quality availability.

The page now has a short title and link form, followed by one result card with title, available counts, media, description and Full text/Timestamps transcript views. Repeated introductions, status badges, footers, generic warning panels and explanatory subtitles are removed. Provider options and field/JSON/diagnostic tools remain collapsed. Downloads automatically save on completion; expired jobs stop polling and unlock their controls. The final actual-result axe scan reports zero violations; manual 375px inspection and automated 320/375/414/768/1440px cases show no page overflow.

`npm run check` passes 53 unit/integration tests and 12 browser tests, strict TypeScript, ESLint, formatting, production build and pinned secret scanning. The live browser script is `npx tsx scripts/verify-examples.ts --quality=720p` (or `1080p`), separate from fixture-based CI checks. Earlier evidence below is retained as dated history and should not be read as a current limitation of the revised downloader.

Core integration verified on 2026-10-22 (Europe/Stockholm). Fixture data is explicitly labelled and is never substituted for a failed live request. An authenticated temporary preview and urgent Apple Reminder are separate requested delivery steps.

## Automated checks

- `npm run check` passed strict TypeScript, ESLint, Prettier, 45 unit/integration tests, production build, 10 Playwright tests, and gitleaks 8.30.1. Runtime used the explicit Homebrew Node 26.11.1; the package owner also verified Node 24. The forty-fifth test verifies the protected preview gateway's login, cookie security, expiry, origin checks, proxy host rewriting, and private MCP boundary.
- Contracts validate videos, Shorts, single-image posts, and carousels, preserving absent counts versus zero.
- YouTube tests cover identity rejection, balanced/encoded player JSON, public-page/InnerTube/oEmbed fallbacks, missing/failed captions, json3/XML/srv3 formats, post/image ordering, chapters, sanitized debug data, per-redirect host validation, private/pinned DNS, response limits, image signatures, and cancellation.
- Acquisition tests cover fixed yt-dlp arguments, HTTPS enforcement through the guarded proxy, containment and symlink rejection, byte limits, subprocess cancellation, and cleanup.
- Server tests use an actual MCP SDK Client over Streamable HTTP for all six tools. They check HTTP/MCP extraction, section, job, cancellation, image-byte and resource-link parity; Host/Origin rejection; request limits; range serving; output containment; extraction concurrency; retention and storage reservations.
- Browser tests cover full description/transcript/JSON copy, JSON download, expandable timestamps/field/provider sections, invalid URL rejection before network calls, selected carousel image preview/download/cancel, preservation of metadata after extraction/download failures, and keyboard dialog focus return.
- Direct dependency versions and the lockfile are pinned. `npm audit` reports zero vulnerabilities after removing the full shadcn CLI dependency: its official CSS utilities are vendored locally, while the CLI remains available through `npx` for future component work. No dependency install uses peer-conflict bypass flags.

## Browser and design evidence

- Long-title/long-text carousel fixtures fit 320, 375, 414, 768, and 1440 CSS-pixel widths without horizontal page overflow. Keyboard activation and dialog dismissal/focus restoration pass at every width.
- Manual agent-browser checks exercised real extraction, copied text, expanded captions, prepared a video download, and played the resulting local MP4. Chromium reported `readyState: 4`, a duration of 19.063583 seconds, active playback, and an advancing playback time without a media error.
- An initial playback error during development was caused by server hot reload discarding in-memory asset IDs; re-extraction and download after the server stabilized played successfully. This matches the documented ephemeral-state model.
- The accessibility scan found a primary-button hover contrast issue. Darkening the named accent token fixed it; the final live result scan, including the hovered primary action, reports zero axe violations (axe 4.12.1).
- Hallmark: Workbench adapted to the actual tool, Coral semantic palette, N9 edge-aligned header, Ft2 compact footer, no decorative imagery or motion library. Critique: Philosophy 5, Hierarchy 4, Execution 4, Specificity 5, Restraint 5, Variety 4.
- Applicable Hallmark gates were reviewed against source and rendered output: no fabricated metrics, fake chrome, card nesting, italic headings, active layout animation, or arbitrary page colors/fonts; immediate focus, disabled/error/loading/success states, reduced motion, bounded image grid tracks, long-word heading wrapping, and single-line action labels are present. Marketing-only/studied-DNA/enrichment gates do not apply to this workspace. The vendored upstream CSS retains unused library utilities; live components disable height animation and use the shared motion tokens.

## Actual target-agent proof

A separate ephemeral Codex CLI client connected to `http://127.0.0.1:4310/mcp` and successfully called `extract_youtube`, `get_extraction` with the transcript section, and `read_asset` in preview mode. It received the real video's metadata, English transcript with six timed segments, and JPEG image content (20,969 bytes). It used no shell commands or file edits. No global MCP configuration was changed.

## Live provider matrix

The final source-module pass used `scripts/live-verify.ts --downloads`; sanitized runtime receipts are ignored under `data/verification/live-results.json`. These are dated observations, not universal availability guarantees.

| Case                        | Identity                               | Metadata / text                                                | Media outcome                                                                                     |
| --------------------------- | -------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Video                       | `jNQXAC9IVRw`                          | “Me at the zoo”; captions available, 225 characters            | Thumbnail read; MP4 acquired, 744,412 bytes, 320 × 240, H.264/AAC; real browser playback verified |
| Short                       | `GolBkTYpHJo`                          | Title and captions available, 1,783 characters                 | Thumbnail read; video acquisition rejected by YouTube HTTP 403                                    |
| Community carousel          | `Ugkxa-p54YTQ_wRftrCOOUSYSMwGjwElnXi1` | Post text and author; derived title; transcript not applicable | Seven ordered images; first image read as PNG, 1080 × 1080                                        |
| Single-image Community post | `Ugkxx4vJhYTliHKiz3XG2JAqfixLxOnqVIa6` | Post text and author; derived title; transcript not applicable | One image read as JPEG, 4268 × 4268                                                               |
| Community relation          | `UgkxTP-STltACBYAWt6jwFUIvENJGfN93yha` | Post text and linked-video relation; transcript not applicable | No root image returned; no image is invented                                                      |

Public pages initially redirected to consent; restoring the original anonymous consent handling fixed Community extraction. Page-exposed caption tracks were not reliably downloadable; preferring fresh mobile InnerTube tracks restored both tested video and Short transcripts. Unsupported or empty captions remain explicit failures.

## Operational limits

The app binds to loopback and has no accounts or durable history. Default service bounds are four concurrent extractions, four media reads, two active downloads, twenty queued downloads, one hundred result/job records, one-hour retention, one GiB artifact storage, 512 MiB per video, and 16 MiB per image. Service constructor options configure the limits. The acquisition layer also applies a five-minute deadline and conservative encrypted-transfer byte budget. Cleanup removes abandoned temporary files and expired owned artifacts. Restarting discards result/job IDs; re-extract after a restart. No public tunnel should expose this unauthenticated local API directly; a preview requires access control.

## Source provenance

Read-only reference: `/Users/alialfredji/dev/projects/save-for-later`.

- `mobile/lib/capture/youtube/index.mjs`: public page/player JSON, InnerTube fallback, oEmbed, Community post/image parsing, caption selection and chapters.
- `mobile/lib/youtube.test.mjs`: representative parser expectations.
- `api/src/media/video-extractor.ts`: yt-dlp argument arrays, containment and timeout patterns.
- `api/src/media/download.ts`: bounded media transfer and safe file handling.
- `mobile/lib/capture/pipeline.mjs`: source adapter boundary; persistence/transcription coupling is intentionally excluded.

The new packages import local shared contracts, not files from the reference checkout. No reference files are modified.

## 9 November 2026: generic platform foundation

Moved the original Git repository (including history and existing local preview/canvas work) to `~/dev/projects/media-extractor-tool`. Added the adapter registry and platform-directed extraction/image/download routing, the generic `extract_media` MCP tool, and preserved `extract_youtube` compatibility. Only YouTube is registered. The fixture suite includes a second synthetic adapter to verify dispatch and asset routing; this is not a supported provider.

Live `scripts/live-verify.ts` passed metadata extraction for one video, one Short and three Community posts. Video and Short captions were available. Image reads returned actual JPEG/PNG bytes for the four sources with images. This run did not request video downloads or prove current playback. Earlier provider/download evidence above remains historical.

Use the declared Node runtime: the shell default Node 20 fails loading the installed Undici version. Validation used Node 26.13.0 with the Homebrew bin directory first in PATH. Hosting, preview automation and Hermes are not provisioned by this change.

Foundation validation passed: `npm run check` completed with 54 fixture/integration tests, 15 Playwright browser tests, TypeScript, ESLint, formatting, production build and secret scanning. Git history and exact staged content also passed gitleaks before publication.
