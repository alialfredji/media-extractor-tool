# Shared and platform packages

Root workflow applies. `contracts/` defines shared data and has [nested guidance](contracts/AGENTS.md); other packages implement providers.

- Platform work: read [the platform contract](../docs/platform-development.md), relevant roadmap section and package README. Own package/tests; one platform per issue/PR.
- Keep URL identification, network policy, parsing and acquisition in `packages/<platform>/`, independent of UI/transports. Coordinate bounded changes to `PlatformAdapter` in `apps/server/src/platforms.ts`.
- Identify URLs without fetching; reject unsupported hosts, protocols, credentials and paths. Validate DNS/redirects, bound response time/bytes, and establish provider-specific allowlists.
- Normalize to shared contracts with honest unavailable/partial states; never invent metadata. Preserve asset identity/order through acquisition.
- Control subprocess arguments/network inputs; validate output files; preserve cancellation/cleanup. Read the YouTube README before acquisition/network edits.
- Share helpers only for demonstrated common behavior; keep provider fixes local where possible.
- Colocate `*.test.ts` covering affected success/rejection/failure cases. Root checks and separate live proof apply; verify downloadable/playable bytes, not just metadata/URLs.
