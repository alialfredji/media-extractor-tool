# Server production deployment

On the server, from a checkout containing this command:

```sh
npm run deploy:mac13
```

This updates the existing installation at
`<server-root>/media-extractor` (the `DEFAULT_ROOT` in `scripts/production/deploy_mac13.py`). It fetches `origin/main`
once, archives that exact commit (ignoring local edits), runs `npm ci` and the
full `npm run check` in disposable source, and builds with the locked runtime.
It fetches again before activation and stops if main moved. Only the app image
changes; browser/OAuth, egress, routing, resource limits, secrets and speech-budget
storage retain their current configuration. Checks/build happen while the old
app serves traffic. Activation briefly interrupts requests and clears ephemeral
jobs/extractions/downloads. No database migration is performed.

The command verifies the running revision, media dependencies, built UI, local
authenticated HTTP/MCP, unauthenticated denial, public sign-in redirect and OAuth
discovery. A failed activation/verification restores the exact previous Compose
file and starts its app image. If Docker itself cannot restart the previous app,
the command fails and the private log must be inspected. Live provider reliability
and an end-to-end public OAuth login are separate from these deployment gates.

Successful deployments record source SHA, exact image ID, toolchain, previous
image and verification under `deployments/<id>/receipt.json`; `latest-deploy.json`
and `current` identify the active release. Re-running against the same main
verifies it without restarting. A file lock prevents overlapping deployments.
Private logs live under `logs/deploy-*.log`.

Rollback (does not need GitHub access or rebuild):

```sh
npm run deploy:mac13 -- --rollback <deployment-id>
```

This restores the previous app image recorded by that deployment while retaining
current proxy/auth settings, and runs the same verification. Source releases and
images are retained; do not prune them while rollback is needed. Default execution
is local on the server; `--root` and `--repository` are explicit operator overrides.
Changes to the gateway/egress source require an operator review of those installed
services; the app-only updater stops instead of silently leaving them outdated.
It also stops if the installed Compose configuration changes during preparation.

## Installed toolchain lock

This is an updater for the existing server installation, not a fresh-server
provisioner. Its operator-owned `config/deploy-toolchain.json` locks the Docker
executable, PATH, exact host Node/npm/gitleaks versions, and an immutable **local
Docker image content ID** containing the approved Linux Node/npm/FFmpeg/yt-dlp
toolchain. The initial lock uses the previously verified production image. The
Dockerfile removes its entire `/app` before copying/building the new source;
deleted source files cannot survive an update. No floating base tags, apt update,
pip install or package-lock modifications occur during deploy.

Example lock shape (replace placeholders with the installed, verified values):

```json
{
  "docker": "/absolute/path/to/docker",
  "path": "/absolute/node/bin:/absolute/home/.local/bin:/usr/local/bin:/usr/bin:/bin",
  "versions": { "node": "v24.x.y", "npm": "11.x.y", "gitleaks": "8.30.1" },
  "image": "sha256:<64-character-installed-image-content-id>"
}
```

Review/update this lock deliberately for dependency/toolchain upgrades. Preserve
or export the locked image for server recovery; it is not a registry image and
cannot be fetched on a fresh machine. Dependency versions follow `package-lock.json`
via `npm ci`; this is repeatable source/toolchain selection, not a claim of
bit-for-bit reproducible builds or perpetual third-party package availability.

# Retained remote-runtime assets

The controller, enrollment, scheduling and feedback machinery is retired.
Use [on-request previews](../docs/previews.md).

`egress.py` and its tests retain the isolated remote-runtime network policy.
`Dockerfile` and `compose.yaml` remain for remote-runtime limit fixtures and explicit future container deployments. They are not used by the worktree preview command.
Dedicated legacy resources were retired after maintainer acceptance on 12 November 2026; see the [verification and recovery record](../docs/verification/simple-worktree-previews.md).
