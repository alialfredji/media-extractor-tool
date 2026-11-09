# Project architecture

The Media Extractor Tool turns public media links into usable text, captions/transcripts, images and downloadable video for people and external AI tools. Summarizing, planning, writing, repurposing and image generation happen in consuming tools. This project provides the source content and actual media access.

Only YouTube is implemented: videos, Shorts and Community posts. Other platforms, generated speech transcripts and durable hosting remain planned work unless separately implemented and verified. There is no database or persistent extraction history; records/jobs are in memory and downloads use local runtime storage.

## Request path

```text
React browser → HTTP routes ─┐
                            ├→ ExtractionService → platform adapter → provider
AI client → MCP tools ──────┘                                     └→ download tools
```

Both transports share validation and service behavior. The service selects an enabled adapter using the submitted URL and keeps the platform identity for later asset operations. Provider-specific code validates, fetches and normalizes content. Shared contracts define the data passed between layers. The browser renders the result; MCP exposes bounded text, image content and resource links.

An extraction result is not proof that every asset downloaded successfully. Metadata, transcript availability and download jobs have their own outcomes. A file prepared on the server is not yet a file saved on the AI client's computer: verify actual retrieval when testing client workflows.

## Repository map

```text
apps/
  web/                       React/Vite browser app
    src/main.tsx             React entry point
    src/App.tsx              Screen, state and user interactions
    src/components/ui/       Reusable shadcn Base UI controls
    src/index.css            Semantic theme and application styles
    vite.config.ts           Dev server, plugins and API proxy
  server/
    src/index.ts             Service setup, listening and shutdown
    src/http.ts              Express HTTP routes and MCP transport mounting
    src/mcp.ts               MCP tool definitions
    src/service.ts           Records, asset access, jobs, limits and cleanup
    src/platforms.ts         PlatformAdapter interface and enabled adapters
packages/
  contracts/src/             Zod schemas, inferred types and test fixtures
  youtube/src/
    index.ts                 YouTube identification and extraction
    parsers.ts               Provider response parsing
    network.ts               Validated and bounded network access
    video.ts                 yt-dlp/FFmpeg acquisition and file validation
tests/
  browser/                   Playwright interaction tests
  preview.test.ts            Protected preview gateway tests
scripts/                     Live checks, secret scanning and preview gateway
docs/                        Current architecture, contracts and review guidance
plans/                       Future execution plans; reference/ holds older concepts
data/                        Ignored runtime files; not a source of durable records
```

Unit/integration tests also live beside source as `*.test.ts`. Root `package.json` coordinates npm workspaces (`apps/*`, `packages/*`) and checks. Root TypeScript/ESLint/Prettier settings define code conventions; `tokens.css` and `DESIGN.md` define the UI baseline.

## Where to make a change

| Change                             | Primary location          | Related boundary                                 |
| ---------------------------------- | ------------------------- | ------------------------------------------------ |
| Presentation or interaction        | `apps/web`                | `DESIGN.md`, shared response types               |
| HTTP/MCP behavior or job lifecycle | `apps/server`             | Both transports must agree                       |
| YouTube parsing or acquisition     | `packages/youtube`        | Provider policy, limits, actual media            |
| Shared request/result shape        | `packages/contracts`      | All consuming layers and fixtures                |
| New platform                       | New `packages/<platform>` | Registry, contracts, HTTP/MCP, UI and live proof |

Prefer changes in the layer that owns the behavior. A new platform is an end-to-end slice under [platform-development.md](platform-development.md), not just a parser or a registry entry. Shared abstractions should follow proven common behavior rather than anticipating all planned platforms.

## Build and runtime

- `npm run dev` runs the TypeScript server through `tsx watch` and the Vite browser dev server together. Vite proxies `/api` and `/mcp` to the backend.
- `npm run build` produces the browser bundle in `apps/web/dist`.
- `npm start` runs the TypeScript server through `tsx` in production mode and serves the built browser files. There is no separately compiled server bundle in this workflow.
- Runtime artifacts live under `data/artifacts`; restarting loses in-memory extraction/job records. Do not promise persistence because a file exists on disk.

See [environment.md](environment.md) for setup and safe previews, [CONTRIBUTING.md](../CONTRIBUTING.md) for delivery, and the root/nested `AGENTS.md` files for editing rules. Plans and dated [verification records](VERIFICATION.md) provide context, not proof of present provider reliability.
