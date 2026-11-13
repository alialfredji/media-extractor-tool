# Native containment engineering gate

This directory contains feasibility experiments, read-only inventory and the
[permanent auth configuration contract](production.env.example), not an installer.
Production activation remains blocked by the native and external-auth gates.
Local and preview configuration and the existing isolated egress requirement are
preserved. See the [production auth evidence](../../docs/verification/mac13-production-auth.md).

Run on macOS with Command Line Tools (`xcrun clang`) and `codesign`:

```sh
node deploy/native/containment-prototype.mjs /absolute/new/report.json
EXTRACTOR_NATIVE_PROTOTYPE=1 npm run test:native
```

The first command creates its report exclusively with mode 0600. Choose a new
path for each run. Reports contain synthetic observations, not credentials.
`npm run check` runs parser tests; the signed macOS experiment is opt-in and is
skipped elsewhere. A successful test verifies the experiment's expected results,
not production readiness.

The experiment compiles a small C executable and signs two disposable application
bundles using ad-hoc identities and Apple's supported App Sandbox entitlements.
It does not use `sandbox-exec`, install a daemon, change network rules, read
private files, or contact external hosts. Its temporary files and TCP listeners
are cleaned up. macOS creates sandbox containers for
`com.media-extractor.sandbox-server` and
`com.media-extractor.sandbox-client-server` under the invoking user's
`~/Library/Containers`; these system-managed containers may remain after the run.
Do not run this experiment as the production runtime account or treat its
ad-hoc signatures as production signing.

The unconfined control must first demonstrate that a synthetic unrelated file
and live IPv4/IPv6 loopback listeners are accessible. Each signed variant then
performs the same operations in its parent and a fork/exec child. File contents
are never printed. Missing files, connection refusal, timeouts, malformed output,
crashes and incomplete child results fail the experiment; only EACCES/EPERM count
as policy denials.

Observed on macOS 26.6.1, x64:

| Variant                                     | Unrelated file | IPv4 and IPv6 outgoing connections |
| ------------------------------------------- | -------------- | ---------------------------------- |
| Unconfined control                          | Allowed        | Allowed                            |
| App Sandbox, server entitlement             | Denied         | Denied                             |
| App Sandbox, server and client entitlements | Denied         | Allowed                            |

These observations apply to both parent and exec child. The server-only variant
also denies an outgoing TCP connection to a local egress proxy. Enabling the
client entitlement permits the synthetic direct connections too. Thus this
entitlement combination alone cannot enforce proxy-only egress. Apple's
[network client entitlement documentation](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.security.network.client)
describes permission to initiate connections, with no destination allowlist.

This experiment does **not** establish that all native designs are impossible.
A separately enforced network boundary needs a reviewed design and live target
proof. It also does not prove the Node/media-tool chain, allowed data writes,
credential separation, private/link-local/metadata denial, redirects, DNS rebinding,
proxy bypass, resource limits or cancellation. Those remain deployment gates.

Do not build the full installer, remove remote egress validation, activate a
public route, or substitute an unapproved VM based on a green experiment.
Continue with the [verification record](../../docs/verification/mac13-native-containment.md).

## Read-only privileged inventory

The owner confirmed this computer is mac13. PF kernel inspection requires root;
the agent's `sudo -n` currently requires a local password. The preflight below
only invokes `/sbin/pfctl -s info`, `-s rules`, and `-s Interfaces -v`. It never
loads rules, enables/disables PF, flushes state, installs services, or changes
shared routing. It exports booleans and counts, omitting raw firewall rules and
private addresses. The report is exclusively created with mode 0600; a failed
kernel read exits 2 and leaves unknown fields null.

```sh
sudo /Users/admin/.nvm/versions/node/v24.20.0/bin/node /Users/admin/orca/workspaces/media-extractor-tool/mac13-native-production/deploy/native/preflight.mjs /tmp/media-extractor-pf-preflight.json
```

Enter any sudo password only in the local terminal. The new report is handed back
to the invoking sudo user's UID/GID using its open file handle, so the agent can
read it without additional privileges. Its structured output contains no
credentials or raw rules. This command is an inspection step,
not authorization to change PF. Do not grant passwordless sudo to the application.

Apple's [TN3165](https://developer.apple.com/documentation/technotes/tn3165-packet-filter-is-not-api)
describes PF as a site-admin facility, not a supported software product API, and
warns about conflicts with macOS and third-party services. A per-user PF anchor
is only a design candidate for this single-server installation. Root-rule/skip
behavior, IPv6, state lifetime, reboot/network-change persistence, safe startup
ordering and fail-closed operation must be reviewed and proved before adoption.
The supported Network Extension path separately requires appropriate signing,
entitlements and system-extension approval. No valid code-signing identities
are currently available to the invoking account. Neither path is proved by the
preflight report.
