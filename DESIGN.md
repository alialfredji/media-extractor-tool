# Media Extractor Tool — UI/UX

Read this before interface changes. It defines current product direction and acceptance guidance, not permission to add features. Preserve explicit task requirements and repository safety/review rules. This guide is self-contained so agents and contributors do not need the maintainer's global configuration.

## Purpose and scope

The maintainer uses this utility on phone and desktop to paste a public media link, inspect the result, and copy text or download usable assets. The result is the product. Keep the working flow reliable and easy to get started with.

External AI tools use the extracted content for summaries, plans, writing, repurposing and image references. Keep those downstream workflows outside this extraction tool; do not add AI authoring actions as incidental UI scope.

Only YouTube is currently enabled, including videos, Shorts, and Community posts. Add other platforms individually under [the platform contract](docs/platform-development.md). HTTP and MCP use the same service; UI labels must reflect actual capabilities rather than imply universal support.

## Current design baseline

- Utilitarian monochrome Workbench, light/dark themes, self-hosted Geist/Geist Mono, and semantic tokens in `tokens.css` and `apps/web/src/index.css`.
- Installed shadcn Base UI components, `base-nova` configuration in `apps/web/components.json`, and Lucide icons. Reuse source components, variants, and accessible composition before writing custom controls.
- Input first, useful result second. No marketing hero, slogan, feature grid, dashboard sidebar, decorative motion, or permanent technical explanation.
- Use readable spacing and hierarchy. Cards may represent extraction results; avoid a bordered container around every field, paragraph, or action.

## Interaction contract

- Keep link entry and submission obvious. Support ordinary paste and keyboard use without unnecessary clipboard permissions. Place validation beside the field.
- Keep common copy/download actions easy to find. Use precise labels such as “Download MP4” and “Download thumbnail”; avoid generic calls to action.
- Preserve the current quality choices: 480p, 720p, 1080p, and Best; 720p is the browser default. Never imply upscaling or a quality the source cannot provide.
- Downloads start only after an explicit action; save the file automatically when preparation finishes. Do not require a second click merely because preparation was asynchronous.
- Preserve source aspect ratios and appropriate playback behavior. Keep long text selectable. Copy full relevant text even if its display is collapsed, and show concise copy feedback.
- Description/post text, transcript, and technical details expand on demand. Keep the full-text/timestamp transcript choice. Do not expose raw provider JSON, diagnostics, or implementation explanations as the primary result.
- Represent unavailable, partial, unsupported, and failed content honestly. Keep successful content usable when an independent operation fails; offer relevant retry/cancellation where supported.
- Preserve the theme preference and system-based initial choice. Keep phone controls reachable without hover, clipping, nested scroll traps, or shrinking text to fit.

## Patterns and copy

Use simple rows and separators for related metadata; accordions for optional long text/details; a table when comparison benefits from columns; a dialog for a separate decision. Add tabs, filters, or menus only when the workflow needs them. Do not repeat information across summaries, badges, captions, and banners.

Use short, familiar labels. Add helper text only for uncertainty, consequences, or limitations. A result should expose useful content and actions rather than explain the application. Keep setup, architecture, and deployment instructions in documentation.

## Boundaries and historical references

[README.md](README.md) describes current capabilities. [plans/reference/design.md](plans/reference/design.md) is an older concept source: its violet/Inter styling, recent-link storage, and broader export controls are not the current baseline or automatic implementation requirements. Preserve approved behavior; use explicit new scope to introduce those features.

There are currently no accounts, database, AI generation, publishing, or Save for Later storage integration. Do not add them incidentally. Keep temporary preview operations separate from durable hosting. A UI must not imply persistence or successful provider support that has not been established.

## Acceptance for UI changes

- Inspect the affected flow on a narrow phone and desktop, in relevant themes and states. Check long titles/URLs/text, portrait media, keyboard operation, focus, labels, contrast, touch targets, and horizontal overflow.
- Verify the changed action end to end; use fixture tests for regressions and record live provider behavior separately. Run `npm run check` for code changes, as required by AGENTS.md.
- Remove unnecessary text, panels, choices, and steps; retain essential feedback and access to full content.
- Every UI change needs visible evidence for the maintainer. A screenshot can suffice for a small fix; identify its revision and fixture/live context. Larger product/platform reviews require a working protected preview labelled with platform and deployed revision, plus short test steps and known limits. Follow [CONTRIBUTING.md](CONTRIBUTING.md) for the quick-fix exception and isolated PR workflow; The maintainer approves before merge.
