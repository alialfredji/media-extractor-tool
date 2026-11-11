# Media Extractor Tool

Read README.md, CONTRIBUTING.md and docs/platform-development.md before changing code.

For implementation, PR delivery and feedback revisions, follow the repository skill
[media-extractor-review](.agents/skills/media-extractor-review/SKILL.md). It applies
on the development Mac and mac13. The agent owns preview enrollment and verification;
the maintainer should only need to plan, test the linked PR preview and leave feedback.

For UI/UX changes, read [DESIGN.md](DESIGN.md) before editing. Keep the paste → inspect → copy/download flow direct, product copy concise, and layout restrained. Reuse the installed shadcn Base UI components and semantic tokens. Preserve accessibility and the working YouTube flow; do not turn historical concepts or planned platforms into implied support.

Only YouTube is implemented. Preserve its behavior and the legacy extract_youtube MCP tool. Use the shared ExtractionService for HTTP and MCP. Never bypass URL validation, network allowlists, resource limits, cancellation or artifact containment.

Work from the assigned GitHub issue in an isolated branch/worktree. You are not alone: do not revert others' changes. Keep platform implementation in its own package. Coordinate shared contract, registry, UI and lockfile changes. Run npm run check, and record live provider results separately from fixture checks. A product review requires a working revision-labelled preview. Do not claim hosting or notifications exist until proven. Merge only after the maintainer approves.
