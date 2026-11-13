# Platform integration contract

YouTube, Instagram, LinkedIn, Threads, Substack, public X posts/profiles and incomplete TikTok posts are enabled. X acceptance remains incomplete; see [the review record](verification/x-review-2026-11-13.md) for limits. Add further platforms one at a time. Each integration has an issue and its own branch/worktree and PR. Begin with the platform section of [platform-roadmap.md](platform-roadmap.md); the older source locations are research references, not runtime dependencies.

## Adapter boundary

Implement a package under `packages/<platform>/` and export a `PlatformAdapter` implementation (type in `apps/server/src/platforms.ts`). `identify` must reject unsupported hosts, credentials, protocols and object paths without fetching; return a canonical URL. `extract` returns the normalized `Extraction`; its platform must match the adapter ID. `image`, `video` and `check` own acquisition and dependency checks. The service routes later media operations using the stored platform, retains jobs and limits centrally, and exposes identical behavior to HTTP and MCP. No raw caller paths cross the API.

Register the completed adapter once in `platformAdapters`. Do not add placeholder enabled adapters. Provider-specific network rules belong in that package; never reuse YouTube host permissions for another platform. Dependencies may be shared only when the behavior and security rules really match.

Both `video` and optional `audio` receive the selected stored `asset` alongside the canonical post URL. The service replaces public asset IDs but retains provider identity in `asset.source.id`; `source.owner` is `root` or `related` (including quoted media). New multi-media adapters must set that ownership explicitly and validate/resolve the selected source identity rather than reuse a sibling or root URL. Legacy assets without `source` retain their original ID as root identity. Public operations still accept only service IDs, never acquisition URLs or paths.

Attach source captions to the exact video asset as optional `captions`, preserving language and real segment timing. These inputs are bounded to one million text characters and 20,000 segments. Multiple videos never share the extraction-level transcript implicitly; only a single root video retains the legacy fallback. Related captions stay with their asset and related media does not invoke root speech. The optional `audio` operation returns a bounded contained file, duration and probed audio presence. Keep acquisition in the platform package and speech in the shared backend; see [the speech contract](TRANSCRIPTION.md). Missing audio resolution is explicit and never falls back to another platform's host permissions. The Substack slice adds audio-only assets to the shared download and speech paths.

The current extraction shape carries YouTube-era fields (`channelId`, chapters, video relations and video/short/post kinds), and acquisition method signatures follow the first adapter. Nullable fields remain null when unavailable. Propose bounded shared changes when a platform needs audio, carousels, new object kinds or author identifiers. Do not invent values to satisfy the schema. Coordinate those changes before implementation; don't rewrite every adapter in parallel. Add platform-aware UI rendering instead of passing non-YouTube URLs to the YouTube player.

## Issue and PR acceptance

- Record owner, starting commit, owned files, supported URL/content types and explicit exclusions in the issue.
- Inspect available source code and provider behavior first; do not blindly copy the old application.
- Cover URL rejection, normalized metadata, missing captions, images/carousels, videos, inaccessible content, partial failures and cancellation where relevant.
- Prove HTTP/MCP parity, image bytes and actual playable downloads. Fixture checks and current public-provider outcomes must be reported separately.
- Run `npm run check` and preserve YouTube regression coverage after every integration.
- PR body: link the issue, explain the scope, and include 3–5 public sample URLs, manual steps, known feature limits and the preview URL. Follow the [PR writing guidance](review.md#pr-descriptions); omit hashes and routine test-run details.
- Record check results and the preview worktree HEAD, dirty status, mode and expiry in CI, deployment metadata, verification records or the handoff. Keep fixture and live-provider evidence separate.
- A PR without a working preview is not ready for product review. Follow the [repository delivery skill](../.agents/skills/media-extractor-review/SKILL.md): the agent owns requested startup, public verification and private delivery using [the preview command](previews.md). Dev previews are mutable worktrees; pushes, PR events and clones do not start them. Keep preview process, storage and ports isolated. Keep the same PR and preview for revisions, rerun checks, and wait for maintainer approval before merge.

Creating an issue does not start a worker or preview.
