# Native containment engineering gate

This is a feasibility experiment, not an installer. Production activation remains
blocked. Local and preview runtime configuration and the existing isolated egress
requirement are unchanged.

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
