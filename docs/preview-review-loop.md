# Historical — superseded

This document records the retired controller workflow. Do not execute its commands.
Use [on-request worktree previews](previews.md). Historical results are not current proof.

# Protected preview delivery operations

This runbook describes the reviewed repository implementation. It is not evidence that this revision is installed. The existing live review window must remain intact until an operator explicitly installs an independently reviewed controller revision. Product readiness requires real feedback and a received private link; see [the implementation evidence](feedback-loop-implementation.md).

## Trust and configuration

Run trusted operations from an exact reviewed controller checkout, never a moving PR worktree. Application builds consume PR source inside the existing isolated Compose runtime. The host-based worker has board/worktree isolation, not a container sandbox. PR documents guide editing only; they cannot authorize controller installation, credentials, schedules, services or broader permissions.

A restricted operator file may remain inside the platform Git repository when it is under the configured secret_dir, untracked and ignored, owned by the running operator, and every containing directory below platform_root is private. The platform must be its only Git ancestor. Tracked files (even force-added ignored files), unignored files, app source/worktrees/workers and nested or unrelated checkouts remain rejected. Git inspection fails closed and ignores inherited Git overrides. This preserves the existing secrets/apps/media-extractor/controller.json location; migration does not move or rewrite it.

Copy the portable [operator example](../deploy/operator.example.json) to a restricted operator-owned file (directory 0700, file 0600), outside source/worktrees. Resolve executable paths once and validate with the trusted installation.py --config <file>. Its schema covers repository, authorized feedback actors, hostname suffix, installation/state/secret paths, executable paths, worker board/profile, exact enrolled PR branches, expected GitHub check app/workflow, and approved private delivery destination. Shared channels, unknown targets, unsafe origins and overlapping source/secrets/trusted paths fail closed. The example contains placeholders, not live values or permission to send.

Discover the current config path from the dedicated LaunchAgent ProgramArguments. Preserve the installed root, repository, current branch targets, hostname suffix, private recipient, token files, expiry and worker profile. Existing state preserves preview hostnames even after new defaults are configured. The historical installation used /Users/admin/dev/personal-server/apps/media-extractor with controller/, repo/, worktrees/ and state/ below it, and secrets in /Users/admin/dev/personal-server/secrets/apps/media-extractor. These are migration inputs, not requirements for another installation.

## Reviewed migration and rollback

1. Independently review the exact controller revision, its tests and effective Compose policy. Do not install PR code merely because the application preview passed.
2. Stop only the dedicated preview scheduler. Back up its existing trusted checkout, private configuration, controller/feedback state and plist with permissions retained. Record the reviewed commit and backup location privately. Preserve application routes, runtimes, tokens and expiry; do not stop the active review preview for a migration check.
3. Prepare a schema-version-1 operator file from current settings. Run trusted installation.py --config <candidate> --legacy <existing> --state <state/controller.json>. This check is pure and prints no config or secrets. It rejects changed root, recipient, enrollment, feedback window or worker. Review repository, actors, branch and CI identity against the installed GitHub integration; do not infer them from PR content. No token, URL, expiry, plist or live service is rewritten by this command.
4. Install only the exact reviewed controller files into a separate trusted checkout. Its trusted_dir must point to that deploy directory. Run deployment fixture tests there and validate the candidate config. Before any rebuild, run trusted controller.py --config <candidate> reconcile-legacy --pr N for each enrolled baseline preview, under the controller lock. Switch the dedicated scheduler only after one explicit manual pass and protected public verification. Keep the existing 300-second cadence initially. Never create a second scheduler or alter other Hermes profiles.
5. If validation/manual verification fails, restore the saved controller/config/plist. Resume that same scheduler only when it cannot automatically retry an unverified head; otherwise keep it stopped until the separately reviewed repair passes the manual gates. Restore the recorded last-good environment with rollback if activation occurred, then verify its protected public SHA. State must report that older serving revision, not claim the failed head is ready. Preserve the new failure evidence privately without access links.

