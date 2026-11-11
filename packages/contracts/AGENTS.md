# Shared contracts

[Parent guidance](../AGENTS.md) applies.

- `src/index.ts`: Zod schemas/inferred types. Keep independent of provider implementations, transports and runtime storage.
- Changes affect all layers: inspect apps/packages and coordinate fixtures, schema tests, HTTP/MCP and UI updates.
- Preserve nullability, availability states, IDs, defaults and validation bounds. Never invent values or silently reinterpret fields.
- YouTube-era fields need explicit semantics/compatibility decisions when extending them. Add only what the assigned integration needs.
- `src/fixtures.ts`: deterministic data; `src/index.test.ts`: schema tests. Verify affected consumers and root checks too.
