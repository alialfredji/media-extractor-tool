# Shared contracts

This guide adds to [packages/AGENTS.md](../AGENTS.md).

- `src/index.ts` contains Zod schemas and inferred TypeScript types shared by extraction, server and web. Keep this package independent of provider implementations, transports and runtime storage.
- Treat changes as cross-layer API changes. Inspect consumers in both apps and platform packages; coordinate updates to fixtures, schema tests, HTTP/MCP responses and UI together.
- Preserve the meaning of nullability, availability states, IDs, defaults and validation bounds. Never satisfy a schema with invented provider values or silently reinterpret an existing field.
- The current schema contains YouTube-era concepts. Add only what an assigned integration needs, with explicit semantics and compatibility impact. Do not prebuild every future platform's model.
- `src/fixtures.ts` supplies deterministic test data; `src/index.test.ts` checks contract behavior. Verify affected consumers as well as schema tests, then run the root checks.
