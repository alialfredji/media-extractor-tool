# Instagram review evidence — 13 November 2026

Latest content-type and real-client validation: [six-type validation report](instagram-validation.md). All six tested types now have live delivery proof, including actual Codex CLI; remaining boundaries are listed there. This remains an unmerged platform review. Branch `alialfredji/Instagram` starts from main `3fbc331a8438a06718b2d913b82f37e1b10c6e58`; issue [#1](https://github.com/alialfredji/media-extractor-tool/issues/1). Owner: Codex for Ali. The isolated Orca worktree preserves other platform work. No merge is authorized.

## Initial feature scorecard (superseded by the IG10 update below)

| Feature                           | Evidence/status                                                                                                                                                                      |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Public profile biography/identity | Live partial: zuck, _u/zuck, instagram, nasa through HTTP and MCP; only actually exposed fields retained                                                                             |
| Public posts/Reels and originals  | Parser/acquisition fixtures pass; IG01–04 and IG07 blocked live, not positive passes                                                                                                 |
| Ordered mixed carousel            | Fixture preserves image A, video A, missing slide, video B and provider source IDs; no recommendations                                                                               |
| Selected playable video           | Actual local generated red/blue MP4 fixtures; selecting B yields a probed two-second H.264 MP4 rather than A; live provider bytes blocked                                            |
| Original images                   | Deterministic HTTP and MCP inline PNG byte parity; live Instagram originals blocked                                                                                                  |
| Per-video source transcript       | Fixture text bound by exact content URL; written caption separate; ambiguous text retained as evidence                                                                               |
| Backend speech                    | Connected to existing selected-asset backend; existing multi-video speech tests pass. Live Instagram audio/Groq recognition not run: accessible video and configured key unavailable |
| Access policy                     | Original blocked routes return `instagram_public_content_unavailable` in HTTP/MCP; browser displays safe error; no login/cookies/bypass/comments                                     |
| URL/network safety                | HTTPS/host/credential/port checks, DNS pinning and redirect revalidation via shared transport; local-only FFmpeg input; remote relay policy coordinated                              |
| MCP retrieval                     | SDK integration retrieves actual inline PNG bytes; intended external AI client/protected video resource retrieval and downstream editor handoff remain unverified                    |
| Browser                           | Four mixed-carousel fixture screenshots: 375/1440 px, light/dark; no YouTube iframe. Live protected preview inspected with Orca; per-link record below                               |
| YouTube                           | Existing video/Short/Community, service, speech, legacy MCP and browser fixture regressions retained; fresh live YouTube media not claimed                                           |

## Manifest and results

[Live manifest/results](instagram-live.json) include IG01 Reel, IG02 image carousel, IG03 single image, IG04 post video, IG05 profile, IG06 profile alias, IG07 legacy tv, and added IG08 Instagram/IG09 NASA profiles. Each original link was retained and tested separately through HTTP and the MCP SDK. Generated IDs/timestamps are omitted. Public post failures remain blocked. Added profiles prove metadata only and do not substitute for image/video coverage.

[Browser live record](instagram-browser-live.json) records the original seven candidates in the authenticated public preview. Provider values are untrusted data. No signed CDN URLs or preview grants are committed. `scripts/instagram-live.ts` reproduces the HTTP/MCP probe. `scripts/instagram-discover.ts` attempted to discover fresh public posts from three profiles; none exposed shortcode records, so no invented replacement media sample is listed.

Deterministic tests: `packages/instagram/src/instagram.test.ts`, `media.test.ts`, `apps/server/src/instagram.test.ts`, and `tests/browser/instagram.spec.ts`. The media fixture uses actual FFmpeg/FFprobe; the network response is mocked. This proves selected local output, not provider accessibility. Existing shared speech tests prove per-video dispatch with fixtures, not live cloud entitlement.

## Review

The protected development preview is privately delivered through the repository review skill to `slack:C0CGY0A8DV3`. It is a mutable worktree, not an immutable deployment. Serving/protection and notification receipts are checked independently. A prior saved config routed an initial notification to the legacy DM; that preview was stopped and its grant revoked, and a worktree-specific current helper config now pins the approved channel.

1. Paste <https://www.instagram.com/zuck/> or <https://www.instagram.com/_u/zuck/>. Expect the same profile identity and available biography/metadata, Instagram source link and JSON export, with no invented downloads.
2. Paste <https://www.instagram.com/reel/DdCYVC5Bjca/> or <https://www.instagram.com/p/Dc8Fq8OElf3/>. Current expectation is a clear anonymous-access error, retaining an earlier successful result.
3. Try <https://www.youtube.com/watch?v=jNQXAC9IVRw>. Check the existing inspect/copy/download flow; live YouTube reliability is independent of deterministic regressions.

Please confirm the protected link opens and report an actual test result. No reviewer access, feedback or approval is inferred from a delivery receipt.

## Remaining acceptance work

- Obtain accessible public single-image, image-carousel and mixed multi-video examples; retrieve/probe every original through HTTP and MCP and the actual intended client. Blocked historical samples remain recorded.
- Live-verify bounded yt-dlp source resolution when a known video has no exposed direct URL. The fallback is implemented and selects by exact stored provider ID; unavailable slides carry partial warnings. No sibling is substituted.
- Prove live selected-video audio and configured backend speech, including no-audio/no-speech/provider-error outcomes, actual timed exports and cancellation. Structured public transcripts currently support owned text only.
- Complete positive media download/copy/export, initial image-slide focus, expired-CDN same-item refresh and protected external-client large-file retrieval. Fixtures currently cover slide selection for videos, safe source rules and cancellation, but do not establish all of these acceptance gates.
- Public share redirects are bounded; nonresolving share links return safe errors. Stories/highlights/live/audio/feed routes remain unsupported. Avatar/unknown profile facts are available only in sanitized bounded evidence, not separate original-avatar delivery.

No new provider spending, comments collector, authentication, bypass, downstream image generation, other platform integration or broad cleanup was added. Shared changes are limited to optional Instagram identity/author/position fields, profile kind, linked-page relations, section pagination, registry, safe error copy, UI, lockfile and relay destinations. Node 24.20.0/npm 12.0.2 were available; npm 11 is the repository recommendation. FFmpeg/FFprobe required the installed `~/.local/bin` on PATH; an executable permission on the installed FFprobe was repaired before successful media verification.

Visual evidence (synthetic mixed media, checked worktree): [phone dark](instagram-375-dark.png), [phone light](instagram-375-light.png), [desktop light](instagram-1440-light.png), [desktop dark](instagram-1440-dark.png). Final automated results and tested revision are recorded in `instagram-checks.json`.

Final `npm run check` passed on implementation commit `5cec522b82fb886412c26544295b1650f5387898`: 142 unit/integration tests, 24 browser tests, 8 notification-helper tests, 3 relay tests, TypeScript, ESLint, formatting, production build and secret scanning. The final run used isolated browser port 56190. Earlier runs encountered local binary setup and overlapping test/server artifacts; see [check record](instagram-checks.json). Subsequent commits contain verification evidence only.

[Protected external MCP probe](instagram-protected-client.json): public Cloudflare origin returned anonymous 401 and Bearer-authenticated 200; SDK listed 12 tools, extracted the public profile and received the expected blocked-Reel error. This proves protected MCP access, not original-media retrieval by the intended consuming AI application.

## HTML response report — 13 November 2026

Ali reported every extraction showing `Unexpected token` while parsing an HTML response. Current public cookie and Bearer requests, plus a fresh Orca browser extraction of the zuck profile, returned valid successful JSON; the original HTML response origin/status has not been reproduced. This revision fixes the confirmed client defect: API calls request JSON explicitly, retain same-origin cookies, and safely reject non-JSON responses with HTTP status and recovery guidance. It does not claim the unknown upstream cause is resolved. Existing successful results remain available.

Added browser regressions for HTML responses with both HTTP 200 and 502, followed by a successful retry. Full `npm run check` passed: 142 unit/integration tests, 26 browser tests, build/types/lint/format/secret scanning and notification/relay tests. [Synthetic public-preview UI evidence](instagram-invalid-api-response.png) uses a one-shot mocked HTML response in a separate browser tab; it is not proof of a real provider failure.

## IG10 parser and gateway correction — 13 November 2026

Ali supplied <https://www.instagram.com/reel/DfhpCg0Jdba/>. It exposed two confirmed defects: the public captioned embed uses a ServerJS JSON object argument containing an encoded `contextJSON` payload, which the parser missed; and Cloudflare replaces origin HTTP 502 application errors with its own gateway response (HTML with ordinary Accept, a Cloudflare problem object with Accept JSON). The parser now reads bounded JSON arguments and identity-owned context JSON without executing scripts. Instagram content-unavailable responses use HTTP 422, preserving the safe application error across the public tunnel. YouTube mappings remain unchanged.

**Live IG10 result: pass for metadata, selected original source acquisition, prepared MP4 retrieval and browser playback.** The submitted tracking-query form and clean canonical form identify the same Reel. Through the public protected MCP endpoint: extract → download_asset → get_download → read_asset returned a usable authenticated resource link; a separate HTTP retrieval downloaded 3,453,940 bytes. FFprobe confirmed 112.033 seconds, H.264 video at 720 × 1280 and AAC audio. The browser Download MP4 flow produced a native player with readyState 4, advancing currentTime and no media error. See [media proof](instagram-IG10-media.json) and [actual playback screenshot](instagram-IG10-playback.png). No signed media URL, token or tracking value is committed.

[Current manifest rerun](instagram-live-latest.json) retains the original seven candidates plus profiles and IG10; the initial failed snapshots remain in instagram-live.json. Parser-only/metadata results remain partial until actual bytes are checked for each case. IG10 does not prove every Reel or mixed carousel.

[Revision check record](instagram-embed-checks.json): TypeScript, ESLint, formatting, build, 143 unit/integration tests, 26 browser tests and notification/relay checks passed. The full command stops at secret scanning because a new ignored local `.env` contains runtime credentials; it is untouched and no credential is committed. The app reads `.env.local`, so this file is not active speech configuration. Cloud speech has not been activated or billed by this revision. Source-only staged scanning is recorded separately. Live multi-video carousel, original-image and intended consuming AI-client/speech acceptance remain open.

## Live Groq test — 13 November 2026

After Ali configured `.env.local` and requested a live key test, the same protected preview was restarted. One automatic speech job for IG10 progressed through acquiring → preparing → transcribing → complete using Groq whisper-large-v3-turbo. It returned 2,078 text characters and 30 genuine timed segments in English; audio was available and source captions unavailable. HTTP and protected MCP returned identical text, segment data and asset ownership. TXT, SRT and VTT exports succeeded. Provider availability was verified by this successful live request, not merely by key presence. See [sanitized live speech evidence](instagram-live-speech.json). No key or raw provider response is recorded. Existing concurrency 5, $1/day configured estimate budget and 3,600-second item limit were retained.

The runtime credential files were not changed. This supersedes the earlier live-speech blocker for the tested Reel only; multi-video speech, no-audio/no-speech cases and intended consuming AI-client coverage remain separate acceptance gates. The final notification uses notify-only to preserve the successful live job for inspection.

## Expanded validation — 13 November 2026

[Content-type and real Codex CLI report](instagram-validation.md): all six live cases and 28 assets passed delivery/probe checks, all 20 image-carousel positions loaded in the browser, and Codex CLI independently retrieved seven files across the same six types. It exposed and prompted fixes for image embed markup, public artifact origins and bounded carousel loading. Full checks now pass (145 unit/integration, 27 browser and secret scanning). The duplicate unused `.env` was preserved in a private backup; active `.env.local` is unchanged. Earlier failures above remain historical evidence.