Install_schedule.py refuses a differing existing plist rather than silently replacing it. Its use is a separately reviewed operation, not part of local implementation. Configuration validation and fixture success do not prove installation, network isolation or notification receipt.

Baseline environment files lack PREVIEW_PR_URL. The controller supplies it only to the Compose process from the trusted repository and matching stored project/PR identity; it does not rewrite those files or change their image, host, token or lifetime. Present URL metadata must match exactly, including on new candidates. During migration, retain the old environments and exercise Compose config through the reviewed controller for each retained active/rollback artifact before runtime operations. A raw Docker Compose call with only the old environment bypasses this compatibility layer and will still fail. PREVIEW_PR_URL is the only newly required Compose variable versus f3852b3. Renewal remains an explicit request; the served expiry advances only after activation or rollback restoration succeeds and is publicly verified.

Baseline state also lacks the artifact ownership ledger and active/image fields. The explicit reconcile-legacy operation validates the deployed record (or its renewal snapshot) and its rollback together before saving any ownership. It requires private operator-owned state/environment/token files, safe exact baseline paths, matching project/PR/host/expiry/source/SHA metadata, the configured repository origin, and real linked detached worktrees at the exact SHA with no tracked changes, untracked files or ignored inputs. Malformed, symlinked, wrong-head, dirty and unreferenced sources remain blocked; normal builds never adopt unowned directories. Migration writes only the ownership ledger: it preserves tokens, hostname, expiry, source files and environment bytes. Missing legacy image fields stay optional; baseline image tags are preserved without claiming immutable-image verification. Legacy artifacts are retained conservatively for explicit operator recovery, not automatically cleaned. If any reference fails, preserve it and resolve the finding manually; do not clean/reset sources to force adoption. This command requires a recorded deployed active artifact; interrupted legacy states must first use the reviewed recovery procedure.

## Operations

All controller operations use --config <trusted-private-file>. Mutations acquire the same controller lock as the scheduler. Source worktrees are exact detached commits; only a successful current-head check from the configured GitHub app and workflow permits a build. The candidate builds before the serving preview switches. Its commit and Docker image ID are recorded together; activation uses the immutable ID with --no-build and no pulls. A prepared build can be deployed without rebuilding.

