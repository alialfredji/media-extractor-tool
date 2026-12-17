# Media Extractor Tool

Paste a public social link and get its text, captions or transcript, images and video.

- For people and AI tools that need usable source material from a post or video.
- Works in the browser and over MCP. Both call the same service.
- This tool only extracts. Summaries, rewrites and other AI work happen outside it.
- Runs locally. Do not expose it to the internet without protection.

Supported: YouTube, Instagram, LinkedIn, Threads, X, Substack and TikTok (TikTok is a draft and incomplete).
Public content only. No logins. See [platform support](docs/platforms.md) for what each one returns and its limits.

## Quick start

You need Node 24 or 26, npm 11, yt-dlp, FFmpeg (with ffprobe) and gitleaks 8.30.1.
Metadata works without yt-dlp and FFmpeg. Downloads need them.

```sh
nvm use
npm ci
npx playwright install chromium
npm run dev
```

Open http://127.0.0.1:5173.
The API and MCP server run on port 4310.

For a single production origin:

```sh
npm run build
npm start
```

Then open http://127.0.0.1:4310.

## Usage

- Paste a link and open the result card. Description, transcript and details expand on demand.
- Download video as MP4 at 480p, 720p, 1080p or Best, and download the thumbnail.
- Captions are used when they exist. Without captions, speech is transcribed automatically if you set `GROQ_API_KEY` in `.env.local` (copy it from `.env.example`). See [speech setup](docs/TRANSCRIPTION.md).

### Connect an AI agent (MCP)

Point an MCP client that supports Streamable HTTP at `http://127.0.0.1:4310/mcp`:

```json
{
  "mcpServers": {
    "media-extractor-tool": {
      "url": "http://127.0.0.1:4310/mcp"
    }
  }
}
```

Call `extract_media` first, then use the returned IDs with the other tools.
Full tool list and file delivery: [agent connection](docs/agent-connection.md).

## Development

- `npm run check` runs types, lint, format, tests, build, browser tests and secret scanning.
- `npm run format` formats the source.
- Agent and contributor rules: [AGENTS.md](AGENTS.md) and [CONTRIBUTING.md](CONTRIBUTING.md).

## Docs

- [Platform support](docs/platforms.md)
- [Agent connection (MCP)](docs/agent-connection.md)
- [Setup and development notes](docs/development.md), including previews and adding a platform
- [Architecture](docs/architecture.md)
- [Environment](docs/environment.md)
- [Speech and transcription](docs/TRANSCRIPTION.md)
- [Platform roadmap](docs/platform-roadmap.md)
- [Verification records](docs/VERIFICATION.md)

Status: personal tool, in active development.
