# Operating environment

Develop locally, on the server or in a cloud workspace as the task directs. Verify available paths, tools, credentials and connections; do not assume the maintainer's machine setup exists elsewhere.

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

Standalone defaults are API 4310 and Vite 5173, both loopback-only. The
[preview command](previews.md) allocates independent loopback ports and private
state per canonical worktree. Only its authenticated gateway is tunneled.

On the server use a supported Node/npm PATH and an explicitly configured Hermes
adapter. Do not change shared Cloudflare ingress, DNS or Caddy for Quick Tunnels.

## Handoff

Production updates on the server use `npm run deploy:mac13`; see the
[deployment runbook](../deploy/README.md) for the toolchain lock, gates and rollback.

Follow CONTRIBUTING's evidence rules. Record revision, check environment, fixture/live content, local/remote preview, limitations and expiry where applicable. A localhost URL alone is not remotely accessible.
