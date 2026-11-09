# Backend application

Root workflow and delivery rules apply. File roles: [architecture](../../docs/architecture.md).

- Keep `http.ts`/`mcp.ts` thin; share behavior through `ExtractionService` (`service.ts`). Preserve HTTP/MCP parity and legacy `extract_youtube`.
- Later image/download operations use the extraction's original adapter. Provider fetching/parsing belongs in `packages/<platform>/`.
- Validate trust-boundary inputs; preserve public error handling, bounded responses, deadlines, cancellation and cleanup on failures.
- Public calls use extraction/asset/job IDs, never arbitrary paths. Preserve artifact containment, loopback binding and local MCP. Remote previews use the protected gateway, not public application binding.
- `src/server.test.ts` covers service/transports. Verify affected HTTP/MCP behavior and actual media bytes for acquisition changes; separate fixtures from live results.
- Coordinate `platforms.ts` interface/registry changes with packages, contracts and UI. Enable only completed adapters.
