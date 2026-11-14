# MCP image and video delivery — 14 November 2026

Issue [#49](https://github.com/alialfredji/media-extractor-tool/issues/49).
Deployment-script PR [#48](https://github.com/alialfredji/media-extractor-tool/pull/48)
was merged first, then the development checkout was fast-forwarded to `main`
(`0f03ffe8038400e851219bc775f26e15f6e74038`). Existing planning edits there were
preserved. Implementation and verification use the isolated
`fix/mcp-media-delivery` worktree; no platform acquisition code changed.

## Change and scope

Previously, `read_asset` returned only a credential-protected URL for images
larger than 1 MiB and for prepared videos. AI clients could receive metadata
without pixels, and resource fetches could fail when the client did not forward
its MCP credentials.

Images now include actual inline pixels. Large/unsupported inline image formats
are converted to a bounded JPEG preview, with original/preview MIME and byte size
reported separately. Originals use a private per-asset signed URL, limited to
GET/HEAD and at most ten minutes. Normal API and asset routes retain their
authentication. Signed media can be fetched or embedded across client origins;
it cannot authorize another asset, extraction, settings or arbitrary URL.

Prepared videos return the full original plus sampled image frames at 10%, 50%
and 90% of duration. Missing/failed frame decoding produces an explicit warning
and retains the original link. Frames establish only sampled visual content;
captions/transcription remain the speech path. No extra cloud processing was
enabled for verification.

The shared service/MCP implementation covers YouTube, Threads, Instagram,
LinkedIn, X, TikTok and Substack. This changes delivery, not their existing public
acquisition coverage. No dependencies or UI product features were added.

## Automated evidence

Live-tested application implementation: `a424aee0ade5f169301f5e2fc83e237608df39f0`.
Edge routing and its test: `cfaf2853d35ec6ff0a7fb7dfbe9ceb711dffdadd`.
Final checked revision: `11b286f36a42f61ef7e0be7157d34c8a627a1f29`.
The application live runs occurred with these code changes uncommitted
on base `0f03ffe`; they were then committed unchanged as `a424aee`. The captured
pre-commit code fingerprint is in [Codex call evidence](codex-calls.json).
The subsequent public-edge-only revision makes Caddy preserve declaration order:
its origin rejection previously sorted behind the catch-all handler. That fix and
the final signed-media cross-origin exception passed the actual Caddy image test.
A final run under concurrent load exposed a too-short video-test polling window.
Revision `e37aaa8` changes only those tests to wait for the completed state before
reading the prepared media; the application behavior is unchanged. The final full
check ran against `11b286f`, which also preserves wildcard media CORS through
Origin-normalizing gateways. That header is required for browser clients to read
the signed media response and is tested through both real gateways.

Node 24.20.0 / npm 11.20.0. `npx --yes npm@11.20.0 run check` passed:

- TypeScript, ESLint and formatting.
- 348 tests in 39 files, including oversized image and real MP4/frame delivery
  for each of the seven adapters.
- Eight notification, five egress and five deployment Python tests.
- Production build, 43 browser tests and secret scanning.
- [Full check output](automated-checks.txt).

New negative cases cover signature/asset/mode tampering, extra parameters,
encoded paths, POST, absolute expiry, restart revocation and cross-origin normal
API rejection. Real preview and production gateways are tested against the
extractor: only valid signed media reads return bytes without another credential.
The gateway tests also cover preview expiry and cross-origin media reads.

`node scripts/qa/verify-media-edge.mjs` also passed seven cases using the actual
`caddy:2.10-alpine` image in an isolated temporary container, then removed it. The
edge uses a fixture gateway in this test; real signature validation is exercised
separately by the integration tests. This caught and corrected the Caddy ordering
problem. [Caddy edge evidence and image digest](caddy-edge.json).

## Current live provider evidence

The MCP SDK connected with a Bearer grant to a loopback test instance of the
modified server. Each returned media URL was then fetched with **no Authorization
header or cookie**. These are fresh public Threads results, separate from fixtures.
See [the sanitized byte/probe record](live-results.json).

| Public input                                                         | Actual media delivered                                               | Original sizes                             |
| -------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------ |
| [Single image](https://www.threads.com/share/FHnK37wq5/)             | One inline image                                                     | 80,082 bytes                               |
| [Mixed carousel](https://www.threads.com/@zuck/post/Ddt7cL5EfUG)     | Seven ordered images and two separate videos; three frames per video | Videos: 1,235,819 and 1,384,325 bytes      |
| [Video post](https://www.threads.com/@jpbuilds.dev/post/DdDd_qmDChI) | One full MP4 plus three inline frames                                | 3,073,673 bytes; 30.5 s; H.264, 1280 × 662 |

All eleven original-file GETs returned HTTP 200. All eleven range reads returned
HTTP 206 with the requested 32 bytes. All three full MP4s were decoded/probed with
FFprobe; native browser playback advanced on the separate video to 4.0 seconds,
`paused: false`, `readyState: 4`, 1280 × 662. The live images in these samples are
below 1 MiB; the oversized-image failure is reproduced and checked using actual
9.7 MB PNG fixture bytes for every adapter.

## Codex CLI evidence and screenshots

Codex CLI 0.167.2 independently connected to the same protected MCP test server,
extracted all three URLs, read the single image and first two carousel images,
prepared the separate video, and read its completed `fileAssetId`. It received
six image content blocks and described visible details, including video frames
at 3.05, 15.25 and 27.45 seconds. [Final CLI report](codex-report.md) and
[sanitized completed calls](codex-calls.json) contain the result.

The initial non-interactive invocation was blocked by Codex's MCP approval
configuration before any extraction. The successful invocation used an ephemeral
allowlist for only `extract_media`, `read_asset`, `download_asset` and
`get_download`, with `default_tools_approval_mode="approve"`, matching the user's
authorized test. Authentication came from an environment variable; no persistent
Codex settings were edited. See the [official MCP configuration reference](https://learn.chatgpt.com/docs/extend/mcp).

Screenshots render actual saved MCP pixels/video bytes and the CLI's final text
in a local evidence viewer. They are **not ChatGPT UI screenshots**:

- [Single image](threads-single.png)
- [Carousel](threads-carousel.png)
- [Video playback and sampled frames](threads-video.png)
- [Codex CLI report](codex-cli.png)

## Limits and rollout

This PR is not merged or deployed. Permanent ChatGPT/Claude connector calls and
the production domain have not been retested with this change. Only Threads was
freshly tested against a public provider; delivery for the other platforms has
fixture/integration coverage, including real decoded media. Public provider
availability and complete conversation capture are not guaranteed.

The change includes production/preview gateway routing and the public-edge Caddy
route. Rollout must update those reviewed installed files as well as the app;
the deployment script intentionally refuses gateway/config source drift. Signed
URLs are private capabilities: keep them out of public logs and PRs. They expire
and are revoked by server restart; existing extraction retention still applies.
No protected remote preview was requested or started for this transport fix.

To reproduce: connect an MCP client to the changed server; extract the public
inputs above; call `read_asset` for each image; for video call `download_asset`,
poll `get_download`, then `read_asset(fileAssetId)`. Expect image blocks, sampled
video frames and a working original-file URL. Fetch that URL without credentials;
then alter its mode/signature or wait for expiry and expect rejection. An unsigned
`/api/assets/…` request must remain denied on a protected deployment.

## Merge follow-up

The PR CI environment has FFmpeg but no yt-dlp. Its seven injected video
fixture adapters accidentally retained the real YouTube dependency checker,
causing fixture jobs to fail before FFmpeg ran. They now declare only their
fixture downloader dependency. This changes tests only; real production
dependency checks are preserved.
