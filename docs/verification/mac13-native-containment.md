# Native mac13 implementation gate — 13 November 2026

Issue: [#37](https://github.com/alialfredji/media-extractor-tool/issues/37).
Implementation branch: `alialfredji/mac13-native-production`.

## Source freshness

Fetched the canonical remote `https://github.com/alialfredji/media-extractor-tool.git`
at 2026-11-13T16:39:35Z. Upstream HEAD resolves to `main`.
The newly created, clean Orca worktree's HEAD and fetched `origin/main` both were
`0cb96db8bbc428e8e0f3682495f54ce0d7087edf` before changes. Re-read root instructions,
CONTRIBUTING, README, architecture, environment, runtime schema, package scripts
and retained deployment assets at that revision. The dirty `Deployment` planning
checkout and its untracked handoff artifacts remain untouched. They are not in
this implementation branch and are not an implicit production release.

## Actual experiment

Ran `deploy/native/containment-prototype.mjs` on the development computer, macOS
26.6.1 x64, Node 24.20.0. The [synthetic observations](mac13-native-containment.json)
record all 18 parent/exec-child results. The unconfined control reached each live
fixture; policy denials use EPERM, not refusal or timeout. Both signed application
variants passed `codesign --verify --strict`.

Server-only App Sandbox denied file reads and all tested outgoing connections.
Adding the client entitlement continued denying the file read, but allowed both
IPv4 and IPv6 direct connections in parent and child. App Sandbox alone therefore
does not enforce the required destination policy while permitting the existing
TCP egress proxy. No deprecated sandbox API or proxy-only assertion was used.

The first scratch executable lacked bundle metadata and crashed during sandbox
initialization. It was corrected to a signed application bundle before collecting
the attached observations. The crash is not counted as a policy denial. macOS
may retain the experiment's system-managed sandbox containers; see the native
README for names and side effects.

## Target access and unresolved gates

The installed `mac13ctl where` reports local mode because a platform Compose file
exists here. Its read-only `status --json` fails because the OrbStack Docker socket
is absent. No Docker service was started. An independent batch-mode SSH probe of
`mac13` fails hostname resolution. Asked the owner for the actual target alias or
address after these checks. No SSH credentials were requested or exposed.

The local hardware reports MacBookPro16,2 and a generic MacBook hostname; that is
not enough to distinguish the intended server from a development copy of its
platform folder. Target identity must be established before privileged changes.
No target inventory, route ownership, runtime account, supported native network
boundary or mac13 containment proof is available. Do not infer target architecture
or power settings from this development machine. Next: establish target access,
review a maintainable native enforcement design, and prove it using the actual
Node/yt-dlp/FFmpeg chain and the full handoff denial matrix. If that cannot meet
the criteria, compare a bounded Linux VM with the owner before installing it.

Cloudflare's [Managed OAuth documentation](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/managed-oauth/)
and [secure MCP guidance](https://developers.cloudflare.com/cloudflare-one/access-controls/ai-controls/secure-mcp-servers/)
were located; they do not establish this application's interoperability. No
Cloudflare application, login policy, DNS, tunnel, credentials or endpoint was
created. Signed origin validation and actual ChatGPT/Claude/CLI OAuth tests remain
unimplemented. Hostname, exact owner identity and interactive client participation
are still needed for live tests.

## Validation

Installed the refreshed lockfile with npm 11.20.0 under Node 24.20.0. The opt-in
signed experiment and parser regression tests passed (3 tests). The full
`npm run check` passed: typecheck, lint, formatting, 261 Vitest tests across 31
files, 8 preview-notification tests, 5 egress tests, native parser tests,
browser build, 40 Playwright tests and gitleaks 8.30.1. The signed integration
experiment is opt-in and was run separately. Routine build-size and test-server
shutdown warnings did not fail the checks. All native
results are synthetic local evidence. No live YouTube, AI client, reboot/wake,
server deployment or production acceptance check has passed in this task.

This is the first engineering gate, not completion of production support. The
handoff explicitly requires resolving native containment before writing the full
installer. App authentication, packaging, launchd/mac13ctl integration, permanent
hosting and acceptance tests remain pending. No merge or activation is authorized
by this record.
