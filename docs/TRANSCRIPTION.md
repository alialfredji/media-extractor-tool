# Shared speech — issues #9 and #18

Issue #18 integration: Codex, orchestrated by Hermes; base `188e563`, branch `feat/issue-18-shared-speech`. PR #16 and PR #13 are merged. Historical issue #9 results below remain evidence for that revision, not this worktree’s live provider verification. See [issue 18 verification](issue-18-verification.md).

## Behavior

Source captions take precedence. Adapters may attach bounded source captions directly to each video asset as `captions` (one million text characters, 20,000 real segments). `source.id` retains provider asset identity while the service replaces the public `id`; `source.owner` identifies `root` or `related` ownership. Video and audio adapter calls receive the selected stored `asset`. Adapters must validate source identifiers and URLs. A single root video can still use the legacy extraction transcript. Multiple videos require explicit asset captions; related media never inherits root captions or follows root speech. Explicit owned related captions remain available.

Each source video gets a `mediaTranscripts` entry with its extraction and asset IDs. Missing or failed captions automatically queue speech while metadata returns promptly. Linked videos in Community posts do not become root speech. A legacy `not_applicable` value on a video does not establish that it has no audio.

Audio acquisition prefers audio-only native HTTPS formats through the existing validated YouTube proxy; a bounded media fallback permits checking whether the file actually has an audio stream. Local FFprobe/FFmpeg inspect the source and decode 16 kHz mono PCM audio in chunks of up to five minutes and 20 MiB. Bundled Silero v5 checks each chunk locally before Groq sees it. Only detected speech windows with short padding are uploaded, at most 480 windows per item. Each window keeps its original source offset. The model runs through Sherpa ONNX, installed with `npm ci`. Unknown/invalid or excessive duration is rejected. No arbitrary caller download URL or path is accepted. Audio/chunks are removed after success, failure, cancellation or shutdown; abandoned work directories are removed on startup.

`no_audio` means a probed file has no audio stream. `no_speech` means the detector found no speech windows, or recognition returned no text. When the detector finds no speech, the app makes no Groq request and offers no transcript export. The detector can miss faint voices under louder music. Detector failures are reported separately as processing errors. Source metadata survives these outcomes and independent provider failures.

Chunk segments retain genuine provider times plus their source offset. No word or segment times are synthesized. Missing chunks remain missing; partial text is labelled partial. Plain text is always preferred; SRT/VTT is offered only when actual segments exist. Text-only recognition does not gain invented timing. Captions remain available when explicitly requesting fresh speech.

## Configuration

Use Node 24/26 and npm 11. Copy `.env.example` to `.env.local` in this worktree and set `GROQ_API_KEY`. The backend loads this file at startup; restart after changes. Alternatively set `GROQ_API_KEY_FILE` to a bounded server-only credential file; configuring both sources fails. Keys remain server-side and are not returned by settings or MCP. Do not use a `VITE_` secret.

- `SPEECH_PROVIDER=groq`: `whisper-large-v3-turbo`. An uninstalled provider (including a local-only configuration) reports unavailable and never silently switches to Groq.
- `SPEECH_CONCURRENCY=5`: configurable from 1–20. The browser's Options → Speech jobs in parallel and MCP `set_speech_concurrency` change the current server session. Lowering the limit lets existing jobs finish. Use the environment setting for restart persistence.
- `SPEECH_DAILY_BUDGET_USD=1`: conservative estimated upload reservations per UTC day. Zero prevents cloud submissions. `SPEECH_BUDGET_DIR/speech-budget.json` survives restarts (local default `data/speech-budget.json`); do not delete it to reset temporary files. Failed/ambiguous submissions retain their reservation because the provider may have billed them. Automatic retries are disabled. A corrupt ledger fails closed.
- `SPEECH_MAX_DURATION_SECONDS=3600`: default one hour per item, configurable up to four hours. Acquisition is capped at 128 MiB, and speech jobs at 30 minutes wall time. Up to 50 waiting jobs and 500 retained speech records are allowed; extraction retention bounds the records further.

