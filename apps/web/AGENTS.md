# Browser application

Read [DESIGN.md](../../DESIGN.md). Root workflow and delivery rules apply.

- Entry: `src/main.tsx`; screen/state: `src/App.tsx`; controls: `src/components/ui/`; helpers: `src/lib/`.
- Reuse shadcn Base UI variants, Lucide icons and semantic tokens (`../../tokens.css`, `src/index.css`). Keep the monochrome light/dark design; add only elements the flow needs.
- Preserve direct paste → inspect → copy/download, keyboard access, progress/errors, aspect ratios and explicit download actions.
- Use HTTP and shared contract types; provider fetching/extraction belongs on the server. Render by platform; never send non-YouTube URLs to its player.
- Match nearby React/TypeScript. Extract focused components/helpers when useful; avoid rewriting `App.tsx` for a small fix.
- Inspect phone/desktop, relevant themes, loading/errors and keyboard behavior. Provide the screenshot or protected preview required by CONTRIBUTING.
- Browser tests: `../../tests/browser/`; fixtures do not prove live extraction.
