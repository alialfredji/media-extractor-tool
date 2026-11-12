# Issue #2 tester guide

## Setup

From a fresh checkout of `platform/tiktok`, run `npm ci` and `npm run check` with Node 26.12.1/npm 11 and FFmpeg/FFprobe installed. Check ownership of ports 4402, 5302 and 5202. Set `EXTRACTOR_PORT=4402`, `EXTRACTOR_DATA_DIR` to a new writable directory and `SPEECH_PROVIDER=disabled`, then run `npm run start -w @extractor/server`. The built app is at `http://127.0.0.1:4402`; browser fixture tests use 5202. Port 5302 is reserved for an optional separate UI runtime. This is local testing, not a protected preview.

## Manual actions

1. Paste `https://www.tiktok.com/@scout2015/video/6718335390845095173` and click **Extract**. Expect TikTok author, text, available counts, video and thumbnail. Open the thumbnail and expect JPEG bytes. Inspect `source.id` and caption state in Details. No comment bodies are claimed.
2. Click **Download thumbnail**. Wait for **Ready**, then click **Save thumbnail again** to save the JPEG file. Open it and verify it is the pictured cover. The first click prepares a job; it is not evidence that a browser file was saved.
3. Click **Play video**. Expect the TikTok player, never a YouTube iframe. Click **Download video**. The tested source currently returns a failed job with provider 403 and no artifact; record this as blocked live video acceptance, not a pass. Retry after a new extraction. A future successful download must pass FFprobe and full FFmpeg decode. TikTok offers source quality only and may deliver MP4, MOV or WebM.
4. Paste a verified public photo post, then a current `vm.tiktok.com` or `vt.tiktok.com` shortlink to it. Expect ordered originals with separately labeled thumbnails and matching source identities. **Live sample pending:** the tried photo did not expose post state; historical shortlinks redirected to the homepage.
5. Paste a verified subtitled video. Expect source timed cues and matching text/SRT/VTT. For a captionless video with explicitly configured shared speech, expect a job on the selected asset. **Live sample and backend proof pending.** Do not enable cloud speech merely for this test.
6. POST `/api/extractions` and GET `/api/assets/{thumbnailId}` on local HTTP. Connect an MCP client to this checkout's `/mcp`; call `extract_media` and `read_asset`. Expect the same platform/source identity and JPEG bytes. For a completed video download, take the URI returned by MCP `read_asset`, fetch that exact URI with the same authorized client, and compare its bytes with the selected downloaded asset. A local fixture proves this; actual public preview URI delivery remains for the parent to test.
7. Try `http://`, credentials, a lookalike host, path suffix, private/deleted post and changed post ID. Expect rejection or honest unavailable metadata. Cancel and retry media; expect no partial artifact. Identity and fixture cancellation are automated; private/deleted live cases remain unrun.
8. At 375px and 1440px, inspect light and dark modes. Expect TikTok source copy, no YouTube iframe and usable controls. Earlier screenshots are `.task-evidence/phone-light.png`, `phone-dark.png`, `desktop-light.png`, `desktop-dark.png` and belong to the pre-correction source. One resource 400 console entry occurred during negative testing.
9. On the protected preview after the parent publishes it, use an authorized MCP client to download a selected video, call `read_asset`, and fetch the returned HTTPS resource URI from outside localhost. Check exact bytes, then verify anonymous and invalid-grant requests fail. Record the public origin and status codes without recording the grant. This public-tunnel step is pending.

Report failures with input URL, local time, numbered action, expected and observed result, redacted console output and artifact MIME/magic or FFprobe result. Never include signed CDN query strings or credentials.

## Dated public attempts

On 2026-11-11/12, these actual requests were distinct from synthetic unit fixtures:

| URL                                                                   | Observed outcome                                                                                                                                                                                                                     |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `https://www.tiktok.com/@scout2015/video/6718335390845095173`         | Embedded state HTTP 200; bounded adapter returned metadata and a 53,728 byte JPEG thumbnail (540×960). Fresh video `playAddr`, `downloadAddr` and tested bitrate URL returned 403/HTML; one alternate TikTok page URL returned HTML. |
| `https://www.tiktok.com/@cookierun_dev/video/7039716639834656002`     | Embedded state HTTP 200 with matching ID; offered video source returned 403/HTML.                                                                                                                                                    |
| `https://www.tiktok.com/@leenabhushan/video/6748451240264420610`      | Page HTTP 200, embedded detail status 10204, no usable item.                                                                                                                                                                         |
| `https://www.tiktok.com/@patroxofficial/video/6742501081818877190`    | Embedded state HTTP 200 with matching ID; offered video source returned 403/HTML.                                                                                                                                                    |
| `https://www.tiktok.com/@qq.mm.pp/photo/7479037796326362385`          | Page HTTP 200 but no `webapp.video-detail` post state; photo bytes unproven.                                                                                                                                                         |
| `https://vm.tiktok.com/ZTR45GpSF/`, `https://vt.tiktok.com/ZSe4FqkKd` | Both historical shortlinks returned 302 to the TikTok homepage, without a post identity.                                                                                                                                             |

These outcomes are date-bound. No login, challenge solving, proxy rotation, cloud upload or private content access was used.
