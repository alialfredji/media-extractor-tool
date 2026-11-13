# TikTok draft verification — 13 November 2026

## Session fix — latest results

This section supersedes the initial 403/carousel/embed results below, retained for history. Native per-operation anonymous cookies and the /@i/video/<id> hydration route resolve those failures on the collected samples. No TikWM, login, paid provider or copied Cobalt code was introduced; its public implementation informed an independently written approach. The shared bounded transport gains optional per-destination header and response-cookie callbacks, retaining DNS pinning, allowlists, redirect limits, time/byte bounds and cancellation. Only four named anonymous cookies are accepted from www.tiktok.com, bounded below 8 KB; login cookies, foreign-domain cookies and widening host-only cookies are rejected. Cookies are never persisted or exported, and are removed from requests redirected to other CDN domains.

Live results: 7/8 exact real URL variants succeed through HTTP and actual MCP SDK (two underlying posts). Profile remains explicitly unsupported (422). All 8 video files were retrieved through the appropriate transport resource URLs and fully decoded: 2,011,727 bytes, 13.745 seconds, H.264/AAC, 576×1024. All 26 image/cover reads decoded; the three carousel variants each retain the same two ordered images at 960×1280. Previous failed results are retained in [the original manifest](tiktok-links-before-session-fix.json). Source captions/speech, fresh shortlinks, full sound/link/avatar parity, profile metadata and broader quality selection remain open.

Session-fix checks: TypeScript, ESLint, formatting, 130 unit/integration tests, 21 browser tests, notification/egress tests and production build passed. The full check reached secret scanning and failed solely on a newly present ignored local .env with a Groq credential (value never inspected or printed). It is not staged and the app does not load that filename; source-only staged scanning is run independently. The credential file remains untouched pending Ali’s configuration choice. Protected preview refresh and real-client retest follow.

Issue #2; owner Ali Alfredji, implementation Codex. Isolated Orca worktree branch alialfredji/Tiktok based on accepted main 3fbc331a8438a06718b2d913b82f37e1b10c6e58. This is an incomplete integration, not acceptance.

## Scope decision

Ali explicitly said “skip comments for tiktok” and selected Codex CLI as the actual AI client. Comment counts remain; comment bodies/replies/pagination are excluded. No login credentials, paid acquisition service, speech-provider change or budget increase was introduced.

## Implemented slice

Independent TikTok package: exact URL routing, bounded shared transport with provider-specific allowlists, hydration/legacy-item parsing, embed/oEmbed canonical fallbacks, ordered photo identities, metadata/count aliases, bounded redacted provider export, timed VTT parsing, image signature verification and bounded selected-video acquisition with exact identity refresh. Shared ExtractionService, download/speech jobs, HTTP and MCP are reused. Optional creator/language/count/comment-coverage fields preserve schema version 1 compatibility. TikTok acquisition URLs are removed from public extraction projections. UI retains copy/download flow and never routes TikTok to the YouTube iframe.

Autonomous choices: preserve existing isolated branch name; direct native HTTPS media acquisition instead of introducing a TikTok subprocess/network policy. This currently accepts H.264/AAC MP4 only, with a 128 MiB ceiling and one refresh. Lower quality sources are not selected yet; above-cap sources fail. Generalized missing-dependency copy to name only the adapter's actual missing binaries, with regression assertion updated. No unrelated cleanup.

## Automated evidence

Final `npm run check` passed on 13 November 2026: 128 unit/integration tests (16 suites), 21 browser tests, strict TypeScript, ESLint, formatting, production build, 8 preview-notification tests, 3 egress tests and pinned secret scanning. Checked working tree was based on 3fbc331 with implementation changes dirty; it is committed to the PR without further code changes. Initial browser run was blocked by missing Playwright Chromium; the installed browser was then available. A changed missing-dependency assertion was updated to verify adapter-specific dependency names. Final run used isolated PLAYWRIGHT_PORT=5289 and a temporary ffprobe-static binary on PATH; no runtime dependency was added to the repository. Eight TikTok fixtures cover exact routing/rejections, derived hosts, modern aliases/zero/null, ordered stable image identity, selected-post mismatch, real caption intervals, redaction and cancellation. Existing YouTube/speech/service suites remain required. Fixtures do not prove public provider/media success.

