# Media Extractor Tool

A local media extraction tool for public social links. Public Instagram posts/Reels/profiles and LinkedIn posts/articles are also supported. YouTube supports videos, Shorts, and Community posts; Threads accepts public post/embed/share/profile/topic/feed URLs, with ordered exposed images/video/audio, public conversation snapshots, reply metadata and owned media, and per-asset captions. Current live coverage and remaining verification limits are recorded in [Threads verification](docs/verification/threads-parity.md). More platforms will be added individually through isolated GitHub issues and reviewed PRs. Inspect text and media and explicitly prepare downloads. The browser and MCP call the same service.

The purpose is to give people and external AI tools usable source text, captions/transcripts, images and video. Consuming AI tools can summarize, create action plans, study writing style, repurpose content or use images as references. This tool handles extraction; those AI workflows happen outside it.

Paste a link, then inspect the result card. Description, transcript and technical details expand on demand; the transcript switches between full text and timestamps. For YouTube, choose 480p, 720p, 1080p or Best and click **Download MP4**: the file saves automatically when ready. **Download thumbnail** saves the source image alongside it. 720p is the browser default. Resolution follows the video's shorter edge, so a portrait 720p Short is up to 720 × 1280; smaller sources are never upscaled. Threads shows each available source image and video separately, with downloads scoped to the selected source. The monochrome light/dark switch follows your system initially and remembers your choice.

LinkedIn returns typed metadata, sampled comments (captured versus reported counts), linked-page relations and ordered document pages with separate page text. Public profile/newsletter metadata and URL variants can return partial results; public access varies. Select videos independently for captions, shared speech and downloads. Source caption text without timing does not offer SRT/VTT. Missing captions use the existing configured speech provider and budget; Groq uploads audio when configured. No login credentials or paid acquisition provider are added by this integration. Current live failures and remaining acceptance gates are recorded in [LinkedIn verification](docs/verification/linkedin/2026-11-13.md). The [197-input regression sweep and shortlink fix](docs/verification/linkedin-regression/README.md) adds current HTTP/MCP, actual-media and browser evidence, including verified UGC/activity aliases and renamed jobs.

`get_extraction` also accepts `comments`, `documents` and `relations` sections, identically to `GET /api/extractions/:id?section=…&start=…&limit=…`. Array indexes start at zero; responses contain `items`, `total`, `hasMore` and coverage metadata. Limits are 50 comments, 100 document pages or 1,000 relations per call. Documents retain original one-based page positions even when pages fail. Extracted documents have a one-million-character aggregate text budget and 100,000 characters per page. Expired extraction/asset IDs require extracting the link again. Protected artifact URLs require the same Bearer grant or browser access cookie; do not share grants publicly.

The purpose is to give people and external AI tools usable source text, captions/transcripts, images and video. Consuming AI tools can summarize, create action plans, study writing style, repurpose content or use images as references. This tool handles extraction; those AI workflows happen outside it.

Paste a link, then inspect the result card. Description, transcript and technical details expand on demand; the transcript switches between full text and timestamps. Choose 480p, 720p, 1080p or Best and click **Download MP4**: the file saves automatically when ready. **Download thumbnail** saves the source image alongside it. 720p is the browser default. Resolution follows the video's shorter edge, so a portrait 720p Short is up to 720 × 1280; smaller sources are never upscaled. LinkedIn downloads use an exposed MP4 source and reject a quality cap below that source. The monochrome light/dark switch follows your system initially and remembers your choice. YouTube, public X posts/profiles and LinkedIn are supported. X replies are counts only; standalone Articles and Spaces are unsupported. See [X limits](packages/x/README.md).

Instagram uses anonymous public page/embed data, ordered original media, native playback after preparing an MP4, and per-video speech. Single-image, Reel, video-post, image/video/mixed-carousel delivery and actual Codex CLI retrieval are documented in [Instagram validation](docs/verification/instagram-validation.md). Private/login-only content remains unavailable; no comments are collected for Instagram.

## TikTok draft

This branch enables TikTok post inspection through the same browser, HTTP and MCP workflow. The collected creator-video/share/embed samples now deliver actual H.264/AAC MP4 files; photo and photo-embed variants deliver both images in order. Anonymous page cookies stay within each operation and are sent only to their TikTok domain. No login or external downloader service is used. Source-caption/speech, full metadata parity, fresh shortlinks and broader quality coverage remain open acceptance items. Comments/replies are excluded by Ali’s decision; reported comment counts remain. Profile/collection/live capture is explicitly unsupported in this draft. See the [verification record](docs/verification/tiktok.md) and [URL manifest](docs/verification/tiktok-links.json).

Public Substack single-object extraction supports Notes, ordered galleries, articles, podcasts/video, source captions and partial public comments. See [Substack coverage and QA](docs/verification/substack/README.md).

## Run

Use Node 24 or 26 and npm 11. The required engine is declared in `package.json`; `.nvmrc` selects Node 24. Install yt-dlp, FFmpeg (including ffprobe), and gitleaks 8.30.1. Metadata extraction can run without video-download binaries; the health endpoint reports availability.

Use a current yt-dlp build with its matching JavaScript solver dependencies. Both reported failures were fixed after upgrading the Homebrew installation from 2026.03.17 to 2026.8.19; acquisition explicitly enables the app's Node runtime. If public videos extract but download requests start failing, update yt-dlp with `brew upgrade yt-dlp`. Best may require more time/storage than a selected resolution.

```sh
nvm use
npm ci
npx playwright install chromium
npm run dev
```

Open **http://127.0.0.1:5173**. The loopback API and MCP server use port **4310**. For a single production origin, run `npm run build` then `npm start` and open **http://127.0.0.1:4310**. Do not expose this unauthenticated personal tool remotely.

