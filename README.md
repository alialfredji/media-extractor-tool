# Media Extractor Tool

A local media extraction tool for public social links. YouTube supports videos, Shorts, and Community posts; Substack supports public posts, Notes, and their available media. More platforms will be added individually through isolated GitHub issues and reviewed PRs. Inspect text and media and explicitly prepare downloads. The browser and MCP call the same service.

The purpose is to give people and external AI tools usable source text, captions/transcripts, images and video. Consuming AI tools can summarize, create action plans, study writing style, repurpose content or use images as references. This tool handles extraction; those AI workflows happen outside it.

Paste a link, then inspect the result card. Description, transcript and technical details expand on demand; the transcript switches between full text and timestamps. For YouTube videos, choose 480p, 720p, 1080p or Best and click **Download MP4**: the file saves automatically when ready. **Download thumbnail** saves the source image alongside it. 720p is the browser default. Resolution follows the video's shorter edge, so a portrait 720p Short is up to 720 × 1280; smaller sources are never upscaled. The monochrome light/dark switch follows your system initially and remembers your choice.

For Substack, public `@writer/p-ID` and `/home/post/p-ID` links resolve to the publication article when the redirected post identity matches. Public Notes can expose a root video attachment; public podcast and native video assets remain separate selections. Source podcast captions appear only on the matching audio upload and a video explicitly linked as its source. External YouTube embeds remain links. Subscriber and paid posts expose only provider-public preview text, cover images, and audio explicitly flagged as a public preview and bound to that post. Restricted body, captions, and other media still require source access. A listed media asset still needs successful preparation before its bytes can be downloaded.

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

Run `npm run preview -- up` when a preview is requested. It starts this worktree
in development mode behind an authenticated Cloudflare Quick Tunnel, with its own
ports and data and a 3-hour default expiry. Use `--mode build` explicitly for a
production build. The private Hermes notification contains the fragment access
link; ordinary output and PRs contain only the plain URL. HTTP, MCP, assets and HMR
share the gateway protection. Never tunnel the API or Vite directly.

See [the preview runbook](docs/previews.md) for prerequisites, lifecycle commands,
private delivery, multiple worktrees and recovery. Previews describe mutable
worktrees; they are started on request, not by pushes, PR events or CI.

Source provenance, automated/browser verification, and live provider outcomes are recorded in `docs/VERIFICATION.md` and the YouTube package notes. Results and jobs are ephemeral; see the server notes for retention and limits. Restarting loses in-memory records, and runtime files are not committed.

## Add a platform

Start with [CONTRIBUTING.md](CONTRIBUTING.md). Each planned platform has its own GitHub issue; none of those issues imply working support. The registry in `apps/server/src/platforms.ts` enables YouTube and Substack. HTTP and MCP dispatch through the same registry, and media reads/downloads use the adapter that created the extraction. The UI renders results by platform.

See [the platform roadmap](docs/platform-roadmap.md) for source research and [the agent review contract](docs/platform-development.md) for ownership and acceptance requirements. The [preview runbook](docs/previews.md) describes on-request previews, authentication and human review gates. `npm start` remains local.
