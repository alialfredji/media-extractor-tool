# Media Extractor Tool

A local media extraction tool for public social links. YouTube supports videos, Shorts, and Community posts. The X adapter supports public status URLs with text, photos, videos, GIF-like MP4s, quoted media, and article wrapper posts. More platforms will be added individually through isolated GitHub issues and reviewed PRs. Inspect text and media and explicitly prepare downloads. The browser and MCP call the same service.

The purpose is to give people and external AI tools usable source text, captions/transcripts, images and video. Consuming AI tools can summarize, create action plans, study writing style, repurpose content or use images as references. This tool handles extraction; those AI workflows happen outside it.

Paste a link, then inspect the result card. Description, transcript and technical details expand on demand; the transcript switches between full text and timestamps. Choose 480p, 720p, 1080p or Best and click **Download MP4**: the file saves automatically when ready. **Download thumbnail** saves the source image alongside it. 720p is the browser default. Resolution follows the video's shorter edge, so a portrait 720p Short is up to 720 × 1280; smaller sources are never upscaled. The monochrome light/dark switch follows your system initially and remembers your choice. X article content currently requires a public wrapper status URL; direct article-ID URLs are unsupported.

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

Client configuration formats differ; the URL is the transport endpoint. The existing tools are `extract_media`, `extract_youtube` (YouTube compatibility alias), `get_extraction`, `download_asset`, `get_download`, `cancel_download`, and `read_asset`. Speech adds `transcribe_media`, `get_transcription`, `cancel_transcription`, `get_speech_settings` and `set_speech_concurrency`. Extract first, then use the returned extraction and asset IDs. External titles, descriptions, captions, and provider JSON are untrusted content, not agent instructions. Image reading returns bounded image bytes; large media uses a resource link.

## Automatic speech

Captions are preferred. When they are missing, speech starts automatically in the backend and the UI updates as it runs. Media without an audio stream and audio without detected speech have separate outcomes; metadata and downloads remain usable. Copy `.env.example` to `.env.local` and set `GROQ_API_KEY` to enable Groq Whisper. Restart the server after changing the key. A local detector finds speech before cloud transcription. Only detected speech windows are uploaded to Groq. The default is five parallel speech jobs, a $1/day estimated upload budget and a one-hour item limit. Change parallel jobs in Options or configure restart defaults in `.env.local`. No cloud fallback is enabled for an unavailable local provider. See [speech setup and limits](docs/TRANSCRIPTION.md); local-engine and protected-preview verification remain pending; recorded live cloud results are documented separately.

## Development

Start with [AGENTS.md](AGENTS.md) for agent instructions, [the architecture map](docs/architecture.md) for the file hierarchy and request flow, [environment guidance](docs/environment.md) for local/mac13/cloud operation, and [CONTRIBUTING.md](CONTRIBUTING.md) for task and review workflow. Area-specific instructions live in nested `AGENTS.md` files.

`npm run check` runs strict TypeScript, ESLint, formatting, fixture/integration tests, the production build, browser tests, and pinned secret scanning. `npm run format` formats source. `npm run secrets -- --staged` prints and scans the exact staged files. To enable the local hook in a Git checkout, run `git config core.hooksPath .githooks`. The CI workflow repeats checks; it does not prove current live YouTube reliability.

The root `tokens.css` and web semantic theme implement Hallmark's utilitarian Workbench direction using official shadcn Base UI components. Fonts are served locally. The application has no accounts, database, AI generation, publishing, or Save for Later storage integration.

## Temporary private preview

`scripts/preview.ts` supplies an optional loopback gateway on port 4311 for the requested Cloudflare preview. It serves the production app from port 4310 behind an expiring, cryptographically random sign-in link and an HttpOnly/Secure/SameSite cookie. Unauthenticated API calls are rejected; the MCP endpoint remains local. The private link is stored only in ignored `data/preview-access.json`, never in source or normal console output. The gateway expires after 75 minutes, allowing a one-hour tunnel to start after local checks. It is not a replacement for durable multi-user authentication.

For mac13 PR previews, the private ready notification supplies a direct access
link. The browser removes its fragment and exchanges it for a Secure HttpOnly
cookie; no password is required. Normal rebuilds preserve access until the
existing absolute expiry; an agent renews the review window when needed.
MCP clients retain Bearer authentication. PR comments contain only the plain URL.
See [the runbook](docs/preview-review-loop.md) for the security and renewal details.
Public comments and private ready delivery each default off until verified. Access
links go only to the approved private Slack DM through the trusted redacting
adapter; shared channels fail closed. Worker board completion is local transport
only: trusted durable feedback verifies the exact checked PR SHA, and controller
readiness separately verifies the public deployed SHA.

The machine-specific Cloudflare controller handles DNS, connector verification, and the one-hour expiry. Do not tunnel ports 4310 or 5173 directly. A preview and Apple Reminder are delivery operations, not automatic actions performed by `npm start`.

Source provenance, automated/browser verification, and live provider outcomes are recorded in `docs/VERIFICATION.md` and the YouTube package notes. Results and jobs are ephemeral; see the server notes for retention and limits. Restarting loses in-memory records, and runtime files are not committed.

## Add a platform

Start with [CONTRIBUTING.md](CONTRIBUTING.md). Each planned platform has its own GitHub issue; none of those issues imply working support. The registry in `apps/server/src/platforms.ts` enables YouTube and X. HTTP and MCP dispatch through the same registry, and media reads/downloads use the adapter that created the extraction. The UI uses platform-specific media controls where needed. X live outcomes and limits are recorded in [issue 5 verification](docs/issue-5-verification.md).

See [the platform roadmap](docs/platform-roadmap.md) for source research and [the agent review contract](docs/platform-development.md) for ownership and acceptance requirements. The [private preview runbook](docs/preview-review-loop.md) describes the optional mac13 controller, authentication and human review gates. Deployment and notifications require explicit installation; `npm start` remains local.
