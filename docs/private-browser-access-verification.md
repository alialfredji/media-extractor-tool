> Historical preview workflow: controller/enrollment/deployment instructions and results below are superseded by [on-request worktree previews](previews.md). Product scope and historical evidence are preserved; do not execute the retired operational instructions.

# Private browser access verification — issue #10 / PR #13

Current bounded follow-up, 10 November 2026, from committed base
6171074b4bd596050eedf681a4d02d83f097b27e on shared/preview-review-loop.
This uncommitted correction changes only the trusted controller/notifier,
their two test files and this report. No commit, push, install, deployment,
notification, server configuration or schedule writes were performed.
No LinkedIn implementation was added.

## Access behavior and final correction

The unauthenticated root serves a minimal landing with nonce CSP, no external
resources, no-store and no-referrer. Its script synchronously removes the access
fragment before a bounded same-origin POST exchanges the token for a Secure,
HttpOnly, SameSite=Strict, host-only cookie. API, app assets, MCP and artifact
handlers stay behind auth. MCP Bearer and extract_youtube are preserved.

The browser cookie is HMAC-SHA256 with a browser-only purpose, origin and absolute
expiry, keyed by the existing preview secret. It contains no raw secret and needs
no session store. Normal rebuilds preserve the secret and existing absolute
expiry; navigation, refresh and downloads do not extend that expiry. Explicit
agent renewal requires reopening the private link for a new cookie.

The final reviewer-found gap was direct static index.html: index:false only
suppresses automatic directory indexes. With an existing cookie, static served
that HTML without the fragment bootstrap. Both /index.html and /%69ndex%2ehtml
left the fragment in history while the app module executed.

The smallest routing correction decodes the path before the static middleware
and sends HTML entrypaths through the existing SPA response with its bootstrap.
The static middleware retains its malformed-URL behavior. Non-preview local
static behavior and the canonical root-link exchange are preserved.

The browser regression uses an already authenticated HTTPS context, navigates to
both explicit/encoded index paths, and records only whether a fragment was
visible when a module began. Those booleans persist across the successful
exchange's canonical-root redirect, so a later clean page cannot hide an earlier
unsafe module execution. No credential-bearing URL, request body or trace is
logged. Screenshots occur only after the fragment is removed and the app is
visible; automatic screenshots, traces and video remain disabled.

## Current TDD and validation

| Command                                                                    | Before routing fix                                                                                                       | After routing fix                                                     |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| npm run test:browser -- tests/browser/access.spec.ts                       | exit 1: four boolean assertion failures across direct and encoded index paths (fragment present and module saw fragment) | exit 0: focused browser test, including both regression steps, passed |
| npm test -- apps/server/src/access.test.ts apps/server/src/runtime.test.ts | existing auth coverage                                                                                                   | exit 0: 3 tests passed                                                |

The first post-fix browser attempt exposed an overly strict test wait for the
index pathname: successful exchange intentionally redirects to the canonical
root. The wait now accepts that legitimate redirect while retaining every module
observation and the fragment-clear assertions. The focused browser rerun passed.

Current full npm run check passed on the combined working tree: 58 unit/integration
tests, 41 deployment tests, 17 browser tests, typecheck, lint, formatting,
production build and pinned Gitleaks (no leaks). Deployment count includes the
two approved-DM regressions below. Fixture success is not activation approval.
The current follow-up did not send a live message.

The installed-runtime help probe is host-aware: when mac13's Hermes installation
is absent (as on the Linux GitHub runner), only that live probe is skipped.
Mocked command-builder and security regressions still run everywhere. Parent
verified both the absent-runtime skip without launcher invocation and the real
mac13 probe passing with no skip. The first pushed CI run exposed this environment
mismatch before deployment; it was not treated as an application/provider failure.

## Approved private DM follow-up — 10 November 2026

