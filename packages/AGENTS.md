# Shared and platform packages

Read the root [agent guide](../AGENTS.md). `contracts/` defines shared data; other packages implement individual providers. Contract edits also follow [contracts/AGENTS.md](contracts/AGENTS.md).

- For platform work, read [the development contract](../docs/platform-development.md), the relevant roadmap section and the package README. Keep one platform per issue/PR and own its implementation and tests.
- Keep provider URL identification, network policy, parsing and acquisition in `packages/<platform>/`. Packages must not depend on browser components or transport handlers. The current adapter interface lives in `apps/server/src/platforms.ts`; coordinate bounded changes rather than redesigning it speculatively.
- Identify supported URLs without fetching. Reject unsupported hosts, protocols, credentials and object paths; validate redirects/DNS and bound response size/time. Never borrow another provider's allowlist without establishing that it applies.
- Return normalized contract data with honest unavailable/partial states. Do not invent metadata. Preserve media ordering and identity; later acquisition must refer to the correct asset.
- Keep subprocess arguments controlled, network inputs constrained, output files validated, cancellation effective and temporary files cleaned. Read the YouTube README before changing its acquisition/network behavior.
- Add helpers to shared packages only for demonstrated shared behavior; similar-looking provider rules can differ. Keep platform fixes local where possible.
- Keep focused tests beside source (`*.test.ts`). Cover affected success, rejection and failure cases; run root checks and record current public-provider results separately. Actual downloadable/playable files are stronger evidence than metadata or a returned URL.
