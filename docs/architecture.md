# Project architecture

Extract public-link text/media for people and external AI tools; downstream AI workflows stay outside this project.

Only YouTube videos, Shorts and Community posts are implemented. Other platforms, generated speech transcripts and durable hosting remain planned. No database/history: records/jobs are in memory; downloads use local files.

## Request path

```text
React browser → HTTP routes ─┐
                            ├→ ExtractionService → platform adapter → provider
AI client → MCP tools ──────┘                                     └→ download tools
```

Both transports share validation/service behavior. The URL selects an enabled adapter; later asset operations retain that platform. Adapters validate, fetch and normalize provider content to shared contracts. The browser renders results; MCP returns bounded text, images and resource links.

Metadata, transcript and download outcomes are independent. A server-prepared file is not yet saved on the AI client's computer: verify actual retrieval, not just returned URLs.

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

Tests also live beside source as `*.test.ts`. Root `package.json` coordinates npm workspaces (`apps/*`, `packages/*`) and checks. TypeScript/ESLint/Prettier define code conventions; `tokens.css`/`DESIGN.md` define UI conventions.

Change the owning layer above. Shared schemas affect all consumers/fixtures. New `packages/<platform>` work is an end-to-end slice under [the platform contract](platform-development.md): registry, contracts, HTTP/MCP, UI and live proof. Share abstractions only for demonstrated common behavior.

## Build and runtime

- `npm run dev`: TypeScript server through `tsx watch` plus Vite, which proxies `/api` and `/mcp` to the backend.
- `npm run build` produces the browser bundle in `apps/web/dist`.
- `npm start`: production-mode server through `tsx`, serving the browser build; no separate server bundle.
- `data/artifacts` holds runtime files; restarting loses in-memory records/jobs. Files on disk do not imply durable records.

Setup/previews: [environment](environment.md). Delivery: [CONTRIBUTING](../CONTRIBUTING.md). Editing rules: root/nested `AGENTS.md`. Plans and dated [verification records](VERIFICATION.md) are not current provider proof.