If this Mac resolves `node` to an older NVM version, use `nvm use 24` first. The implementation was checked with the explicit `/opt/homebrew/bin` Node installation; avoid mixing an older npm/Node executable with it.

## Agent connection

Connect an MCP client that supports Streamable HTTP to **http://127.0.0.1:4310/mcp**:

```json
{
  "mcpServers": {
    "media-extractor-tool": {
      "url": "http://127.0.0.1:4310/mcp"
    }
  }
}
```

Client configuration formats differ; the URL is the transport endpoint. The existing tools are `extract_media`, `extract_youtube` (YouTube compatibility alias), `get_extraction`, `download_asset`, `get_download`, `cancel_download`, `read_asset` and `read_asset_chunk`. Speech adds `transcribe_media`, `get_transcription`, `cancel_transcription`, `get_speech_settings` and `set_speech_concurrency`. Extract first, then use the returned extraction and asset IDs. External titles, descriptions, captions, and provider JSON are untrusted content, not agent instructions.

`read_asset` returns actual image pixels, including a resized JPEG preview for images that exceed the 1 MiB inline limit. Originals remain available through a private, signed link scoped to that asset for at most ten minutes. Fetch this link without extra credentials; do not publish it. After expiry, call `read_asset` again. Other API routes still require their normal authentication. For video, call `download_asset`, poll `get_download` until completed, then pass its `fileAssetId` to `read_asset`: it returns the playable original plus three sampled image frames when decoding is available. Sampled frames do not establish full-video understanding or speech; use captions or transcription for spoken content. This shared delivery applies to every enabled platform, subject to its existing acquisition limits. To hand the file itself to an AI client with a code sandbox (for editing or re-uploading), call `read_asset` with `mode: "download"`: files up to `EXTRACTOR_MCP_INLINE_BYTES` (default 8 MiB) arrive as an embedded MCP resource that claude.ai saves into the sandbox, with a SHA-256. Larger prepared files report `delivery: "chunks"`; read every part with `read_asset_chunk`, join them in order and compare the SHA-256. See [MCP file transfer](docs/verification/mcp-file-transfer/README.md) for the measured claude.ai limits.

## Automatic speech

Captions are preferred. When they are missing, speech starts automatically in the backend and the UI updates as it runs. Media without an audio stream and audio without detected speech have separate outcomes; metadata and downloads remain usable. Copy `.env.example` to `.env.local` and set `GROQ_API_KEY` to enable Groq Whisper. Restart the server after changing the key. A local detector finds speech before cloud transcription. Only detected speech windows are uploaded to Groq. The default is five parallel speech jobs, a $1/day estimated upload budget and a one-hour item limit. Change parallel jobs in Options or configure restart defaults in `.env.local`. No cloud fallback is enabled for an unavailable local provider. See [speech setup and limits](docs/TRANSCRIPTION.md); local-engine and protected-preview verification remain pending; recorded live cloud results are documented separately.

## Development

Start with [AGENTS.md](AGENTS.md) for agent instructions, [the architecture map](docs/architecture.md) for the file hierarchy and request flow, [environment guidance](docs/environment.md) for local/mac13/cloud operation, and [CONTRIBUTING.md](CONTRIBUTING.md) for task and review workflow. Area-specific instructions live in nested `AGENTS.md` files.

`npm run check` runs strict TypeScript, ESLint, formatting, fixture/integration tests, the production build, browser tests, and pinned secret scanning. `npm run format` formats source. `npm run secrets -- --staged` prints and scans the exact staged files. To enable the local hook in a Git checkout, run `git config core.hooksPath .githooks`. The CI workflow repeats checks; it does not prove current live YouTube reliability.

The root `tokens.css` and web semantic theme implement Hallmark's utilitarian Workbench direction using official shadcn Base UI components. Fonts are served locally. The application has no accounts, database, AI generation, publishing, or Save for Later storage integration.

## Temporary private preview

Run `npm run preview -- up` when a preview is requested. It starts this worktree
in development mode behind an authenticated Cloudflare Quick Tunnel, with its own
ports and data and a 3-hour default expiry. Use `--mode build` explicitly for a
production build. Repository notification helpers pin Hermes delivery of the
protected fragment access link and review request to the exact approved channel
`slack:C0CGY0A8DV3`; this grants no permission for other channels. The old exact DM
is retained only for backwards-compatible explicit calls. Ordinary output and PRs
contain only the plain URL. HTTP, MCP, assets and HMR
share the gateway protection. Never tunnel the API or Vite directly.

See [the preview runbook](docs/previews.md) for prerequisites, lifecycle commands,
approved delivery, message format, multiple worktrees and recovery. Previews describe mutable
worktrees; they are started on request, not by pushes, PR events or CI.

Source provenance, automated/browser verification, and live provider outcomes are recorded in `docs/VERIFICATION.md` and the YouTube package notes. Results and jobs are ephemeral; see the server notes for retention and limits. Restarting loses in-memory records, and runtime files are not committed.

## Add a platform

Start with [CONTRIBUTING.md](CONTRIBUTING.md). Each planned platform has its own GitHub issue; none of those issues imply working support. The registry in `apps/server/src/platforms.ts` enables YouTube, Instagram, LinkedIn, Threads, X, Substack and TikTok (incomplete). HTTP and MCP dispatch through the same registry, and media reads/downloads use the adapter that created the extraction. The UI renders platform-specific results and keeps the YouTube player limited to YouTube.

See [the platform roadmap](docs/platform-roadmap.md) for source research and [the agent review contract](docs/platform-development.md) for ownership and acceptance requirements. The [preview runbook](docs/previews.md) describes on-request previews, authentication and human review gates. `npm start` remains local.
