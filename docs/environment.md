# Operating environment

The repository can be developed on Ali's computer, mac13 or a cloud workspace. Check the actual environment first; do not assume a personal path, SSH connection, deployment tool, provider credential or preview controller exists. Ali's task determines the target machine; follow explicit instructions when given.

## Start a session

1. Confirm the checkout path, branch/base revision and working-tree changes. Preserve other work. For larger changes use the isolated workflow in [CONTRIBUTING.md](../CONTRIBUTING.md).
2. Check Node/npm versions and tools on PATH. Use Node 24 or 26, npm 11, and the root lockfile with `npm ci`. `.nvmrc` selects Node 24; use an equivalent supported runtime where NVM is unavailable.
3. Install Playwright Chromium with `npx playwright install chromium` for browser checks. Video acquisition requires current yt-dlp with matching EJS dependencies, FFmpeg and ffprobe. Secret scanning requires gitleaks 8.30.1. See [README.md](../README.md) and the [YouTube notes](../packages/youtube/README.md).
4. Check for existing processes/port use before starting anything. Do not stop unrelated services. Production output and `data/` belong to the checkout running them; never share writable runtime storage between previews.

Run workspace commands from the repository root. Use the available shell/tooling; machine-specific conveniences are not required repository dependencies. Do not commit environment files, cookies, credentials, runtime artifacts or preview sign-in links.

## Commands

| Command                                                       | Purpose                                                   |
| ------------------------------------------------------------- | --------------------------------------------------------- |
| `npm ci`                                                      | Install locked workspace dependencies                     |
| `npm run dev`                                                 | Start API/MCP and browser development servers             |
| `npm run build` then `npm start`                              | Build browser files and serve from the backend            |
| `npm run typecheck` / `npm run lint` / `npm run format:check` | Static checks                                             |
| `npm test`                                                    | Vitest fixture/unit/integration tests                     |
| `npm run test:browser`                                        | Playwright browser tests                                  |
| `npm run secrets`                                             | Secret scanning                                           |
| `npm run check`                                               | Full required code-change checks, including browser tests |

Avoid root `npm run format` on a dirty tree: it formats the repository. Format only owned files when other work is present. Report missing tools, blocked network access and unexecuted checks explicitly; do not weaken validation to make the environment pass.

## Local ports and preview boundaries

| Port | Role                                    | Exposure                                           |
| ---- | --------------------------------------- | -------------------------------------------------- |
| 5173 | Vite development UI                     | Loopback; proxies API/MCP to 4310                  |
| 4310 | Express API, local MCP `/mcp`, built UI | Loopback; unauthenticated app                      |
| 4311 | Optional protected preview gateway      | Loopback; remote preview goes through this gateway |

These are current defaults, not dynamically allocated per-worktree ports. The preview gateway defaults to backend port 4310. Concurrent previews require deliberate process, port and storage isolation; a second checkout does not supply this automatically. Do not tunnel 4310 or 5173 directly, or bind them publicly to work around remote access.

`scripts/preview.ts` supports a temporary authenticated gateway; it does not provision a tunnel, durable hosting, PR deployment or notifications. Machine-specific controllers must be available and independently verified. See [README.md](../README.md#temporary-private-preview) and the assigned preview task before deploying. Keep MCP local and keep access secrets out of logs, PRs and screenshots.

For mac13, use the configured server workflow when instructed; do not assume the development checkout is the deployed checkout. For cloud work, establish the environment's supported browser/preview path and preserve the same access boundaries. If that cannot be done, report the missing capability rather than publishing an unauthenticated endpoint. Do not copy Ali's private sessions or credentials into a cloud workspace.

## Verification and handoff

Record the revision and where checks ran. Fixture/browser checks and current live-provider results answer different questions. For UI work, show a screenshot or working protected preview as specified in [CONTRIBUTING.md](../CONTRIBUTING.md). Identify local versus remote preview, fixture versus live content, known limits and expiry if applicable. Do not describe a localhost URL as remotely accessible.
