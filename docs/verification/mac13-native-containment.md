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

Ran `deploy/native/containment-prototype.mjs` locally on mac13, macOS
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

The owner confirmed that the agent is running directly on mac13. No SSH connection
is needed. The installed `mac13ctl where` correctly selects local mode. Its
read-only `status --json` fails because the OrbStack Docker socket is absent; this
does not invalidate native target access. No Docker service was started.

Read-only target inventory: MacBookPro16,2, x64, macOS 26.6.1, approximately 245 GiB
available on the data filesystem. AC power has sleep disabled; battery power has
sleep enabled. Node is currently supplied by the admin user's NVM installation,
which must not become a launchd dependency. yt-dlp 2026.10.26, FFmpeg
N-92718-g092cb17983 (2018 build) and ffprobe N-109856-gf8d6d0fbf1 (2023 build) run
from the admin user's local bin directory. Native cloudflared 2026.10.3 runs at
`/usr/local/bin/cloudflared`. The old, mismatched media binaries need an app-owned,
validated tool set; shared binaries were not changed. Version output does not
prove actual media compatibility. The
proposed app root does not exist and no extractor-named Caddy route file exists.
DNS ownership and live routes remain unverified.

`sudo -n true` reports that a password is required. Reading `/dev/pf` as the current
user is denied. No active PF state has been inspected or changed. The on-disk
`/etc/pf.conf` contains Apple's wildcard anchors, but that does not establish the
active rules. The signing keychain reports zero valid code-signing identities.
The read-only [PF preflight](../../deploy/native/README.md#read-only-privileged-inventory)
is prepared for local administrator execution; it exports no raw rules.

Apple's [TN3165](https://developer.apple.com/documentation/technotes/tn3165-packet-filter-is-not-api)
allows PF as a site-admin feature but warns that it is not a supported product API
and can conflict with system/third-party rules. A scoped PF design is a candidate,
not accepted enforcement. Its persistence, skip/state handling and fail-closed
lifecycle still need proof. A supported Network Extension design requires signing
and entitlements that are not currently available. No full native boundary is
established. Next: inspect active state locally, review the maintainable native
design, then prove it with the actual Node/yt-dlp/FFmpeg chain and the full handoff
denial matrix. If it cannot meet the criteria, compare a bounded Linux VM with the
owner before installing it.

Cloudflare's [Managed OAuth documentation](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/managed-oauth/)
and [secure MCP guidance](https://developers.cloudflare.com/cloudflare-one/access-controls/ai-controls/secure-mcp-servers/)
were located; they do not establish this application's interoperability. No
Cloudflare application, login policy, DNS, tunnel, credentials or endpoint was
created. Signed origin validation and actual ChatGPT/Claude/CLI OAuth tests remain
unimplemented. Hostname, exact owner identity and interactive client participation
are still needed for live tests.

## Validation

Installed the refreshed lockfile with npm 11.20.0 under Node 24.20.0. The opt-in
signed experiment, parser and read-only preflight regression tests passed (6 tests). The full
`npm run check` passed: typecheck, lint, formatting, 261 Vitest tests across 31
files, 8 preview-notification tests, 5 egress tests, native parser tests,
browser build, 40 Playwright tests and gitleaks 8.30.1. The signed integration
experiment is opt-in and was run separately. Routine build-size and test-server
shutdown warnings did not fail the checks. All native
results are synthetic local evidence. No live YouTube, AI client, reboot/wake,
server deployment or production acceptance check has passed in this task.

The new preflight was also run unprivileged on mac13: it exited 2, recorded failed
read-only commands and preserved kernel state as unknown. Privileged execution
remains pending local administrator participation. No firewall state was changed.

This is the first engineering gate, not completion of production support. The
handoff explicitly requires resolving native containment before writing the full
installer. App authentication, packaging, launchd/mac13ctl integration, permanent
hosting and acceptance tests remain pending. No merge or activation is authorized
by this record.
