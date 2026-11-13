# Main integration validation

Maintainer authorized merge on 13 November 2026. Integrated main 0cb96db8bbc428e8e0f3682495f54ce0d7087edf into the reviewed Substack head 7bc2296b45faec01061f5d26b7ff0f4b72c003e1. This record belongs to the resulting merge-resolution commit.

All seven adapters remain registered: YouTube, Instagram, LinkedIn, Threads, X, TikTok and Substack. Explicit platform hosts precede generic Substack custom-domain candidates; a regression test prevents Instagram /p/ URLs being intercepted. Contract unions retain both schema versions, every platform's fields/roles and Substack document exports. Main's validated HTTPS resource-origin handling is preserved. LinkedIn sections, Threads conversations/audio and Instagram/X/TikTok views remain covered.

The Substack UI retains mixed-media order, global image numbering, independent audio playback, comments and full retained reads. Source-quality copy is specific to Substack; the shared transcript panel does not duplicate its per-asset controls. Existing image retry behavior remains. Browser assertions verify these decisions alongside the other platform flows.

## Validation

Full npm run check passed on the resolved integration using Node 24.20.0, npm 11.20.0 and PLAYWRIGHT_PORT=59133: typecheck, lint, formatting, 307 unit/integration tests in 35 files, eight notification tests, five egress tests, production build, 43 browser tests and secret scan. The fixture download proxy diagnostics and large-bundle advisory remain informational; all assertions passed.

Updated fixture screenshots: [320px](media-fixture-320.png), [375px](media-fixture-375.png), [1440px](media-fixture-1440.png). The 320px result was visually inspected for media order, image numbering, audio fit, accurate quality copy and removal of duplicate speech controls.

Provider results in the main [QA report](README.md), [public resource proof](protected-client.json) and [approved live speech proof](speech-live.json) retain their original revisions. This integration check does not claim fresh live-provider coverage. The larger S10 video timeout, native-client acceptance and missing public sample classes remain documented limitations. No credentials were committed; the copied environment remains ignored.
