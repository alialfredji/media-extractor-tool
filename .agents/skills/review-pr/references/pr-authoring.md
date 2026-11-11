# Prepare a reviewable PR

Keep descriptions short and simple. Explain the problem and result first. Use plain words, short sentences, line breaks and bullets where helpful. Keep technical terms when needed.

Add detail in proportion to the change's complexity and only when it helps the reviewer understand the work or make a judgment. Include relevant risks, limits, blockers, tradeoffs and review steps. Report meaningful cleanup or departures from the plan with their reason and impact.

Use the repository's template, or adapt [the bundled template](../assets/pull_request_template.md). Keep its heading names and order consistent. For the bundled structure: **Change**, optional **Risks and limits**, then **Review**. Put blockers with risks/limits, and previews/manual steps under Review. Use subheadings only when useful. Vary the amount of detail, not the top-level structure.

- Link the issue/spec when useful.
- Provide a starting point, useful examples and any specific decision needed.
- Every PR needs runnable review steps: setup, concrete input/action and observable expected result, relevant negative cases, and blocked tests/feedback instructions. Include manual feature checks where applicable; docs-only PRs can use formatting and link checks. Keep a compact checklist in the body even when linking a detailed guide. Concision must not remove actual test steps; never invent a preview or include private URLs/credentials.
- Include screenshots or a protected preview when required. Keep access secrets out of the description.
- Keep readiness gaps visible, including missing live checks or an outdated preview. Do not present fixtures as proof of live-provider behavior.
- Omit commit hashes, test counts, run histories, routine check lists, repeated rules and implementation diaries.

Required checks still run. Keep exact revisions and detailed results in CI, verification records or the handoff, separate from the description. Keep those records current after revisions. Include specific supporting evidence under Change or Review when it helps judgment, such as a screenshot or measured performance improvement.

Do not claim "fully tested" or imply approval. If asked only to draft, return the text without creating or updating a PR.
