---
name: media-extractor-review
description: Deliver checked Media Extractor changes through the same PR and requested protected worktree preview.
---

# Media Extractor delivery

The maintainer owns scope, feedback and merge approval. The implementing agent
owns preparation, checks and review evidence. Read AGENTS.md, CONTRIBUTING.md,
README.md and applicable area instructions. Use an assigned issue and isolated
worktree for larger changes. Preserve YouTube and legacy MCP behavior.

Use Node 24/26 and npm 11; inspect installed versions. Run `npm run check` and
record automated results separately from live provider results. UI changes need
visual evidence; acquisition changes need actual media proof.

When a preview is requested, follow [the runbook](../../../docs/previews.md):
`npm run preview -- up` starts dev mode for 48 hours. Build mode is explicit.
The command verifies protected public access and sends the private link through
configured Hermes. Inspect serving and delivery outcomes independently. Missing
transport or unknown delivery is not success. No PR enrollment, controller,
durable feedback event, build queue or deployment polling is required.

Keep requested revisions in the same PR/worktree. Run appropriate checks, then
`npm run preview -- refresh --note "What changed and what to try"`. This briefly
restarts the app, preserves the tunnel where possible and sends the current link.
Record source HEAD, dirty status, mode, plain URL, expiry and delivery receipt.
Dev is a mutable worktree, not an immutable deployed SHA.

Use a concise PR body: Change, optional Risks and limits, Review. Link the issue
and verification record. Never put capability links in PRs or logs. Give the
maintainer the working preview promptly and state pending gates. Receipt evidence
does not prove the maintainer opened the link; ask for that confirmation and a real
revision. Never invent feedback or auto-merge. Retiring legacy machine resources
requires the plan's acceptance gate and exact ownership/backup evidence.
