# Development

Follow README.md to install and run. Use `npm run check` before opening a PR.

For implementation and review delivery, follow the repository
[media-extractor-review skill](.agents/skills/media-extractor-review/SKILL.md).
Agents handle preview enrollment, verification and revisions. The
[LinkedIn handoff](docs/linkedin-handoff.md) includes a mac13 task prompt and test guide.

Use the default PR template and [review guidance](docs/review.md) to describe the change, evidence, risk and review focus. Keep automated checks separate from current live-provider results; product reviews need a working revision-matched preview. The reusable `review-pr` and `review-security` skills can assist locally, but do not replace required checks or the maintainer's approval.

For a platform integration, claim its GitHub issue and create an isolated branch/worktree from the current main branch. Follow [the platform development guide](docs/platform-development.md). Keep one platform per PR. Do not implement another platform as incidental scope.

You are not alone in the repository. Preserve other work. Own your platform package and its tests; coordinate shared contract, registry, dependency/lockfile and UI edits before making them. Never merge without the maintainer's review.
