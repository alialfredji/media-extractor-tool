# Prepare a reviewable PR

Use the repository's existing template first. Otherwise adapt [the bundled template](../assets/pull_request_template.md). Keep one short account of the problem and resulting behavior; avoid a chronological implementation diary.

- Link the issue/spec and describe meaningful exclusions or tradeoffs.
- Provide evidence appropriate to the change: exact checks/results, useful before/after behavior, screenshots for visual changes, or benchmark inputs/results for performance claims. Use `not run` with the reason when needed. Never turn a fixture result into a live-provider claim.
- Explain the important failure risk, compatibility/data/security consequences, and recovery or rollback where relevant. Keep low-risk changes short; omit irrelevant prompts.
- Give reviewers a starting point and the specific decision they need to make. Include a revision-matched preview and short manual steps when project policy/product changes require them. Keep access secrets out of the PR body.

State the revision for manual/runtime evidence; use the commit SHA supplied by CI for CI evidence. Refresh after substantive revisions. A link to CI is better than pasted logs. Diagrams help when interactions need explanation; they are not mandatory for simple changes.

Do not add broad attestations such as "fully tested" or checkboxes that imply checks were executed. A review recommendation is separate from checks, maintainer approval and merge authorization. If asked only to draft, return the text without creating/updating a PR.