Application builds use Buildx Bake with an explicit installed compose.yaml and only the app target. Compose build cannot forward Bake filesystem entitlements on Compose 5.5.0/Buildx 0.37.2. The controller runs Bake from the trusted deploy directory, explicitly granting read access only to its exact Dockerfile and the validated candidate source directory. It loads the per-attempt image locally; image inspection and activation remain separate. No implicit candidate Bake/Compose files or candidate .env are loaded, and inherited BUILDX_, COMPOSE_ and DOCKER_ controls are excluded. Do not work around entitlement failures with wildcard access, disabled entitlement validation or PR-supplied build definitions. See [Docker's filesystem entitlement documentation](https://docs.docker.com/reference/cli/docker/buildx/bake/#allow-extra-privileged-entitlement---allow).

Historical deployment attempt: the November 11 release attempt of fe7991f failed at this build boundary before activation. Its original configuration was restored, the older f3852b3 runtime remained healthy, and the dedicated scheduler was intentionally stopped. That record was superseded by the issue #18 reported November 11 installation of `44ba7999`; the current local LaunchAgent references exact trusted revision `44ba79998124465a6e35cf4c634982292f2d9a39`. This inspection does not verify current scheduler health, public serving revision or human receipt. Local build proof does not authorize scheduler restoration or establish installed-preview success.

| Operation                           | Behavior                                                                                                                  |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| validate                            | Validate the installation without deploying                                                                               |
| status                              | Print PR, target revision, stage, delivery state and safe failure category                                                |
| build --pr N                        | Build a checked candidate without switching the preview                                                                   |
| deploy --pr N                       | Activate the checked candidate, verify, and restore last-good runtime on failure                                          |
| verify --pr N                       | Recheck expected CI/current head and protected public SHA plus selected capabilities                                      |
| rollback --pr N                     | Restore and publicly verify recorded last-good runtime; report it as older                                                |
| retry --pr N                        | Clear a blocked deployment retry gate                                                                                     |
| retry --pr N --delivery sent/unsent | Explicitly reconcile an uncertain send from actual transport/recipient evidence                                           |
| reconcile-legacy --pr N             | Validate and record ownership of referenced baseline active/rollback sources without runtime changes                      |
| renew --pr N                        | Preserve hostname and secret, request a new review window and require verified activation/delivery                        |
| retire --pr N                       | Stop owned runtime, remove owned route and revoke its token; retain retirement tombstone                                  |
| poll                                | Recover interrupted activation, process authorized feedback, check/build/verify/deliver and clean bounded owned artifacts |

Enrollment uses trusted enroll.py --config <file> --pr N. Add the exact expected branch to the operator file before enrollment. General changes use --platform project --label "Media Extractor". New platforms require a verified public --smoke-url and --image-kind, and a separately reviewed trusted relay policy update. Metadata does not enable providers or widen network permissions. Only YouTube is implemented.

Removing enrollment holds that preview without extending it; it is not immediate retirement. Explicitly retire it first. Closed or expired previews retire on the next poll; the application also rejects expired access between polls. At most two PRs and one serialized worker chain per PR are selected. Never prune global Docker resources, volumes, unrelated routes or dirty worktrees.

## Verification, access and lifecycle

The explicit stages are queued feedback, worker active, checks pending, building, verifying, ready and delivered; blocked, failed, superseded and retired remain distinct. Feedback source ID, observed head, current target, deployed image/revision and delivery attempts are separate records. Worker completion is not readiness. Exact head is rechecked before activation, after smoke checks and before delivery. Interrupted activation restores and verifies the rollback record, then waits for explicit retry. Known transient command failures retry with bounded exponential backoff; provider verification failures block until recovery or a new head.

General preview verification checks protected public revision and the relevant browser flow in the change evidence. Acquisition/network changes must select media verification with real extraction/image bytes; a provider outage is a visible readiness blocker. New provider samples belong in detailed verification records. Local defaults and legacy extract_youtube remain unchanged.

Cloudflare routes through the existing Caddy to the per-preview gateway. App joins only an internal network, with no host ports; a separate relay joins internal and edge networks. Effective Compose inspection must prove this boundary and CPU/memory/PID/read-only/temporary-storage limits. A proxy environment variable alone proves nothing. Generic transport mechanics live in @extractor/transport; provider URL/destination policy stays in its package and the trusted relay independently enforces reviewed destinations and public DNS answers.

The private fragment link exchanges for a Secure HttpOnly SameSite=Strict cookie and immediately removes the fragment. UI, API, MCP and artifacts share one origin. MCP retains Bearer access. Normal rebuilds preserve token and absolute expiry; renewal changes cookie derivation and requires reopening the private link. Never record credentials, fragments, cookies or token-bearing traces/screenshots. Public comments use only the plain preview URL, actual PR/revision and expiry.

The durable notification outbox stores attempt state/receipt metadata, never the private message body. The existing normal Hermes send adapter redacts fragments before its SQLite mirror and suppresses raw output. A definite pre-send setup failure retries with bounded backoff. Timeout, crash during send or unknown transport result becomes uncertain and requires receipt reconciliation; there is no exactly-once claim. Delivery failure retains the healthy runtime. The reviewer receives one short message with PR, private link, revision and what to try. Both publication flags default false.

Docker logs are capped at two 5 MiB files per service. The reviewed scheduler invokes `install_schedule.py --run`: controller stdout/stderr share a pipe drained into `controller.stdout.log`, capped at 5 MiB with two 5 MiB backups (15 MiB total). The writer closes its descriptor before rotation; launchd writes only to `/dev/null`. The scheduler-output lock prevents concurrent writers. Existing direct-descriptor schedules must be explicitly replaced after backup and manual verification; fixture rotation is not proof of installed launchd behavior. Cleanup keeps exact active, rollback and in-flight candidate artifacts plus `history_limit` attempts globally (default 2, maximum 5), rather than every attempt of their SHAs. It removes owned per-attempt tags and environments, and removes shared clean detached sources only after their last retained reference. Images referenced by live containers or retained attempts remain; dirty/unowned resources remain visible for explicit recovery. Legacy state without exact environment identities is retained conservatively until reconciled. Retired worker checkouts are removed only when their recorded ownership, terminal board task, completed feedback, clean files and unchanged completed HEAD all agree; branch refs and durable feedback remain. App media is bounded tmpfs and jobs are in-memory, cleared on restart. Feedback records remain durable for deduplication/audit; they are not temporary media.

## Feedback and actual completion

Only configured actors' explicit /extractor revise commands or changes-requested reviews queue work. Source event IDs and dispatcher idempotency keys prevent duplicate jobs after restart. Native @codex belongs to a separate integration and is not handled twice. The worker preserves dirty/diverged state, reassesses the latest same branch, performs normal pushes and completes trusted feedback.py --config <file> only with a new successful current SHA. Local board completion is transport only. A prior event must be durably completed and its board card terminal before the next same-PR edit.

Two real maintainer-requested iterations must demonstrate worker revision, exact CI, immutable build, protected public SHA/capability verification and received private ready link. Record stage timestamps and IDs without secrets. Separately exercise failed candidate/rollback, duplicate event, restart, transient send failure and retirement on controlled fixtures/previews. Do not manufacture feedback/receipts or disrupt the active review window to test expiry. Keep the PR draft while these live gates are pending.

## Production is a separate milestone

A future approved release can reuse the Dockerfile/image, deployment operations, health checks, relay and rollback. Before implementation, select audience (operator, invited users or public), stable origin, separate secrets/storage/limits, production authentication and non-preview lifecycle. Never disable preview authentication or expiry to claim production readiness. Define temporary-media retention/restart promises explicitly; add durable state only if promised. Measure simultaneous extraction/video jobs, cancellation, memory/disk/timeouts before setting capacity. Release only an approved checked artifact; if merge changes the commit, build and verify that resulting commit, stable access, real downloads and rollback. No production service or public access is created by this PR.

## Fresh baseline — 9 November 2026

Base `c01d79ce8e21dd5352e39e159be367c0bc1e57db`: `npm run check` passed
(54 unit/integration tests, 15 browser tests, pinned secret scan).
Live development-Mac outcomes, separate from fixtures:

- `https://www.youtube.com/watch?v=jNQXAC9IVRw`: captions, JPEG and playable
  H.264/AAC MP4 succeeded (745,940 bytes, 320×240).
- `https://www.youtube.com/shorts/GolBkTYpHJo`: metadata/JPEG/portrait MP4
  succeeded (21,328,233 bytes, 1080×1920); caption retrieval failed.
- `https://www.youtube.com/post/Ugkxa-p54YTQ_wRftrCOOUSYSMwGjwElnXi1`:
  seven image references; first image fetch failed.
- `https://www.youtube.com/post/Ugkxx4vJhYTliHKiz3XG2JAqfixLxOnqVIa6`:
  text and original JPEG succeeded (1,283,820 bytes, 4268×4268).
- `https://www.youtube.com/post/UgkxTP-STltACBYAWt6jwFUIvENJGfN93yha`:
  Community page data unreadable.

These observations do not guarantee universal provider availability. Missing
caption speech remains issue #9; general comment-body collection is unsupported.

Renewal snapshots the exact active environment (and image identity when present) before changing lifecycle status. requestedExpiry records the authorized target; expiry remains the last verified serving expiry until activation or rollback restoration succeeds. A build, integrity failure or blocked restoration cannot advertise a renewed serving window. Status exposes both expiries and rollbackFailed; a failed restore leaves runtime health unverified. Failed or interrupted activation restores that artifact, applies the authorized renewed expiry to its owned environment, and verifies its revision; an older rollback cannot replace the current last-good artifact merely because renewal changed status.

## Preview environment control boundary

Reconciliation and every Compose invocation accept only the twelve baseline PREVIEW_* keys plus optional PREVIEW_PR_URL. Unknown, duplicate, missing baseline settings and all COMPOSE__/DOCKER__ entries fail before adoption or execution; do not remove unexpected entries merely to force adoption without investigating their origin. Existing exact legacy environments remain unchanged. The trusted repository/project PR URL fallback remains process-only.

Compose explicitly binds --project-name to the validated record, --project-directory and -f to the installed trusted release, and --env-file to the null device. Only the baseline preview values, a small runtime allowlist and the separately validated process-only speech settings described below are forwarded. Source/SHA and token paths must match the preview identity. The stored PREVIEW_DOCKERFILE is historical metadata only: execution always selects the installed trusted Dockerfile, permitting relocation of the trusted checkout without executing an old or injected script. The relative egress.py mount resolves under that same trusted directory.

Inherited GIT__, COMPOSE__ and DOCKER_* controls are removed from the controller child environment. Docker uses the operator HOME default .docker configuration (including its selected context and credentials), the fixed tool PATH, and SSH_AUTH_SOCK when needed; arbitrary environment overrides of host, context or configuration path are not supported. Operators must verify the default Docker context during authorized installation rather than rely on DOCKER_HOST/DOCKER_CONTEXT/DOCKER_CONFIG overrides. No runtime configuration or context is changed by this correction.

## Speech integration upgrade (#18)

The repository speech changes require a separately reviewed trusted Compose/controller/relay upgrade. The inspected `44ba7999` installation has neither Groq wiring nor exact relay permission; do not install this worktree or infer hosted speech from fixtures. No runtime was changed during implementation.

New trusted Compose mounts optional `secret_dir/groq.key` read-only at `/run/secrets/groq`, never in browser variables or build arguments. The controller checks only private regular-file metadata and forwards a path, never credential bytes. Missing files map to `/dev/null` and report missing credentials. Existing legacy environments remain byte-for-byte unchanged; optional operator `speech` settings require schema version 1. Supported settings are `concurrency` (1–20), `daily_budget_usd` (0–100) and `max_duration_seconds` (1–14400), with defaults 5/1/3600. Candidate environments cannot supply these settings or file paths. Installing/enabling them still requires explicit operator authorization.

The proposed exact relay code permits only `api.groq.com:443`; no Groq suffix, manifest additions or redirects. Uploads use the existing extraction proxy with bounded input/response sizes, deadlines, cancellation and fixed public errors. The app remains on its internal-only network. This is a proposed code permission, not installed permission.

Each PR runtime gets private host state at `root/state/speech/pr-N`, mounted at `/speech-state`, separate from `/data` scratch tmpfs. Reservations survive rebuild, rollback, retirement and re-enrollment; failed or ambiguous uploads are not refunded. Retain ledgers through the current UTC accounting day; any later operator cleanup must occur with that runtime stopped and must not reset same-day spending. Automatic controller cleanup never removes them. One small ledger per runtime is retained, with one backend process per runtime; this does not provide a global account billing cap. Existing tmpfs budget files, if any, require an explicitly reviewed conservative migration before enabling speech; never reset real reservations silently.

Scratch remains 1536 MiB; application reservations are capped at 1 GiB to leave headroom. App CPU/memory/PID limits and the two-preview installation cap are unchanged. Fixtures validate policy and real Compose parsing; runtime disk/memory/load and real Groq entitlement require installed proof. See [issue 18 evidence](issue-18-verification.md).
