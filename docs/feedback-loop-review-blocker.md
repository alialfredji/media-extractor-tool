> Historical preview workflow: controller/enrollment/deployment instructions and results below are superseded by [on-request worktree previews](previews.md). Product scope and historical evidence are preserved; do not execute the retired operational instructions.

# Independent review: migration correction

Status: environment-control escape corrected locally; 42 focused tests and full npm run check pass. Fresh independent release review remains pending. Do not commit/push, install or deploy yet.

The final independent review against baseline f3852b3216c4033be4fe402063a7f5833914d21b found a P1 compatibility regression: the new Compose definition requires PREVIEW_PR_URL, but existing baseline environments lack it. Rollback, restart recovery and retirement could fail before revocation.

The explicitly authorized focused correction supplies a process-only fallback from the trusted repository and matching stored project/PR identity. Inherited URL values cannot redirect it; present metadata must match exactly. No old environment file is rewritten by the compatibility layer. Image identity, access and lifetime are preserved; explicit renewal retains its existing behavior.

RED tests reproduced all three lifecycle failures using baseline-format environments and the real new Compose parser. GREEN tests exercise that same boundary, token revocation on retirement, immutable image/host/expiry/token preservation, unchanged environment bytes and wrong repo/PR rejection. The required-variable comparison found no analogous new requirement beyond PREVIEW_PR_URL. See [implementation evidence](feedback-loop-implementation.md) for final validation results.

The earlier two automatic correction cycles and this user-authorized correction are local implementation work, not real maintainer feedback-loop proof. All changes remain uncommitted/unpushed in shared/preview-review-loop. No live preview, controller, configuration, secret or schedule was changed.

Remaining gates: fresh independent review, authorized exact-revision delivery/installation, effective isolation and protected deployed-head verification on the same private preview, current provider verification, two real authorized feedback cycles with received private ready links, and controlled installed-runtime recovery demonstrations. Production remains out of scope.

## Operator config location follow-up

The subsequent migration finding is also resolved locally, pending fresh independent review. The live operator file is under the platform Git repository, outside app source. Read-only metadata/Git checks confirmed a 0600 operator-owned file, 0700 secrets directories, and ignored/untracked status. The former blanket Git-ancestor rejection incorrectly blocked that layout.

A real temporary Git repository now reproduces the layout and exercises load plus the migration CLI without relocating or modifying the candidate/state files. The narrow exception requires the configured platform to be the sole Git ancestor, private operator-owned config/directories under secret_dir, and real Git confirmation of untracked/ignored status. Tracked, unignored, app source/worktree/worker, nested-checkout, nonprivate and foreign-owner cases fail closed; inherited Git overrides cannot hide a tracked file. No live configuration, services, schedules, secrets or deployment were changed. See the implementation evidence for focused/full-check results.

## Legacy source ownership and renewal follow-up

The next independent review found a separate P1: the actual baseline controller state has no artifacts ledger, active snapshot or image fields. A clean linked baseline worktree was rejected, while renewal advanced the advertised expiry before that rejection. The explicit reconcile-legacy boundary now adopts only validated referenced deployed/rollback baseline artifacts, atomically, with real Git integrity checks. Ordinary builds still reject arbitrary unowned directories. Renewal tracks requestedExpiry separately and advances expiry only after verified activation/restoration. Enrollment and restart recovery use the same pending-renewal state.

Read-only live inspection printed only state keys/status; no live contents, credentials or capability links were printed. No live state, configuration, services, schedules, sources or secrets were changed. RED reproduced the missing reconciliation boundary and false renewal expiry; focused GREEN passed 37 tests, including persisted baseline-shaped state without new fields, CLI reconciliation, current/rollback source validation, renewal/rebuild/recovery, rejection cases and the prior config/Compose fixes. Full npm run check passed: 63 application tests, 98 deployment tests, 17 browser tests, typecheck, lint, formatting, build and secret scanning with no leaks. Full validation details are recorded in the implementation evidence. Commit/push and all live gates remain blocked pending fresh independent review and subsequent authorized delivery.

## Environment-control escape follow-up

The subsequent independent release review demonstrated a P1 Compose project targeting escape through arbitrary environment keys. The focused local correction rejects unknown/control keys before reconciliation or execution, restricts inherited/forwarded variables, explicitly binds the validated project, disables implicit dotenv loading, and binds build/script paths to the trusted release. Exact legacy PR URL fallback, ownership, renewal and environment-byte preservation remain covered. RED failed with 18 failures; focused GREEN passed 42 tests, including the real Compose parser and inherited source-control regression. No runtime activation occurred. Full npm run check passed: 63 application tests, 106 deployment tests, 17 browser tests, typecheck, lint, formatting, build and secret scanning (no leaks). Results are recorded in the implementation evidence; fresh independent release review is still required. No commit, push, installation, live write, provider call or notification was performed.
