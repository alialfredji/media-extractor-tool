# LinkedIn agent implementation plan

Updated 13 November 2026. Implement the complete LinkedIn extraction scope in
Media Extractor Tool through the existing browser, HTTP API and MCP service.
This replaces the earlier copied roadmap material in this file. Historical
source details remain in the [source audit](../docs/linkedin-integration-map.md).
The scope and attention guide are recorded in linkedin-decisions.md;
no implementation, deployment, worker or GitHub issue update is performed here.

## Read order and authority

1. Root AGENTS.md, CONTRIBUTING.md, README.md and applicable nested instructions.
2. [Attention guide](linkedin-decisions.md): settled requirements and escalation points.
3. [Source audit and complete field inventory](../docs/linkedin-integration-map.md).
4. [Platform contract](../docs/platform-development.md),
   [architecture](../docs/architecture.md), [speech contract](../docs/TRANSCRIPTION.md),
   DESIGN.md when changing UI, and
   [delivery skill](../.agents/skills/media-extractor-review/SKILL.md).

Current code and accepted decisions govern implementation. The audit is source
parity evidence, not a runtime dependency or a current provider guarantee.
The old [server handoff](../docs/linkedin-handoff.md) contains historical operating
instructions; use the current delivery skill and [preview runbook](../docs/previews.md).

## Required outcome

- Every submitted LinkedIn URL gets a bounded, useful outcome. Supported public
  content exposes all source fields that are actually available; unsupported,
  restricted, deleted, blocked and transient failures are distinguishable.
- Public post/article text, author and dates, available counts and keywords,
  images, video, document carousels/page text, sampled comments, linked-page
  relations, source captions and shared server speech have explicit coverage.
- Browser and MCP can inspect/copy the same normalized data and obtain actual
  media bytes. No phone, signed-in browser or old checkout is required at runtime.
- YouTube video, Short, Community, legacy MCP and existing speech keep working.
- Required features with unresolved provider feasibility stay visible as blockers
  or explicitly accepted limits. Shipping a text-only slice is not full completion.

Do not add downstream summaries/writing, a database/library, recursive crawling,
full-comment scraping, authenticated access, paid acquisition, OCR, reconstructed
PDF or bulk archives unless separately selected in the decision record.
New features needed for typed comments/documents and honest platform rendering
are within the intended integration scope.

## Assignment and working boundaries

