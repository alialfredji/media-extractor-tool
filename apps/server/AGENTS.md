# Backend application

Read the root [agent guide](../../AGENTS.md). Consult the [architecture map](../../docs/architecture.md) for the full request path.

- `src/index.ts` wires startup and shutdown; `http.ts` and `mcp.ts` adapt transports; `service.ts` owns extraction records, asset access, download jobs, limits and cleanup; `platforms.ts` defines the adapter interface and enabled registry.
- Keep transport handlers thin and route behavior through the same `ExtractionService`. Preserve HTTP/MCP parity and the `extract_youtube` compatibility tool.
- Dispatch later image/download operations through the adapter that created the extraction. Provider fetching/parsing belongs in `packages/<platform>/`, not transport handlers.
- Validate inputs at trust boundaries, preserve public error handling and bounded responses, and keep cancellation/deadlines and cleanup effective across failures.
- Public calls use extraction/asset/job IDs, never arbitrary filesystem paths. Preserve artifact containment, loopback binding and the local MCP boundary. Exposing the application needs the protected preview path, not a changed bind address.
- `src/server.test.ts` covers service/transport behavior. For changed behavior, verify both HTTP and MCP, plus actual media bytes when acquisition is affected. Keep provider evidence separate from fixture checks.
- Coordinate adapter interface, contract and registry edits with affected package/UI work. Do not register incomplete adapters.
