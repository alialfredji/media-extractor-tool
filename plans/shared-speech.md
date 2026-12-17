# Implement shared backend transcription and prove optional local speech feasibility

Issue #18 status (11 November 2026): shared speech PR #16 and preview PR #13 are merged. The seven platform issues remain unordered; metadata/parser work may proceed independently. Selected asset/source identity, owned per-asset captions, proxy-bound Groq and durable preview budget integration are documented in [the integration evidence](../docs/issue-18-verification.md). Only dependent speech acceptance is gated on that integration and live proof. Audio-only assets are explicitly deferred until a platform selects that bounded slice; local engines are separate issue #20. No platform is enabled or capacity raised here.

Prepared 9 November 2026. This is a shared dependency for the eight platform plans, not a platform adapter or proof of live availability. Start from current main in branch `shared/backend-speech` and an isolated worktree; record owner/base SHA/files before work. You are not alone: do not revert others. Coordinate shared schema, service, UI, registry and lockfile changes.

Read README, AGENTS, CONTRIBUTING, docs/platform-development.md and docs/platform-roadmap.md. Own backend speech/provider code and focused tests; propose exact paths within the existing `apps/server/` workspace. Reuse ExtractionService, jobs, artifact storage, HTTP/MCP validation and safety limits. Keep legacy extract_youtube and generic extract_media working.

## Execution

1. Freeze minimal per-media transcript/job contract, independent caption/audio/speech states, provider availability, genuine segment timing and errors. Do not treat legacy not_applicable as proof that video has no transcribable audio.
2. Preserve caption-first behavior. Resolve accessible audio from extraction/media IDs; prefer audio-only acquisition, otherwise bounded direct/yt-dlp media plus FFmpeg. No caller-supplied arbitrary download URL. Preserve subprocess egress controls.
3. Implement Groq whisper-large-v3-turbo behind a small provider interface. Verify current entitlement, limits, accepted formats and timing behavior before execution; historical price/limit text below is not current verification. Keep secrets server-side. Bound concurrency, audio duration, cost, chunk sizes and retention; propagate cancellation.
4. Merge real chunk timings with offsets; retain partial failure and transcript/media identity. Expose text first, SRT/VTT only with genuine timings. HTTP and MCP use identical service methods; add transcript operations only as needed, without duplicate legacy tools. UI reports progress and source/provider.
5. After cloud baseline, prove a short local-file transcription as the actual server service account before implementing one optional local provider. Compare whisper.cpp and Apple SpeechAnalyzer feasibility; inspect actual hardware/macOS/models. No assumed Apple acceleration inside Linux Docker. Use the personal-server skill for server operations. Keep a focused native helper private if needed. Local-only configuration must never silently upload to cloud.

## Acceptance

- [ ] Captioned and captionless video, no audio, no speech, multi-video ownership, oversized/long input, provider rejection, missing credentials, partial chunks and cancellation have distinct truthful outcomes.
- [ ] Genuine timing retained; no fabricated segment/word offsets; metadata survives speech failure.
- [ ] Browser/HTTP and actual MCP client obtain the same transcript and job state without an iPhone/open browser.
- [ ] Provider availability and local-only/cloud fallback are explicit; limits and cleanup verified.
- [ ] npm run check passes with YouTube regressions; fixture outcomes and live provider/service-account evidence reported separately.
- [ ] One short PR links a verification record with samples, manual steps, known limits and a protected working preview at PR head SHA. Follow the shared preview/review issue; the maintainer approves before merge.

## Complete speech design from source roadmap

## 5. Downloading and transcription are different pipelines

### What the tools actually do

| Tool                                  | Responsibility                                                                           | Does it produce speech text?                                                                                                  |
| ------------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Platform adapter                      | Resolve identity, fetch public sources, parse data and discover media/caption references | Only by retrieving a transcript/caption already exposed                                                                       |
| Undici/Node HTTP downloader           | Fetch and store a known image/video URL, validating redirects, size and file type        | No                                                                                                                            |
| yt-dlp                                | Resolve a platform page into downloadable media streams and download them                | Not speech recognition; it can retrieve captions where available, but the current app's main caption path is adapter-specific |
| FFmpeg                                | Merge/remux streams, extract audio, convert formats, split audio for upload              | No                                                                                                                            |
| Apple SpeechTranscriber               | Turn downloaded media's speech into text on supported iOS devices                        | Yes; current native social-video fallback                                                                                     |
| Groq Whisper `whisper-large-v3-turbo` | Turn uploaded audio into text                                                            | Yes; current backend route accepts audio uploads up to 25 MB, but does not resolve social URLs                                |

