# Operating environment

Develop locally, on mac13 or in a cloud workspace as the task directs. Verify available paths, tools, credentials and connections; do not assume the maintainer's machine setup exists elsewhere.

## Session setup

1. Confirm checkout, branch/base revision and working-tree changes. Preserve others' work; use [CONTRIBUTING](../CONTRIBUTING.md) for isolation rules.
2. Check PATH: Node 24/26, npm 11. `.nvmrc` selects 24; use an equivalent runtime without NVM. Install from the root lockfile with `npm ci`.
3. Browser checks need `npx playwright install chromium`. Video needs current yt-dlp/matching EJS, FFmpeg and ffprobe; secret scanning needs gitleaks 8.30.1. See [README](../README.md) and [YouTube notes](../packages/youtube/README.md).
4. Check processes/ports before starting; do not stop unrelated services. Isolate each preview's processes, ports, build output and writable `data/`.

Run commands from the repository root. Machine-specific conveniences are optional. Never commit environment files, cookies, credentials, runtime artifacts or preview sign-in links; never copy private sessions/credentials into cloud workspaces.

## Commands

- `npm run dev`: API/MCP and Vite.
- `npm run build` then `npm start`: built UI served by the backend.
- `npm run check`: types, lint, formatting, Vitest, build, Playwright and secrets.
- Individual checks: `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`, `npm run test:browser`, `npm run secrets`.

Format owned files only on a dirty tree; root `npm run format` formats the repository. Report missing tools, network blocks and unexecuted checks; never weaken validation to pass.

## Ports and previews

All defaults bind loopback:

| Port | Role                                                    |
| ---- | ------------------------------------------------------- |
| 5173 | Vite UI; proxies `/api` and `/mcp` to 4310              |
| 4310 | Unauthenticated Express API, local MCP `/mcp`, built UI |
| 4311 | Optional protected preview gateway to backend 4310      |

Ports are fixed, not allocated per checkout. Concurrent previews need deliberate isolation. Never tunnel 4310/5173 directly or bind them publicly.

`scripts/preview.ts` provides a temporary authenticated gateway, not tunnels, durable hosting, PR deployment or notifications. Verify machine-specific controllers independently; read [preview setup](../README.md#temporary-private-preview) and the assigned task before deployment. Keep MCP local and access secrets out of logs, PRs and screenshots.

On mac13, use its configured server workflow when instructed; distinguish development and deployed checkouts. In cloud environments, establish a supported browser/protected-preview path; report unavailable access instead of exposing an unauthenticated endpoint.

## Handoff

Follow CONTRIBUTING's evidence rules. Record revision, check environment, fixture/live content, local/remote preview, limitations and expiry where applicable. A localhost URL alone is not remotely accessible.
