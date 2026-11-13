# Instagram transcript retrieval — 13 November 2026

Issue: #43. Base: `578027431df7611f0e61155bcde3186a8d71cc87`. Tests ran on the isolated `alialfredji/transcription-not-being-retrieved` worktree with the source changes uncommitted. No UI change, production deployment, preview notification or merge was performed.

## Findings and change

The supplied [92-second reel](https://www.instagram.com/reel/Dd6myu3O6WG/) returned source transcript unavailable plus a queued speech job. Groq was configured, available and verified on the existing deployment. Polling that job produced a complete English transcript: 52.954 seconds from job creation to capture. The initial unavailable field describes provider captions, not the final speech outcome. The result later expired, as expected for in-memory records.

Instagram speech called downloadVideo, which downloaded, probed, encoded H.264/AAC video, then probed again before audio preparation. Speech now downloads the exact selected source through the existing bounded network path, probes it and passes its contained local file directly to audio preparation. Video downloads retain their existing behavior. Cancellation, duration validation, file permissions, cleanup and selected-source refresh remain. Speech acquisition explicitly caps source bytes at 128 MiB (the normal shared speech default); custom larger values no longer raise this Instagram speech cap. No dependencies, contracts or provider host permissions changed.

MCP descriptions now tell clients to poll queued/running job IDs until terminal, rather than treating absent source captions as a missing speech transcript or repeatedly starting billable work. This guidance applies across enabled platforms; the acquisition optimization is Instagram-specific.

## Live evidence (separate from fixtures)

- Existing connected deployment: complete speech in 52.954 seconds ([baseline](transcript-retrieval-2026-11-13/deployed-baseline.json)).
- Changed local server, real Codex CLI 0.167.2: extract_media → get_transcription (running) → get_transcription (complete). Groq whisper-large-v3-turbo returned 24 timed English segments in 6.715 seconds from job creation to capture. This excludes extraction, client reasoning, approval and polling overhead. See [tool trace](transcript-retrieval-2026-11-13/trace.json), [job including transcript](transcript-retrieval-2026-11-13/job.json), and [CLI answer](transcript-retrieval-2026-11-13/cli-result.txt).
- [Screenshot](transcript-retrieval-2026-11-13/cli-result.png) shows the captured CLI final output rendered in a local evidence page. It is **not a screenshot of Codex Desktop or a terminal window**. Native screen capture is unavailable on this host; the user explicitly narrowed client testing to CLI.
- [Same-host acquisition benchmark](transcript-retrieval-2026-11-13/benchmark.json): new speech acquisition 1.226 seconds; existing downloadVideo encoding path 23.482 seconds. Both used the same extracted asset sequentially; network/cache/load can vary. Real FFprobe measured 92.041 seconds and audio presence; the video path produced a playable probed 17,186,959-byte file. Scratch media was removed.
- Additional public source/audio probes: [DdCYVC5Bjca](https://www.instagram.com/reel/DdCYVC5Bjca/) produced 103.001 seconds of media with audio in 3.423 seconds; [DfhpCg0Jdba](https://www.instagram.com/reel/DfhpCg0Jdba/) produced 112.127 seconds with audio in 1.590 seconds. These are acquisition tests, not Groq transcription tests. [Results](transcript-retrieval-2026-11-13/additional-samples.json).
- HTTP retrieval returned the exact completed job seen through CLI/MCP; SRT export returned 200 with timed cues. [Transport evidence](transcript-retrieval-2026-11-13/transport-check.json).

The first noninteractive CLI attempt used read-only execution and stopped before extraction because the tool required approval with approval policy never. A second invocation used Codex's supported --approve-for-me review mode for the explicitly authorized extraction; extraction and polling succeeded. No persistent user config was changed, and credentials were not passed to the client. Temporary server credentials and isolated server processes were removed after verification.

## Automated checks

npm run check passed: TypeScript, ESLint, Prettier, 321 tests in 36 files, 8 preview-notify tests, 5 egress tests, production build, 43 Playwright tests and secret scan. Existing build chunk-size warning remains.

New regression coverage uses real generated media: retained speech source equals the original bytes (proving no video re-encode), real audio detection, duration rejection, pre-aborted acquisition, malformed-source rejection and scratch cleanup. Existing no-audio, selected-source and download tests pass. These fixtures do not establish live provider reliability.

## Reproduce and limits

1. Use Node 24/26 with npm 11+, npm ci, FFmpeg/FFprobe and a server-side Groq key. Start an isolated server with EXTRACTOR_PORT and EXTRACTOR_DATA_DIR; keep it on loopback.
2. Configure a temporary Codex CLI MCP server pointing to that server's /mcp. Ask: “Listen to what is said in https://www.instagram.com/reel/Dd6myu3O6WG/ and explain its value. Retrieve the speech transcript and poll until terminal.” Allow the authorized extraction through the client's normal approval flow.
3. Expect queued/running to become complete with real speech about responsibility, family and ambition. Caption text alone is not evidence. Reuse the job ID; fresh=true deliberately starts new speech work.
4. Run npm run check. In particular, Instagram media tests must retain source bytes and clean invalid/no-audio/cancelled paths.

Timings are observed runs, not latency guarantees. The deployed-versus-local comparison uses different environments; the same-host benchmark isolates acquisition more closely. Download bandwidth, platform access, queue contention, Groq rate limits/entitlement, local VAD and the daily budget can still delay or block work. The transcript starts mid-sentence; missing opening words were not reconstructed. No new live TikTok, Threads, LinkedIn, X, Substack or YouTube speech claim is made; they retain their own acquisition boundaries and share the improved MCP guidance. TikTok remains incomplete. Broad “flawless” cross-platform operation is not established by these samples.