### Recommended shared backend sequence

1. Extract public data and discover media/caption references.
2. Return metadata quickly, including per-feature availability. Do not download every full video automatically.
3. On transcript request, prefer an available platform transcript/caption. Preserve its actual language/timing and provenance.
4. If missing, resolve an audio stream or download accessible media with yt-dlp/direct HTTP. The transcript job should not require a user to download a full video first when an audio-only source is available.
5. Use FFmpeg to obtain supported audio; split oversized/long audio into bounded chunks.
6. Send audio to the configured speech provider. Integrate Groq `whisper-large-v3-turbo` as a required provider; local providers are optional additions. Keep the provider key on the server.
7. Merge chunk results with corrected offsets if real timing was returned. Preserve partial failures; never invent word/segment timestamps.
8. Store a transcript result linked to the exact media ID, with method, language and capture time. Offer plain text first; offer SRT/VTT only when genuine timed segments exist.

Caption text and machine speech recognition can differ. Return which method produced the result and allow an explicit fresh speech-transcription request when useful.

### Speech providers: keep flexibility small

The service accepts an audio file and optional language, progress and cancellation inputs; each provider returns the same transcript shape with text, language, real segments if available, provider/model and errors. The HTTP and MCP layers do not depend on a particular provider. Use explicit dispatch to installed adapters; no provider-plugin framework is needed.

| Provider                                     | Value                                                                                              | Cost and deployment boundary                                                                                                                                                                                                                                       | Priority                                                |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------- |
| **Groq Whisper Large v3 Turbo**              | Straightforward cloud baseline, portable across operating systems                                  | Published price checked 2026-10-22: **$0.04/audio hour**, with a 10-second minimum billed request. Free-tier quotas may suffice for small use but are not unlimited. Audio leaves the server. Current app route imposes 25 MB even where provider plans allow more | Required first integration                              |
| **whisper.cpp**                              | Local Whisper inference, cross-platform, optimized for Apple Silicon; CPU operation also available | No hosted per-minute API fee; requires downloaded model files, RAM, disk and compute. macOS Metal/Core ML acceleration needs a native host process; do not assume Apple's GPU acceleration inside Linux Docker                                                     | First local candidate after baseline                    |
| **Apple SpeechAnalyzer / SpeechTranscriber** | Reuse the same family of on-device speech technology used by the native iOS app                    | Native macOS 26+ helper with supported hardware, language assets and runtime availability checks. No per-minute speech API billing; platform-specific. The Expo/iOS module itself cannot simply be imported by Node or a Linux container                           | Focused server feasibility check, then optional adapter |

Sources: [Groq speech-to-text pricing, formats and limits](https://console.groq.com/docs/speech-to-text), [whisper.cpp platforms and acceleration](https://github.com/ggml-org/whisper.cpp), [Apple SpeechAnalyzer model and file-transcription explanation](https://developer.apple.com/videos/play/wwdc2025/277/), [Apple SpeechTranscriber reference](https://developer.apple.com/documentation/speech/speechtranscriber). Prices and availability can change. No accuracy/speed winner is claimed without comparing representative files on the target host.

For initial configuration, support a deployment default such as `SPEECH_PROVIDER=groq` and a choice among installed/configured providers. Caption-first behavior applies regardless of that choice. Add per-request override only if needed, with the same setting in HTTP and MCP. Report configured/available/unavailable providers and reasons. A deployment configured for local-only must not silently upload audio to Groq after a local failure; cloud fallback must be explicitly enabled.

The server hardware, installed macOS, model/language availability and unattended native execution have **not** been checked in this review. Prove a short local-file transcription under the actual service account before selecting Apple speech. If the web backend remains containerized, use one private host-native worker managed by launchd and reachable through the existing host-service pattern. It receives bounded jobs/files from the backend; it is not another public extraction API. Keep Groq as the portable option for GitHub users, and document local-model installation separately.

## Linked execution dependencies

Protected preview/review prerequisite: https://github.com/alialfredji/media-extractor-tool/issues/10. Baseline: https://github.com/alialfredji/media-extractor-tool/issues/8.
