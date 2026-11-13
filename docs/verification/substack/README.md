# Substack review evidence

Implementation in the isolated `alialfredji/Substack` worktree, base main
`3fbc331a8438a06718b2d913b82f37e1b10c6e58`, 13 November 2026.
Owner: @alialfredji / Codex session; issue #7. The four handoff files were copied
from the original checkout; its other changes and environment were untouched.
The committed destination plan was older; no destination working edits existed.

This is a draft integration. `live.json` records extraction outcomes separately
for real HTTP and MCP SDK requests, and actual file retrieval. A successful
metadata extraction does not establish video, transcript or comments coverage.
Fixture results are separate from live provider evidence. MCP SDK use is **not**
actual AI-client acceptance.

Current explicit limits: anonymous public material only; paid previews retain
their notices. Custom-domain verification currently returns HTTP 403 at public
publication lookups. Profiles/feeds do not bulk crawl. Chat preview and additional
URL-family coverage remain pending. Comments use a cached bounded public response,
500 retained, 50 default/100 maximum per read, always marked partial; provider
pagination/completeness is not established. No authenticated bypass or paid
provider was enabled. Source captions are accepted only from metadata attached to
the selected upload; full-episode captions on paid previews remain withheld.

Shared additions: optional body/subtitle/language/publication/links/features,
author identity and reposts, ordered/role/duration asset metadata, audio assets,
bounded body/link/asset reads, shared comments operation, audio download/speech
eligibility. Schema version stays 1 because existing required fields and legacy
YouTube payloads remain valid; new enum members require consumers to handle them.
Acquisition URLs stay in the service and are hidden from Substack public assets.

Pending acceptance includes complete old-adapter optional-field parity,
custom-domain relationship verification, chat metadata, all additional URL
classes, exact per-asset caption and speech live proof, multi-video selection,
artifact expiry/cancellation live proof, real AI-client retrieval, and current
YouTube provider acquisition. These are not passed by the fixture suite.

Reproduce public-provider transport evidence with `npx tsx scripts/qa-substack.ts`.
It starts an isolated loopback service; no keys or signed source URLs belong in
the evidence. System FFprobe must be available for media validation.