The app reserves scratch space before processing against the shared storage limit (2 GiB locally; preview `EXTRACTOR_MAX_ARTIFACT_BYTES` is 1 GiB against 1536 MiB scratch tmpfs), including source and decoded chunks. Server-only `EXTRACTOR_MAX_DOWNLOAD_BYTES` defaults to 512 MiB locally and is 128 MiB in preview Compose; conversion still reserves twice that limit (256 MiB in preview). Runtime validation requires a positive safe integer no larger than 512 MiB and a conversion reservation that fits the aggregate cap. Larger preview downloads must use a lower quality or fail within the existing limit.

Each speech job reserves 128 MiB source + `ceil(maxDurationSeconds × 32000)` PCM bytes + 1 MiB overhead: 250,466,304 bytes (about 238.9 MiB) at the actual 3600-second default, or 596,066,304 bytes (about 568.5 MiB) at the four-hour maximum. A retained 128 MiB download plus one 256 MiB conversion reservation fits with two default-duration speech jobs (about 861.7 MiB total), or one maximum-duration speech job (about 952.5 MiB). Three default-duration speech jobs plus those download allocations exceed 1 GiB and are rejected by the unchanged aggregate accounting. Five configured speech workers do not guarantee five simultaneous jobs plus downloads; retained artifacts and duration reservations reduce effective concurrency. The aggregate cap retains 512 MiB of tmpfs margin. Use one backend process per isolated runtime/data directory. Download concurrency remains independent.

The estimate uses Groq's published $0.04/audio-hour and 10-second minimum per request, checked 9 November 2026: [Groq speech documentation](https://console.groq.com/docs/speech-to-text). This is an application estimate, not a provider billing cap. Account quotas and pricing can change. Provider settings distinguish configured credentials from verified live entitlement.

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

These fixture outcomes do not establish current Groq entitlement or live YouTube acquisition. Live evidence requires a configured key and public captioned/captionless examples. Local-provider selection is intentionally pending the actual server service-account proof. Compare whisper.cpp and Apple SpeechAnalyzer on the server hardware/macOS before installing or claiming either adapter.

Observed locally on 9 November 2026, separately from fixtures:

- Real FFmpeg prepared a one-second generated silent WAV and classified its digital silence without uploading anything.
- Public [YouTube sample](https://www.youtube.com/watch?v=jNQXAC9IVRw) returned metadata and a reported 19-second duration; source-caption retrieval failed. Audio-only acquisition through the guarded proxy succeeded after correcting the duration-filter syntax. FFprobe measured 19.063583 seconds, and FFmpeg produced one non-silent chunk measuring 19.063563 seconds. Source and chunks were removed afterwards. No Groq upload was made.
- The installed yt-dlp 2026.08.19 parser accepted `duration<=?60` for missing/19-second durations and rejected 61 seconds. The earlier unsupported OR expression was an implementation bug, not evidence of a provider block.
- Earlier in the recovered implementation session, after credentials were configured: Groq recognition returned real segment timings; HTTP and MCP returned the same job/transcript; text/SRT/VTT exports matched; caption-first behavior passed for a video and Short; the browser updated automatically. These are recorded pre-reboot results, not freshly rerun provider checks. Credentials remain in ignored runtime configuration.

PR #13 merged the protected preview implementation. The November 11 issue #18 inspection found the dedicated LaunchAgent references trusted revision `44ba79998124465a6e35cf4c634982292f2d9a39`; its Compose and relay lack speech wiring. This is read-only code/plist evidence, not a fresh serving or scheduler-health probe. No credentials were inspected or runtime changed.

Captionless speech, actual exports, no-speech behavior and cancellation still require revision-matched protected browser/HTTP/MCP proof after an independently reviewed, explicitly authorized trusted installation. Two genuine feedback/revision/private-link receipt cycles remain outstanding. Local speech-engine feasibility is tracked separately in #20 and does not block this Groq integration. Audio-only assets remain deferred until a platform slice selects them.