The controller and trusted adapter each pin the one approved Slack DM. A
different syntactically valid DM now fails before runtime resolution or send;
existing malformed, shared-channel and approved-target cases remain covered.
Both new tests first failed on the committed base for accepting the other DM,
then passed after the exact-target checks. Focused Python suites passed with
15 controller hardening tests and 4 notifier tests. The full check passed with
41 deployment tests, and the existing skill validator returned "Skill is valid!".
No live send or notification was made in this follow-up.

## Toolchain and exact verification commands

Verified Node 26.7.0/npm 11.19.0 at the path below; Node 24's installed npm is 12.
Use /usr/bin/python3 for controller/public checks (parent verified system TLS
trust; Homebrew urllib fails CA verification). All new test temporary files use
/Users/admin/.hermes/cache/scratch. Existing Chromium, Gitleaks 8.30.1 and skill
validator assets below are reused read-only; no global tools were changed.

Run from /Users/admin/dev/projects/media-extractor-review-loop:

```sh
export PATH="/Users/admin/.hermes/tools/node-26.7.0-darwin-x64/bin:/usr/bin:/bin:/private/tmp/extractor-gitleaks:$PATH"
export TMPDIR=/Users/admin/.hermes/cache/scratch
export TMP="$TMPDIR" TEMP="$TMPDIR"
export npm_config_cache="$TMPDIR/npm-cache"
export PYTHONDONTWRITEBYTECODE=1
export PLAYWRIGHT_BROWSERS_PATH=/private/tmp/extractor-browsers
node --version
npm --version
npm test -- apps/server/src/access.test.ts apps/server/src/runtime.test.ts
npm run test:browser -- tests/browser/access.spec.ts
npm run check
/private/tmp/extractor-skill-validator/bin/python -B /Users/admin/.codex/skills/.system/skill-creator/scripts/quick_validate.py .agents/skills/media-extractor-review
git diff --check
git status --short --branch
```

The obsolete patch was a regular untracked file (git ls-files returned no tracked
entry; git status reported ??). It was removed after confirming the parent-applied
private-delivery guidance exists in the skill. The skill itself was not edited.

Sanitized evidence: test-results/private-access-desktop.png and
test-results/private-access-phone.png (ignored artifacts). Initial desktop/phone
captures were visually inspected; the final browser rerun regenerates them only
after fragment removal.

## Remaining activation gates — parent-owned

- Parent verified the actual dynamic Hermes launch with a no-message help probe
  and exercised the adapter with a clearly identified token-free setup message.
  Hermes returned success and a safe Slack message ID. The initial setup message
  received the maintainer's confirmation; receipt of the new ready access link still needs
  real confirmation. No private link has been declared ready from fixtures.
- Public deployed-revision verification, current live-provider behavior and a
  real maintainer-feedback revision/publication cycle remain unproven in this local
  report. The controller is not installed from this working tree.
- The existing default-profile worker is host-local with board/worktree isolation,
  not a container security sandbox. Parent explicitly selected a local-only board
  transport contract because the private GitHub rules endpoint returns HTTP 403;
  trusted feedback.py still requires a new current same-PR branch SHA with passing
  GitHub checks before durable completion. Local-only transport is not publication
  evidence. No visibility/account change is needed. Real worker execution remains
  an activation gate, and no feedback was fabricated.
- Parent's full combined check and skill validation passed. Independent final
  review, committed/pushed exact-SHA CI, trusted installation, public browser/media
  verification and safe ready delivery are required before review activation.

## Initial historical TDD evidence — 10 November 2026

The initial access slices observed these failures before their implementation:
unauthenticated root returned 401 instead of a minimal landing; existing-cookie
and same-document links retained fragments; controller rebuild moved absolute
expiry; notification text required a password; and raw delivery failure output
was persisted. Focused tests passed after each slice. Later controller hardening
and feedback tests remain in the working tree for parent review. Earlier partial
and superseded full-run counts are omitted in favor of the current result above.
