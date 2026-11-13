# Speech and actual Codex follow-up — 13 November 2026

Runtime source remains bb50fc7281ca2f935955687c835068724743c13a; the subsequent commit changes evidence/documentation only. All runtime SHA-256 entries in [the checked-source manifest](checked-source-hashes.json) still match. The complete 142-unit/25-browser gate and hosted push/PR checks passed on that source. After activating speech, npm run check was rerun on isolated port 54981 and again exited 0 (142 unit tests, 25 browser tests, lint/typecheck/format/build/notification/egress/secret checks). [Full follow-up output](npm-check-speech-follow-up-output.txt). A direct check also confirmed the Groq credential was absent from browser build output.

## Authorized configuration and decisions

Ali supplied GROQ_API_KEY in the worktree's ignored .env and authorized the existing speech configuration. The application loads .env.local, so only the provided speech settings were copied to that ignored 0600 file, alongside existing review metadata. The strict source scan then detected the original .env because that file is not the supported runtime exception. The original was moved to a 0600 private recovery file outside the checkout, preserving it; active settings remain in .env.local. No scanner exception was widened. No key values are committed or reproduced. Provider Groq, model whisper-large-v3-turbo, concurrency 5, USD 1 daily budget, maximum 3,600 seconds; no limit was raised. Preview speech-budget accounting persisted across refresh. Its recorded reservation after the single forced run was USD 0.0017524520833333333; this is budget accounting, not a Groq billing receipt.

Ali chose public-only acquisition and retained denied samples as blockers. No login-backed path was attempted. Codex was selected as the target AI client.

## Live speech: passed, with a specific boundary

One existing public 161.540998-second video was used. A normal request completed with method=captions; forcing fresh speech then completed through the actual Groq API. It returned English text, 2,666 characters, 28 timed segments, 2/2 completed chunks, first start 1.494 seconds and last end 160.714 seconds. No second cloud speech job was started by the Codex tests.

Text, SRT and VTT each returned HTTP 200 and matched the corresponding MCP export byte-for-byte. Their sizes were 2,666, 3,609 and 3,617 characters. Times were nonnegative and ordered; all subtitle cues matched the actual ASR segments. [Sanitized result](groq-live-speech.json), [export hashes and parity](groq-export-parity.json). Full provider speech text is retained privately for verification, not republished in this evidence.

**This was forced speech on a source-captioned video. Automatic missing-caption speech on an actual captionless public video remains unverified.** Live no-audio/no-speech and cancellation/expiry gates also remain distinct.

## Actual Codex client: passed

Codex CLI 0.167.2 used the existing user model configuration with isolated per-invocation MCP settings. It connected directly to the protected HTTPS preview via Bearer environment authentication. No permanent Codex config was edited. Extracted text/images were treated as untrusted data.

The first invocation could not execute the MCP tools because their approval requirement conflicted with the non-interactive never-approval setting. That failed attempt is [retained](codex-initial-blocked-events.json). The retry allowed only the five explicitly authorized extraction/read/download test tools, with scoped per-tool policy. The subsequent speech inspection added the read-only get_transcription tool; transcription tools remained excluded. These settings follow the official [MCP configuration](https://learn.chatgpt.com/docs/extend/mcp?surface=cli) and [configuration reference](https://learn.chatgpt.com/docs/config-file/config-reference). This was a client configuration correction, not an extraction failure.

- Image: Codex called extract_media, get_extraction(comments), read_asset, then actually described the three tilted screenshots and the red/green panels visible in the returned image. It downloaded the emitted HTTPS URI with the same grant: 69,749-byte JPEG, SHA-256 matches the earlier SDK/browser file. This establishes actual image-reference input, not just metadata access.
- Document: Codex retrieved the documents section, confirmed 10 pages and inspected the associated first page image/title. A provider-image URL validation warning remained visible; all 10 page assets were retained and the selected page rendered.
- Video: Codex selected the stored root video, downloaded Best, polled completion, called read_asset, fetched that returned HTTPS URI and ran ffprobe on the actual 13,402,815-byte H.264/AAC MP4 (1280×720, 161.540998 seconds). Parent verification independently checked SHA-256 and fully decoded it with local MOV/file-only constraints (exit 0).
- Speech: a second Codex invocation read the existing exact extraction/asset/job association and get_transcription JSON/text/SRT/VTT. It confirmed complete/speech/Groq, the 28 segment boundaries and all 28 subtitle cues. No new audio upload was requested.

Evidence: [media tool events](codex-media-events.json), [client media report](codex-media-report.md), [download hashes](codex-downloads.json), [speech tool events](codex-speech-events.json), [client speech report](codex-speech-report.md). Client exit codes were 0. Tool events and independent file checks support the reports; the initial blocked run is not counted as a pass.

## How to use the preview with Codex

Use the same protected preview origin followed by /mcp, with the access grant from the privately delivered link as a Bearer credential. Store that grant in an environment variable rather than a checked-in config. Example configuration, with the real origin supplied privately:

```toml
[mcp_servers.media_extractor_preview]
url = "https://PREVIEW_HOST/mcp"
bearer_token_env_var = "MEDIA_EXTRACTOR_PREVIEW_TOKEN"
tool_timeout_sec = 180
```

Start a session with that environment variable available. Allow the requested extraction/read/download operations when the interactive client asks. Ask it to extract a sample link, inspect returned read_asset image content, or download_asset → get_download → read_asset for video. Fetch emitted artifact links with the same authorization; a link alone is not file retrieval. The proof here used the actual Codex CLI, not every Codex app/extension surface.

The protected dev preview and in-memory job IDs expire. A refresh clears extraction/job IDs; use a new extraction rather than reusing IDs from these records. Required public-only denied cases, automatic captionless speech, ordinary multi-image/live multi-video and remaining live edge cases remain open in the [full ledger](2026-11-13.md). No merge or production deployment.