Use existing [issue #3](https://github.com/alialfredji/media-extractor-tool/issues/3).
At implementation kickoff, claim it and record owner, current main base SHA,
isolated branch/worktree, settled requirements, expected URL/content coverage,
owned files and coordinated edits. Suggested branch: platform/linkedin. Inspect
working changes before editing and preserve other work. Use current Node/npm
requirements from the repository. Do not resume an old detached deployment.

Own packages/linkedin and its tests. Coordinate contracts, registry, service,
HTTP/MCP, web, transport/relay, dependencies and lockfile with other platform work.
One LinkedIn PR is the default; a prerequisite shared PR needs a recorded reason,
owner and dependency. Read nested instructions when entering each area.

This local plan and issue body are not automatically synchronized. At authorized
implementation kickoff, update issue #3 with the accepted plan/links and current
scope; do not create a duplicate issue or treat an old issue body as newer scope.

## Execution sequence and gates

Dependencies: A → B → C → D → E → F → G. Source fixtures and UI design can be
prepared while B establishes live feasibility, but do not register an adapter
or promise acquisition until its actual behavior works. No parallel workers are
required. Rebase shared changes against current accepted contracts as needed.

### A — Record requirements and establish the baseline

**Work:** record the requirements and defaults from the attention guide;
inspect source and target revisions; record existing check/provider limitations.
Read shared speech and transport code rather than recreating them.

**Deliverables:** requirement record; file ownership list; initial coverage
ledger described below; current YouTube baseline evidence. Distinguish preexisting
failures from regressions. Planning acceptance is not merge or deployment approval.

**Exit:** product boundary and compatibility requirements are clear. Routine
engineering decisions remain agent-owned.

### B — Verify public feasibility and select bounded acquisition

**Work:** build a dated sample set covering text, single/multiple image, document,
video with/without exposed captions, article, profile, organization, job, event,
newsletter, shortlink and unavailable content. Historical samples in the audit
are starting points only. Capture redacted minimal fixtures of relevant public
structures; keep secrets and expiring capability URLs out of durable evidence.

Check page identity, JSON-LD root selection, actual media/CDN hosts, document
manifests and page counts, comment coverage, source-caption formats, video/audio
formats and duration. Confirm each selected media source can resolve independently.
Measure response sizes and latency. A generic yt-dlp platform entry does not prove
LinkedIn support. Do not use cookies or a paid provider to conceal a public failure.

**Deliverables:** fixture corpus and per-family feasibility ledger; proposed exact
host/redirect rules; direct-media versus guarded yt-dlp choice; list of unavailable
features and their cause. If a core acquisition path fails, bring Ali the concrete
public-access alternatives with cost/access implications instead of silently shrinking the scope.

**Exit:** enough current evidence to design supported paths and honest failure
states. Safe parser/contract work may continue for unavailable families; live
acceptance for those families remains open.

### C — Extend shared contracts and consumer compatibility

**Files:** packages/contracts/src/index.ts, fixtures/tests and affected consumers.
Use the complete source-field table in the audit as a mapping checklist.

**Contract proposal:** optional bounded comments and document collections;
document groups/pages referencing image asset IDs with explicit positions;
reported/captured counts and coverage/truncation; modified date, follower counts
and keywords; typed identity for additional public object families; linked-page
relations distinct from video relations; per-feature availability and provenance.
Reuse existing diagnostics where sufficient; do not create competing status
systems. Schema names are proposals, not mandated APIs.

Each feature must distinguish available, partial, unavailable, not applicable and
failed outcomes where relevant, with a bounded reason and counts. Comments have
text, author, source date and likes when supplied. Use source comment IDs when
present; otherwise stable local IDs scoped to that extraction, not invented
provider identities. Document page numbers never shift when pages fail.

Keep existing source.id/source.owner and captions on the exact video asset.
Add per-video metadata only where required; no fabricated channel IDs, times or
counts. Raw structured data is bounded, redacted debug data, not the only place
core fields live. Shared numeric/array/string bounds must be explicit and tested.

Assess widened enums, schemaVersion and older-client behavior with concrete
YouTube/LinkedIn payload examples. Prefer additive optional fields where sound;
if a version change is necessary, specify migration/negotiation before coding.

**Exit:** all audit fields map to a typed field, bounded debug field or an explicit
unavailable/unsupported reason; YouTube fixtures and compatibility examples pass.

### D — Implement provider extraction and independent partial results

**Files:** new packages/linkedin package, package configuration/lockfile,
provider parsers/network/tests. No runtime import from Save for Later.

Implement identify, extract, image, video, check and selected-asset audio against
the current adapter interface; coordinate narrow signature changes if necessary.
Identify rejects unsafe protocols/hosts/credentials/ports and known unsupported
object paths without fetching. Normalize tracking, meaningful parameters, locale
hosts, object identity and shortlinks without losing submitted URL provenance.
Validate canonical identity against the extracted object; do not silently accept
an unrelated first JSON-LD object or treat an authwall as a successful page.

Implement bounded page parsing, images/video/thumbnails, stats, comments and
linked pages, native document config and manifest enrichment. Preserve order,
page numbers, text versus media roles, source ownership and redacted provenance.
Deduplicate source comment representations. Treat absent public page text as
unavailable, not a successful empty transcript. Catch feature-level failures
without losing the post; terminal cancellation must not become partial success.

Use package-specific page/CDN validation and existing checked transport. Validate
all redirects, derived manifest/subtitle/media URLs and public destination IPs;
enforce streaming byte/time/hop/depth/page/count bounds and cancellation.
The old parser's buffered string-size check is insufficient for server bounds.

**Exit:** deterministic fixtures cover all source fields, URL families, login walls,
malformed content, oversized bodies, partial documents/comments and cancellation.
The adapter is registered only with functioning bounded extraction/acquisition;
never add placeholder enabled support.

### E — Integrate real media and shared speech

**Files:** provider acquisition plus minimal service/registry/transport changes.
ExtractionService keeps IDs, jobs, retention, concurrency, aggregate storage and
cleanup. Operations accept service extraction/asset IDs, never caller media URLs
or raw paths. Resolve by retained source identity; do not choose a sibling video
by its new filtered index. Document pages are individually downloadable images.

Use direct checked media where possible; guarded yt-dlp only when B proves its
feasibility and safe network route. Probe outputs, validate playable format,
respect portrait quality and never upscale. Expired sources may refresh within
a bounded same-object/same-asset retry; changed identity fails explicitly.

Source captions take precedence. Preserve language, provenance and real timing;
text-only captions remain text-only. Missing captions can use the existing shared
speech behavior already used for YouTube. Supply bounded selected-asset audio with probed
duration/audio presence; reuse FFprobe/FFmpeg, detection, speech provider, chunk
offsets, budgets and cleanup. No separate LinkedIn speech engine. Related media
never inherits root captions or starts root speech. No-audio, no-speech,
unavailable provider, failed captions and failed audio remain distinct.

Review exact relay/transport additions using current platform and delivery rules;
no reuse of YouTube network permissions or automatic capacity/budget increases.
Shared speech code exists, but protected live acceptance gates in the speech
contract must be satisfied for this revision. Local engine feasibility is not a
prerequisite when the accepted configured provider already supports the flow.

**Exit:** fixture and live proof for actual image/slide bytes, selected playable
video, audio ownership, source/speech exports, cancellation/expiry/cleanup and
resource limits. If live speech is blocked, record that gate; do not call it done.

### F — Complete HTTP, MCP and browser behavior

**Files:** service, http.ts, mcp.ts, App.tsx and owning UI components/styles/tests.
Both transports must use the same service and schemas. Keep extract_media,
extract_youtube compatibility, download/read/poll/cancel and transcription tools.
Extend get_extraction section selectors for comments/documents/relations as
needed; apply identical bounded pagination to HTTP and MCP. Document section
indexing, maximum limits, truncation, expiry and invalid-section errors. Return
bounded summaries rather than unbounded nested payloads in MCP extraction output;
provide retrieval sections for full content. Verify serialization does not silently
drop newly typed fields.

Update tool descriptions, capability/dependency reporting and setup docs. Explain
public access, sampled comments, automatic speech/upload behavior and expiring
links. MCP clients must retrieve actual returned files through protected routes;
server-local completion alone is insufficient.

Keep paste → inspect → copy/download. Replace YouTube-only source labels, empty
titles, JSON filenames and playback selection with platform-aware rendering.
Preserve the YouTube player for YouTube; use suitable acquired LinkedIn playback.
Add document page viewer/count/text/individual download, ordered image gallery,
comment sample with counts, per-video caption/speech/export and independent retry
states. All core data works without opening raw debug JSON. Maintain mobile and
desktop layouts, keyboard access and existing light/dark behavior.

**Exit:** browser, HTTP and actual target MCP client agree on content, counts,
asset selection, feature errors and transcript ownership. UI evidence covers
normal and partial/failure cases as well as phone/desktop views.

### G — Verify, review and hand over the same PR

Run npm run check and preserve existing YouTube/legacy MCP regressions. Record
exact revision and dirty status; separate deterministic fixtures, current provider
outcomes and unexecuted checks. Complete the audit's acceptance matrix and the
ledger below. No fixture-only feature may be advertised as live-verified.

Follow the delivery skill for the protected worktree preview required for product
review. Use the current on-request preview runbook; no legacy controller enrollment,
feedback daemon or automatic deployment polling. Start/refresh the preview when
requested, keep the same PR/worktree and privately deliver only through the exact
authorized destination. Verify serving and delivery separately. Never publish
capability-bearing preview links in a PR or log.

Provide 3–5 representative public sample links in the PR and the full tested
family matrix in a verification record. Include short review steps and expected
outcomes. Pick up feedback in the same PR, rerun appropriate checks and refresh
an active preview after changes. Merge only after explicit maintainer approval.
Release/rollback use the existing deployment process; this plan does not authorize
a production deployment or retirement of unrelated resources.

**Exit:** Ali can reproduce the supported experience; every required area has
implementation evidence and live proof or an explicitly accepted limit. Open
blockers remain visible. Deliver the verification record, scope/limit list,
maintainer decisions, preview evidence and rollback target.

## Required AI and cross-transport QA

Build a complete deduplicated link inventory from the source tool's LinkedIn
examples/tests/reports and the current project's samples, plus verified examples
for missing URL/content families. Record each URL's expected outcome before
running it. Run every collected public example through both HTTP and MCP. For
supported content, assert successful extraction and field/media correctness;
a generic error or metadata-only response cannot pass a full-extraction case.
Restricted/deleted/unsupported cases have explicit negative expectations.
Retain failed cases and reasons in the report; do not cherry-pick passing links.

Use the actual target AI/MCP client as well as protocol tests. Give it a link
and test these user instructions end to end:

- Get the complete available post text, author, dates and comments with coverage.
- Get the original available images or every carousel page in order; verify
  returned image bytes can be opened by the AI client, including one selected
  page requested as a reference for a new design.
- Get the selected video; fetch and play the saved file, not merely the thumbnail.
- Get its captions/transcript; verify ownership, source and valid export timing.
- Request only a chosen asset or section from an existing extraction; ensure the
  tool selects it without returning unrelated files or downloading every asset.

Document tool calls, polling and authenticated file retrieval needed by the AI.
Natural-language selection belongs to the consuming AI; server tools must expose
stable asset IDs, understandable sections and usable content. Repurposing or
image generation remains downstream, but delivering the reference image is part
of this integration's acceptance.

Compare HTTP and MCP normalized text, counts, page order, selected media,
transcript provenance and partial states, allowing generated IDs/timestamps to
differ. Test large/paginated results, expiry, retries, cancellation, unavailable
captions and comments, protected artifact access and error recovery. Preserve
YouTube video/Short/Community and legacy tool regressions. Fixture tests cover
rare and malformed cases; live runs establish current provider and client access.
Record implementation revision, date and exact client/environment for each run.

Ali receives a short pass/fail/blocker summary and representative instructions;
the exhaustive link-by-link matrix remains in the verification record. A required
feature failing live QA is a blocker unless Ali explicitly accepts that limit.

## Coverage and evidence ledger

Maintain a verification record linked from issue/PR. For each row of the audit's
field and acceptance matrices record these columns:

| Feature or URL family       | Source fixture and assertion                 | Browser result          | HTTP/MCP parity and retrieval  | Dated live sample and revision | Limits or blocker         | Status  |
| --------------------------- | -------------------------------------------- | ----------------------- | ------------------------------ | ------------------------------ | ------------------------- | ------- |
| Example: document page text | Correct page association, empty text warning | Correct page copy/state | Same pages and bounded section | Not yet run                    | Public text may be absent | Planned |

Use Planned, Implemented, Fixture verified, Live verified, Blocked or Accepted
limit. Preserve separate per-transport evidence; one status label cannot replace
missing proof. Every required audit field gets a row or a linked grouped assertion.
For absent live fields, record the feature's correct unavailable behavior and
fixture proof of parsing when present. A permanently absent acquisition path
still needs a maintainer scope decision before full completion is claimed.

## Failure and escalation rules

- Provider login/rate-limit/format changes: preserve safe partial content and
  classify the outcome; refresh fixtures with evidence, never broaden access silently.
- Shared-contract conflicts: coordinate the owning change and adapt to current
  main; do not copy a second schema or overwrite another platform's work.
- Required data absent: distinguish source absence from parser loss. Maintain
  typed fields and truthful states; ask for a product decision only when required
  capability cannot be delivered within accepted acquisition boundaries.
- Unexpected cost, credentials, major shared behavior change or scope reduction:
  present a concrete option, affected acceptance rows and trade-offs before proceeding.
- Check failure: fix regressions; record preexisting/environment failures exactly.
  Never replace full required checks with a smaller passing subset in the report.

## Agent kickoff text

> Implement LinkedIn issue #3 using plans/linkedin.md and the complete source
> inventory in docs/linkedin-integration-map.md. Follow the settled requirements
> and attention guide in plans/linkedin-decisions.md without asking Ali to
> reapprove routine engineering choices. Use an isolated worktree from current main,
> preserve others' work and the current YouTube/HTTP/MCP behavior. Deliver every
> required field and feature through the existing service and frontend, with
> typed comments/documents, real media retrieval and owned shared speech. Work
> through A–G, maintain the evidence ledger, report acquisition blockers without
> silently dropping scope, and keep revisions in the same PR. Follow the current
> delivery skill; no production deploy or merge without the required authorization.
