# Clear PR descriptions

Created: 2026-11-10
Updated: 2026-11-10
Status: implemented; PR #17 open for review

## PR opened — 2026-11-10

At the maintainer's explicit request, pushed `docs/clear-pr-descriptions` and opened https://github.com/alialfredji/media-extractor-tool/pull/17 against main. Its description uses Change and Review, omitting unnecessary Risks and limits. Confirmed GitHub reports the branch mergeable. PR is not merged; CI completion and maintainer review remain separate from creation.

## Current brief

The maintainer wants PR descriptions that are easy to understand and review. Use simple words, needed technical terms, short sentences, line breaks and bullets. Keep meaningful detail, risks, blockers and review steps. Omit commit hashes and routine test-run reporting. Use general wording without personal names. Scope is this repository first. The maintainer approved Change → optional Risks and limits → Review and explicitly authorized implementation. Changes are committed locally; merge, GitHub description edits and broader adoption remain separate.

## Evidence checked

- `.github/pull_request_template.md`: Change, Evidence, Risk, Review sections; asks for concise problem/result and removing irrelevant prompts. Also contains substantial project evidence prompts.
- `CONTRIBUTING.md`: directs authors to the template and `docs/review.md`.
- `docs/review.md`: currently requires revision-specific checks, separate live-provider evidence, and working protected previews for product changes. The latest user instruction overrides hash/test-run reporting in these drafts. Permanent authoring prompts need alignment; underlying verification is still required.
- Read all five PR descriptions through the GitHub connector on 10 November 2026 at 10:16 UTC: #12 and #14 merged; #13 and #16 open/draft; #15 open. Saved original bodies under `docs/pr-description-drafts/originals/` and rewrites under `docs/pr-description-drafts/`.
- Also read the local review-pr skill, authoring reference, bundled templates, README, contribution and platform guides. Existing guidance already asks for concise output; the examples still contain dense wording and repeated status information. This is an observation about the writing, not a claim of faulty engineering review.

## Earlier proposal — superseded in part

Use a short explanation of the problem and result, the checks and gaps, and what the maintainer should try or decide. Include risks only when meaningful. Scale detail to the change instead of imposing a hard word limit. Keep required evidence accessible; a compact body may link to detailed results.

The maintainer chose to retain detail in the body and simplify the language instead of shortening through links. No hard word limit is proposed.

## First round resolved

1. This repository first; inspect its existing review files and folder.
2. Keep detail while reducing fluff, filler and clutter. This supersedes the assistant's short-body/linked-detail proposal.
3. Generate local Markdown versions for all PRs so the maintainer can compare them with GitHub.

## Completed authorized work

- Created drafts for PRs #12–#16, original snapshots and an index at `docs/pr-description-drafts/README.md` with GitHub links and a proposed permanent writing rule.
- First pass was approximately 12–17% shorter and kept hashes/test counts. Superseded by the second pass below. No engineering checks or provider/preview checks were rerun.
- Formatted the six authored draft/index files; left snapshots unformatted. GitHub and existing guidance remain unchanged.

## Open decision and proposed next action

The maintainer accepted the second-pass examples, approved the proposed structure after discussing tradeoffs, and requested the necessary changes. Implemented and committed the repo-local guidance on `docs/clear-pr-descriptions`. GitHub publication, merge and broader adoption have not been performed. Next: review/land this branch and assess descriptions on upcoming PRs.

## Implementation complete — 2026-11-10

Eight files updated in sibling worktree `../media-extractor-tool-pr-writing-trial`: project/fallback PR templates, authoring reference, review guide, platform contract, CONTRIBUTING, root AGENTS and the platform issue template. The last two changes remove personal references from the affected workflow instructions. Supporting evidence belongs under Change or Review only when useful to judgment. Required checks, actual-media proof and revision-matched preview verification remain intact and recorded outside routine PR prose. Formatting, whitespace, all 23 local links/anchors and skill validation passed. All six examples match the two allowed heading sequences. Committed locally on `docs/clear-pr-descriptions`; worktree is clean. Main and GitHub are unchanged. Docs-only: no runtime checks or live-provider calls needed. No remaining design questions; review/merge and future real-PR evaluation are next.

## Latest correction

Use role-based wording throughout documentation, skills and examples so anybody can use them. Removed personal names from the comparison files and this record, including saved originals; replaced the personal worktree path with a placeholder. Kept functional GitHub and preview links. Originals are now explicitly labelled as adapted snapshots.

## Second-pass direction — 2026-11-10

The maintainer explicitly rejected commit hashes and test-run details as irrelevant. Short sentences, line breaks and bullets are welcome if meaning remains clear. All five drafts now omit hashes, test counts, run histories and routine check lists, and remove repeated rules, incidental branch history and low-value implementation detail. Keep practical review steps, meaningful risks/limits and readiness gaps, including the outdated preview and unproven feedback loop. The saved originals remain comparison material. This pass was subsequently accepted.

## Agreed direction — 2026-11-10

Prefer short descriptions. Add explanation when the complexity of a change makes it useful for understanding or judgment. Use simple language and retain necessary technical terms. Specific facts, risks, limits, blockers and decisions belong when relevant; completeness does not mean reproducing the implementation diary or test reporting. No personal names, rigid word limit or mandatory filler sections. Success means a reviewer can understand what changed and make an informed judgment with minimal reading. Accepted tradeoff: routine traceability and test-run metadata stay outside the description. Required engineering verification is not removed. The agreed rule is saved in `docs/pr-description-drafts/README.md`; integration into permanent guidance is the next action.

## Trial prepared — 2026-11-10

Refreshed GitHub PR list: still only #12–#16. Prepared six guidance edits in sibling worktree `../media-extractor-tool-pr-writing-trial`, branch `docs/clear-pr-descriptions`: project/fallback templates, skill authoring reference, review guide, platform contract and CONTRIBUTING. Removed contradictory body requirements for hashes/test reporting while retaining engineering checks and revision-matched preview requirements in separate records. Personal references in changed guidance use maintainer roles. Changes are local and uncommitted; main guidance and GitHub are unchanged. Formatting, all 12 local links/anchors, whitespace and skill validation passed. The validator initially lacked PyYAML; rerunning through an isolated uv environment succeeded without repo dependency changes. No runtime checks required for docs-only work. Added `docs/pr-description-drafts/trial-guidance-change.md` as a proposed description of this real local change, not an existing GitHub PR. Evaluate upcoming PRs for clarity and sufficient context before broader adoption.

## Structure correction — 2026-11-10

The maintainer questioned inconsistent draft headings and whether the template has the right structure. Verified that drafts varied between Change/Review, Change/Limits/Review, Change/Blocked/Preview/Review and Change/Risks and limits/Review/Blocked. The proposed template did not clearly constrain heading names/order. Corrected the trial templates and authoring/review guidance to use Change, optional Risks and limits, then Review. Normalized all six local examples: blockers belong with risks/limits; previews and manual steps under Review. Extra explanation may use subheadings within those sections. This supersedes the earlier assistant proposal of entirely flexible sections; the user's accepted priority of short, useful descriptions stays unchanged. Main's old Change/Evidence/Risk/Review template and GitHub remain unchanged pending merge.
