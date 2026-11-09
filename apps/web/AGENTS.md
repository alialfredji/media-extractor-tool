# Browser application

Read the root [agent guide](../../AGENTS.md) and [DESIGN.md](../../DESIGN.md) before UI work.

- `src/main.tsx` mounts the app; `src/App.tsx` owns the current screen and interactions. `src/components/ui/` contains installed shadcn Base UI components; `src/lib/` holds small UI utilities.
- Reuse component variants, Lucide icons and semantic tokens from `../../tokens.css` and `src/index.css`. Match the existing monochrome light/dark design. Add elements only when the requested flow needs them.
- Keep the paste → inspect → copy/download flow direct. Preserve keyboard access, essential progress/error feedback, source aspect ratios and explicit download actions.
- Call the HTTP API; do not fetch providers directly or implement extraction rules in the browser. Use shared contract types. Keep platform-specific rendering explicit: a non-YouTube URL must not reach the YouTube player.
- Follow nearby React/TypeScript conventions. Extract focused components or helpers when useful to the change; do not turn a small UI fix into a rewrite of `App.tsx`.
- Verify the affected flow rendered on phone and desktop, including relevant themes, loading/error states and keyboard operation. Provide a screenshot for a small change or a working protected preview for larger review; identify the revision and whether content is fixture or live.
- Browser coverage lives in `../../tests/browser/`. Its fixtures do not establish live extraction reliability. Follow root checks and delivery requirements.