## Live provider and transports

[Machine-readable manifest](tiktok-links.json) retains 12 exact discovered links (8 real variants, 4 synthetic fixtures), sources and missing samples. Every real variant was submitted independently through HTTP and the actual MCP SDK. Three variants (creator video, tracked creator video, share video) returned equivalent metadata; all six HTTP/MCP cover reads decoded to 238,256-byte JPEGs at 1080×1920. All six Best video jobs failed with provider HTTP 403. Native direct play/download/bitrate and v16/v19 alternatives failed; www.tiktok.com alternative returned HTML rather than video. No playable video or transcript is claimed.

Both original carousel variants and both embeds returned explicit unavailable outcomes. Profile metadata is not ported: the profile returns an explicit unsupported-page outcome. Fresh shortlinks, accessible carousel, caption-bearing source, no-audio/no-speech provider samples remain missing. Expected failure classification does not count as successful required media extraction.

Public comment/reply endpoints independently returned HTTP 200 JSON status 5 and no comments. These probes predate Ali's exclusion decision; no comment collection was implemented.

## Actual Codex CLI

[Client report](tiktok/codex-client.md): Codex CLI 0.167.2 used the authenticated public preview MCP endpoint with a bearer grant passed through a private environment variable. It extracted and reread metadata, viewed the actual inline cover image and described the reception hall. Best video download reached failed/403. Transcript remained unavailable/provider_unavailable, with no fresh paid speech. This proves protected inline cover delivery to the requested client; it does not prove carousel reference image 2, protected large-video retrieval or playable artifacts. The first ephemeral client configuration required MCP approval and rejected the call; a second invocation explicitly approved only the bounded QA tool list. No persistent user configuration was changed.

## UI and protected preview

All eight real URL rows were inspected in the authenticated public browser: three result states and five error states. Live screenshots: [desktop light](tiktok/desktop-light.png), [phone dark](tiktok/phone-dark.png), [unavailable](tiktok/unavailable-phone.png), [unsupported profile](tiktok/unsupported-profile-phone.png). Phone width and scroll width both measured 390px; no YouTube iframe was present. Preview is a mutable development worktree, initially source 3fbc331 dirty, not an immutable deployed SHA. The startup command verified authenticated public readiness and anonymous denial. Independent final probes returned API health 401 anonymously/200 authenticated, MCP 401 anonymously (authenticated GET reaches transport method validation with 405), and the root returned its access gate at 200 anonymously. Codex CLI independently exercised authenticated MCP POSTs and viewed cover bytes on this final origin. Plain origin: https://compile-solve-supplier-nationally.trycloudflare.com; expiry 14 November 2026 at 14:10 CET (Europe/Stockholm). Initial existing notification configuration unexpectedly routed to the legacy DM; corrected configuration pins slack:C0CGY0A8DV3. Approved-channel startup delivery succeeded: target slack:C0CGY0A8DV3, receipt 1794575471.835409. Preview restart served clean source 2a1c8ddfdaba5bfee414238902eb4e0d50a58e38 in dev mode. The previous URL/grant was revoked by stopping only this worktree’s preview before restarting to apply the corrected notifier. A final docs-only evidence commit and refresh follow; this preserves the new URL. Capability links and grant files are intentionally absent from this record. Availability depends on this Mac staying awake and connected.

## Open acceptance

Playable video/quality selection, source-caption and shared-speech live success, accessible ordered carousel bytes, full source-ledger metadata/sound/link/avatar parity, profile metadata, embed/player/real-shortlink coverage, acquisition expiry/failure fixtures, large protected file retrieval and real carousel reference image in Codex CLI remain open. No reduced media scope has been accepted. No merge.

## Review delivery

[Draft PR #36](https://github.com/alialfredji/media-extractor-tool/pull/36), linked to issue #2. It remains draft and unmerged. Final CLI evidence above was rerun on the clean 2a1c8dd implementation preview; subsequent changes only update this evidence and the client report. Human access confirmation and a real requested revision remain pending; receipts do not prove acceptance.
