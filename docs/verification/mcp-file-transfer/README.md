# MCP file transfer to AI sandboxes — 23 November 2026

## Problem

Editing a LinkedIn video in claude.ai failed at "get the .mp4": `read_asset`
returned video only as a signed URL on `extractor.alfredji.com`, and the claude.ai
code sandbox could not fetch it (its egress proxy answered 403). Images worked
because their pixels travel inside the tool result.

## What claude.ai does with tool-result bytes (measured)

A throwaway, authless MCP server (`blob_probe`, random bytes with reported SHA-256)
was connected to claude.ai as a temporary custom connector through a one-hour
tunnel, then removed. Results in one fresh chat:

| Embedded `resource` blob (`video/mp4`) | Result in claude.ai                                                               |
| -------------------------------------- | --------------------------------------------------------------------------------- |
| 0.5, 2, 8 and 11 MiB                   | Saved as `/tmp/claude-tool-results/<uuid>/mcp-<server>-blob-*.mp4`, SHA-256 equal |
| 13, 15, 17 and 20 MiB                  | "message from the server was too large or could not be parsed"; no file           |
| 400k-character text block              | Spilled to a `.txt` file (JSON array of the content blocks)                       |

Image content blocks land in the same folder (`read_asset` frames were found there
byte-identical). So the cap sits between 11 and 13 MiB; the defaults stay at
8 MiB for headroom (`EXTRACTOR_MCP_INLINE_BYTES`, `EXTRACTOR_MCP_CHUNK_BYTES`,
validated to at most 11 MiB).

Separately, `extractor.alfredji.com` and `imagegen.alfredji.com` were added to
claude.ai Settings → Capabilities → Allowed websites. With that, curl of the signed
link from the sandbox returned 200 and the exact 1,143,489 bytes. The inline path
does not depend on that setting; the link remains the fallback.

## Change

- `read_asset(mode: "download")` returns the original file as an embedded resource
  when it fits `inlineMaxBytes`, with `sha256`. Larger prepared files report
  `delivery: "chunks"` and `chunks.totalChunks`; preview mode is unchanged (no
  file bytes), so ordinary inspection stays small.
- New `read_asset_chunk(id, index)` returns ordered parts (default 8 MiB) as
  embedded files with per-part and whole-file SHA-256.
- Prepared videos report real `media.durationSeconds`, `width`, `height` and
  `hasAudio` from ffprobe. Example: LinkedIn declares 720x898, the prepared 720p
  rendition is 640x798; extract_media's description now says declared values may
  differ.
- Tool descriptions steer clients to `mode: "download"` instead of curl, recommend
  1080p/720p for edits, and say the 10-minute link must not go to schedulers.

## Evidence

- `npm run check` on the branch: typecheck, lint, format, 351 unit tests (39 files),
  Python suites, build, 43 browser tests and secret scan passed (exit 0).
- New tests: inline bytes equal to the file for video and original image, preview
  mode carries no file bytes, chunk ordering/offsets/hashes, out-of-range and
  unprepared chunk errors, environment validation, real-MP4 metadata.
- Live providers through a real MCP SDK client against the local server
  (`scripts/qa/verify-mcp-file-transfer.ts`):
  - [LinkedIn video, 720p](linkedin-720p.json): inline, 1,143,489 bytes,
    SHA-256 equal, 20.202 s, 640x798, audio.
  - [YouTube video, 480p](youtube-480p-chunks.json): 38,882,163 bytes in 5 chunks,
    every part hash and the joined hash equal.

## Limits

- claude.ai behaviour was measured on one account and date; it is not a documented
  contract. A connection-closed error on a large result means the cap moved: lower
  `EXTRACTOR_MCP_CHUNK_BYTES`.
- Upload back to a server and long-lived public links are provided by Codex
  Imagegen's `publish_media`, not by this server: the production OAuth gateway
  caps request bodies at 8 KiB and assets here are in-memory with a per-process
  link key, while Buffer keeps the source URL until it sends the post.
- Server-side editing (plan P2) and OCR are not implemented; the sandbox has
  ffmpeg once it holds the file.

## Production end-to-end in claude.ai — 23 November 2026

Deployed `e51d90f` to the server with `npm run deploy:mac13`. The deploy's own gates
passed: local health, web build, MCP initialize, unauthenticated denial and public
OAuth discovery. Then, after "Refresh tools list" on the connectors, each step ran
in a fresh claude.ai chat (desktop web, same account and connectors as mobile) with
no manual upload and no curl to alfredji.com:

| Goal                                                        | Result                                                                                                                                                                                                     |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lnkd.in/p/ejvFn7PD`: change "Marketing Team" to "Dev Team" | Claude used `read_asset(mode "download")`, edited with ffmpeg and returned `dev_team.mp4`: 20 s, 640x798, audio kept, "Dev Team:" in the caption's Poppins Bold. The caption box keeps its original width. |
| Same chat: Buffer for tomorrow 12:00 (saved as **draft**)   | Codex Imagegen `publish_media` upload, hash checked; Buffer draft asset is `imagegen.alfredji.com/p/…mp4`. Downloaded independently: 200, 640x798, 20.2 s, audio, frame shows "Dev Team:".                 |
| Video over 20 MB through chunks                             | YouTube `aqz-KE-bpKQ` 480p: 38,882,180 bytes in 5 parts, every part hash and the joined SHA-256 equal, no URL fetch.                                                                                       |
| Attached selfie → B&W with Codex                            | Sandbox uploaded the 316,213-byte attachment itself (`create_upload_link` + curl); no link shown; Codex used `refs: {up: 1}`; face kept.                                                                   |
| LinkedIn image post → Codex restyle                         | One `generate_image` call with the extracted asset (`refs: {mex: 1}`); text and line breaks preserved.                                                                                                     |
| Generated image to Buffer by URL                            | `publish_media(source="img_…")`, no re-upload; Buffer draft asset is the `/p/…png` link.                                                                                                                   |

Buffer test posts were saved as drafts only; nothing was scheduled or published.
Mobile was not driven directly; connectors, the sandbox and its allowlist are
account-level, so the same tools apply there.
