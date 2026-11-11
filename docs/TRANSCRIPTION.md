# Shared speech — issue #9

Owner: Codex. Base: `d2f39f7b1b9a724d65ef71731821cebd1595a8ee`.
Branch: `shared/backend-speech`; worktree: `/Users/alialfredji/dev/projects/media-extractor-tool-backend-speech`.
Owned changes: `apps/server/src/speech/`, service/HTTP/MCP integration, bounded YouTube audio acquisition, shared transcript schemas, transcript UI and focused tests. Preserve other branches; merge only after the maintainer's review.

## Behavior

Source captions take precedence. Each source video gets a `mediaTranscripts` entry with its extraction and asset IDs. Missing or failed captions automatically queue speech while metadata returns promptly. Linked videos in Community posts do not become root speech. A legacy `not_applicable` value on a video does not establish that it has no audio.

Audio acquisition prefers audio-only native HTTPS formats through the existing validated YouTube proxy; a bounded media fallback permits checking whether the file actually has an audio stream. Local FFprobe/FFmpeg inspect the source and decode 16 kHz mono PCM audio in chunks of up to five minutes and 20 MiB. Bundled Silero v5 checks each chunk locally before Groq sees it. Only detected speech windows with short padding are uploaded, at most 480 windows per item. Each window keeps its original source offset. The model runs through Sherpa ONNX, installed with `npm ci`. Unknown/invalid or excessive duration is rejected. No arbitrary caller download URL or path is accepted. Audio/chunks are removed after success, failure, cancellation or shutdown; abandoned work directories are removed on startup.

`no_audio` means a probed file has no audio stream. `no_speech` means the detector found no speech windows, or recognition returned no text. When the detector finds no speech, the app makes no Groq request and offers no transcript export. The detector can miss faint voices under louder music. Detector failures are reported separately as processing errors. Source metadata survives these outcomes and independent provider failures.

Chunk segments retain genuine provider times plus their source offset. No word or segment times are synthesized. Missing chunks remain missing; partial text is labelled partial. Plain text is always preferred; SRT/VTT is offered only when actual segments exist. Text-only recognition does not gain invented timing. Captions remain available when explicitly requesting fresh speech.

## Configuration

Use Node 24/26 and npm 11. Copy `.env.example` to `.env.local` in this worktree and set `GROQ_API_KEY`. The backend loads this file at startup; restart after changes. Keys remain server-side and are not returned by settings or MCP. Do not use a `VITE_` secret.

- `SPEECH_PROVIDER=groq`: `whisper-large-v3-turbo`. An uninstalled provider (including a local-only configuration) reports unavailable and never silently switches to Groq.
- `SPEECH_PROVIDER=whisper.cpp`: optional offline recognition through a separately installed `whisper-cli` and GGML model. Set `WHISPER_CPP_BINARY` and `WHISPER_CPP_MODEL` to absolute paths readable/executable by the server account **inside its runtime**. Nothing is downloaded at runtime. Missing engine/model reports unavailable; an incompatible executable/model reports a local engine error. Neither switches to Groq, even when a Groq key is present. Source audio acquisition still needs network access; recognition does not.
- `SPEECH_CONCURRENCY=5`: configurable from 1–20. The browser's Options → Speech jobs in parallel and MCP `set_speech_concurrency` change the current server session. Lowering the limit lets existing jobs finish. Use the environment setting for restart persistence.
- `SPEECH_DAILY_BUDGET_USD=1`: conservative estimated upload reservations per UTC day. Zero prevents cloud submissions. `data/speech-budget.json` survives restarts; do not delete it to reset temporary files. Failed/ambiguous submissions retain their reservation because the provider may have billed them. Automatic retries are disabled. A corrupt ledger fails closed.
- `SPEECH_MAX_DURATION_SECONDS=3600`: default one hour per item, configurable up to four hours. Acquisition is capped at 128 MiB, and speech jobs at 30 minutes wall time. Up to 50 waiting jobs and 500 retained speech records are allowed; extraction retention bounds the records further.

The app reserves scratch space before processing against the shared 2 GiB storage limit, including source and decoded chunks. This can limit effective concurrency for larger configured durations. Use one backend process per isolated runtime/data directory. Download concurrency remains independent.

The estimate uses Groq's published $0.04/audio-hour and 10-second minimum per request, checked 9 November 2026: [Groq speech documentation](https://console.groq.com/docs/speech-to-text). This is an application estimate, not a provider billing cap. Account quotas and pricing can change. Provider settings distinguish configured credentials from verified live entitlement.

### Optional local engine — issue #20

Build a pinned [whisper.cpp release](https://github.com/ggml-org/whisper.cpp/tree/v1.8.2) and obtain a compatible GGML model from its linked model repository before selecting local mode. Follow upstream's CMake setup; for CPU-only use `-DGGML_METAL=OFF -DWHISPER_COREML=OFF`, then build `whisper-cli`. Record the engine revision and model checksum. Install under the server operator's control, separate from user-uploaded media. The executable and model are trusted operator configuration, never request parameters. A macOS Mach-O binary cannot run in the Linux preview container; that runtime needs its own Linux CPU build and operator-approved model installation. Apple frameworks are unavailable there.

Local mode reuses caption preference, per-media ownership, FFmpeg/Silero preparation, the shared bounded queue, job deadline and cancellation. It defaults to **one** job when `SPEECH_CONCURRENCY` is unset; an explicit environment value or session setting overrides that. Each inference uses two CPU threads, disables GPU use and has a five-minute subprocess deadline within the existing job deadline. It does not reserve Groq spending budget. Results and diagnostics are bounded; cancellation kills the subprocess group and removes temporary output. Segment times come from engine millisecond offsets plus the original speech-window offset, with no invented word timings. Installed paths alone do not establish successful inference: settings mark availability verified only after valid recognition output.

Measured on 11 November 2026: Intel i5-1038NG7, 16 GiB RAM, macOS 26.6.1 / SDK 26.5. The [Apple hardware availability probe](https://developer.apple.com/documentation/speech/speechtranscriber/isavailable.md) compiled successfully but returned `SpeechTranscriber.isAvailable=false`. whisper.cpp v1.8.2 (`4979e04`) with `tiny.en` transcribed the upstream 11-second JFK WAV under an OS network-denial sandbox as the native controller account: 4.36 seconds wall time, 179,564,544 bytes peak RSS, one genuine 0–10.36-second segment. CPU build used no Metal/CoreML; native CPU BLAS was enabled. The TypeScript provider separately passed the same offline sample in 4.70 seconds. This English-only clean sample proves feasibility, not general accuracy or sustained throughput. Larger/multilingual models require separate resource and quality evaluation. The installed preview runs Linux as a different account; native results alone do not prove container or protected-preview acceptance.

A separate Linux amd64 CPU build also transcribed that sample as the actual preview account identity (`node`, UID/GID 1000) in a disposable Node 24 container: 6.04 seconds wall time, 267,325,440 bytes cgroup peak memory (includes the wrapper and file cache). It had no network, a read-only root/model, writable bounded temporary storage, two CPUs and a 512 MiB memory limit. GPU/CoreML/BLAS/OpenMP were disabled; two inference threads produced the same genuine segment. This proves engine/model access and offline work under that account, not installation into the active protected preview. No active service or controller was changed.

## Transports

HTTP and MCP call the same ExtractionService:

- Extraction automatically returns caption/transcript status and speech job IDs in `mediaTranscripts`.
- `POST /api/transcriptions` / `transcribe_media`: existing result, or explicit fresh speech with `fresh: true`; use extraction/asset IDs.
- `GET /api/transcriptions/:id` / `get_transcription`: per-media state, source, provider, real segments, errors and chunk counts.
- `POST /api/transcriptions/:id/cancel` / `cancel_transcription`: cancel queued/running work, retain bounded partial text.
- `GET /api/transcriptions/:id/export?format=text|srt|vtt`; MCP `get_transcription` accepts `format` (default `json`).
- `GET/POST /api/speech/settings`; MCP `get_speech_settings` / `set_speech_concurrency`.

`extract_media` and legacy `extract_youtube` remain compatible; their tool descriptions now disclose automatic cloud work. For one video, `get_extraction` also exposes recognized text through the legacy transcript section when source captions are absent. Per-media records are authoritative for progress and partial outcomes.

## Verification and remaining gates

Focused fixtures exercise caption preference, absent captions, no audio, digital silence, legacy states, multiple media owners, provider errors, genuine chunk offsets, partial failure, cancellation, concurrency changes, storage limits, persistent spending reservations, text-only exports and real HTTP/MCP SDK parity. Browser fixtures cover automatic updates, no-audio usability and concurrency controls at phone/desktop sizes.

Speech detection verification:

- A regression fixture overlays speech at a known offset on a generated instrumental track and checks that the same track alone yields no speech windows.
- The full [YouTube focus mix](https://www.youtube.com/watch?v=LVbUNRwpXzw) went through live acquisition and local detection. The service returned `no_speech` with zero provider calls and no text, SRT, or VTT export.
- A local speech-over-music mix produced one window. With a stub transcription provider, a cue 0.5 seconds into that window exported at 6.090 seconds on the original timeline in both SRT and VTT. This check used no Groq requests.

These issue #9 fixture outcomes do not establish current Groq entitlement or live YouTube acquisition. Live evidence requires a configured key and public captioned/captionless examples. At that stage, local-provider selection was pending actual mac13 service-account proof. Issue #20's measured comparison and optional provider are documented above; protected-preview installation remains a separate gate.

Observed locally on 9 November 2026, separately from fixtures:

- Real FFmpeg prepared a one-second generated silent WAV and classified its digital silence without uploading anything.
- Public [YouTube sample](https://www.youtube.com/watch?v=jNQXAC9IVRw) returned metadata and a reported 19-second duration; source-caption retrieval failed. Audio-only acquisition through the guarded proxy succeeded after correcting the duration-filter syntax. FFprobe measured 19.063583 seconds, and FFmpeg produced one non-silent chunk measuring 19.063563 seconds. Source and chunks were removed afterwards. No Groq upload was made.
- The installed yt-dlp 2026.08.19 parser accepted `duration<=?60` for missing/19-second durations and rejected 61 seconds. The earlier unsupported OR expression was an implementation bug, not evidence of a provider block.
- Earlier in the recovered implementation session, after credentials were configured: Groq recognition returned real segment timings; HTTP and MCP returned the same job/transcript; text/SRT/VTT exports matched; caption-first behavior passed for a video and Short; the browser updated automatically. These are recorded pre-reboot results, not freshly rerun provider checks. Credentials remain in ignored runtime configuration.

mac13 access, protected revision-labelled hosting and the feedback loop are being developed separately under issue #10. This work does not change that server or claim a protected review preview. Do not mark issue #9 accepted or ready for product review until live provider evidence, mac13 feasibility and the required preview are complete.

## PR preparation after reboot

The implementation is being published as a draft for issue #9. mac13 feasibility and protected preview validation remain deferred until issue #10 is ready; this PR does not complete or close #9. Recorded pre-reboot visual evidence: [phone fixture](evidence/speech-375.png), [desktop fixture](evidence/speech-1440.png). The current recovery pass reruns repository checks without making new cloud requests.
