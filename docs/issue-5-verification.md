# Issue 5 verification — 2026-11-12

## Correction 1 scope and evidence

### Preview resource origin completion

The accepted local preview gateway rewrites backend Host and Origin to loopback. Before this completion, an authenticated SDK `read_asset` response therefore contained a loopback resource URI even though the gateway denied anonymous access. The controlled gateway red run is `.task-evidence/preview-origin-gateway-red.log`; it returned a loopback `projectedOrigin` and exited 1. The minimal runtime/HTTP change validates trusted `PREVIEW_PUBLIC_HOST` as a public DNS hostname, derives a separate HTTPS `resourceOrigin`, and uses `publicOrigin ?? resourceOrigin ?? requestOrigin(req)` only for MCP resource links. It leaves remote-container `publicOrigin` requirements, Host/Origin enforcement, and proxy trust unchanged.

`.task-evidence/preview-origin-gateway-green.log` records an actual SDK call through the accepted local gateway. The returned URI projected the configured HTTPS origin; fetching its path through the controlled gateway gave identical fixture MP4 bytes with the valid grant, while anonymous and wrong-grant fetches returned 401. `apps/server/src/runtime.test.ts` covers invalid startup hosts, direct-local and existing `publicOrigin` projection, and spoofed forwarded headers. These are fixture results; the parent must still verify a live protected public preview and remote URI over the actual tunnel. No credential or grant URL is in the logs.

The earlier results below describe the original uncommitted source. Correction 1 retains those logs separately and adds `.task-evidence/correction-1-*.log` plus `.task-evidence/correction-1-result.md`. The 215-file independent source manifest matched before correction. All corrected source remains uncommitted for parent review.

- The selected video now carries validated MP4 variants from extraction into later download and audio acquisition, preserving its identity if a later provider changes media IDs or order. A requested resolution fails if no known variant fits. The adapter test first failed on both behaviors, then passed. The custom-port finding was reassessed: `validateMedia` already rejects `url.port` in the reviewed snapshot; the new test confirms that the actual transport validator rejects `:8443` and host lookalikes.
- FFprobe now receives the bounded downloaded bytes through `pipe:0`, with the `mov` demuxer and `pipe` protocol allowlist, a 15-second deadline, bounded output and abort handling. A real 32×32 MP4 with AAC audio proves video and audio acquisition; a local-file HLS playlist labeled MP4 is rejected and leaves no artifact. This fixture does not prove every possible malicious MOV reference shape.
- The relay adds only the four reviewed X provider/media hosts. `deploy/test_egress.py` was red before the policy edit and green afterward, including exact hosts, lookalikes and mixed private DNS. The relay was not installed or restarted; deployed egress remains a separate gate.
- `extract_youtube` now checks YouTube URL identity before calling the generic service; `extract_media` still accepts X. An actual MCP client test was red before the guard and green afterward. The same test fetches the MCP-returned resource link and compares artifact bytes to HTTP.
- The browser fixture has two root videos and one related video. It verifies per-video retry/cancel routing and the related ownership guard, with desktop and 390px dark screenshots at `data/verification/x-multi-transcript-*.png` and zero console/page errors. These are fixture results, not a live multi-video provider sample.
- Embedded parent media, when supplied by FxTwitter, is retained under its own post ID. An ID-only parent receives an explicit warning that parent media was not fetched. The parent-media test was red before the fix and green afterward.

Current gates remain open for corrected-revision live provider samples, a public multi-video sample, protected/suspended examples, direct article-ID behavior, hosted speech, installed relay/network policy, and a revision-matched protected preview. `SPEECH_PROVIDER=disabled` was used throughout correction tests. The full corrected gate result is recorded in `.task-evidence/correction-1-result.md` after it completes.

Uncommitted `platform/x` worktree, base `e4374fdb9cf1f81bafe146ad4d924372fb895d7f`. The initial dependency installation lacked `.d.ts` files for the MCP SDK and Lucide. A clean `npm ci` with Node 26.12.1/npm 11.20.0 in this worktree restored them; `npm run typecheck` then passed. The initial failed gate output was overwritten during the final run, although its failure was reproduced and diagnosed; the retained `x-red.log` also records a missing installed module before reinstall.

## Fixture and local integration evidence

- Red-before-green records: `.task-evidence/x-remapped-red.log`, `x-quality-red.log`, `x-syndication-red.log`, `x-context-red.log`, `x-article-red.log`, `x-cover-red.log`, `x-invalid-quality-red.log`, `x-unavailable-red.log`.
- `npm test -- packages/x/src/x.test.ts`: 10 tests passed after fixes, including malformed quality and provider tombstones. `npm test -- packages/contracts/src/index.test.ts`: contract preservation passed. `npm test -- apps/server/src/x-integration.test.ts`: 2 tests passed, including actual HTTP and MCP fixture client with two root videos and a quoted video, distinct stored source IDs, remapped public IDs and retrieved bytes, plus fixed 404 error mapping.
- `npm run typecheck`, `npm run lint`, and `npm run build` passed after the clean install and UI changes. The earlier full gate passed before the Vite proxy change; log `.task-evidence/npm-check-pre-vite.log`. The final `python3 /Users/admin/.hermes/cache/scratch/platform-adapters/check_gate.py /Users/admin/dev/projects/media-extractor-platform-x 5205` exited 0: 123 unit tests across 15 files, 127 deployment tests, 20 browser tests, build, formatting, typecheck, lint, and secret scan. Full output: `.task-evidence/npm-check.log`; exit: `.task-evidence/npm-check-exit.txt`. The browser suite logged an expected proxy `ECONNREFUSED` while exercising a missing fixture backend and still passed.
- Real browser on ports 4405 and 5305: 390px/1440px, light/dark photo states; article, video, GIF-like and quote states; selected MP4 saved automatically. Screenshots are under `.task-evidence/screenshots/`. No horizontal overflow or page errors. One intermittent Vite 404 console entry occurred in the first photo context; a follow-up response trace did not reproduce it. Logs: `.task-evidence/browser-x-5305.log` and `browser-x-cases-5305.log`.

## Dated live provider and media evidence

- Public syndication returned metadata for NASA Hubble photo `836215311909150720`; actual JPEG was 40,358 bytes, signature `ffd8ffe0`, 960×672. Local HTTP and MCP retrieval returned equal bytes.
- NASA video `2110094874024219133`: selected 480p returned 477,004-byte 640×360 H.264 MP4. A second NASA video `2039908597748940872`: 1,746,261-byte 640×360 H.264 MP4. Both passed `ffprobe` and full FFmpeg decode. Local HTTP/MCP client completed jobs and retrieved service artifacts; see `.task-evidence/live-x-gif-quote.log` and `http-mcp-x.log`.
- GIF-like post `1762662551819522139`: `animated=true`, 518,197-byte 440×340 MP4 passed full decode. `audioX` returned `hasAudio=false` and removed its temporary file.
- Quote post `2041238563652604306`: related source `2041229205321511236`, 461,286-byte 666×360 MP4 passed full decode; fixture service test confirms related media gets `related_media` speech state.
- Article wrapper post `2012378465664745795`: public syndication article metadata plus bounded FxTwitter enrichment yielded title, article ID and 8,258 body characters. Direct article ID `2012310917812502528` returned 404 from FxTwitter status API and 404 HTML from syndication; only its wrapper status URL is supported.
- Unavailable `700002208306171904`: FxTwitter 404 tombstone. Protected and suspended examples were not located and remain unproven.

## Remaining gates

- No authenticated/private material or login bypass was attempted. Hosted speech entitlement and cloud upload were not tested; `SPEECH_PROVIDER=disabled`. Source captions are not claimed for X.
- A protected PR preview, independent parent browser QA, and delivery are later parent stages. This worker created no PR, preview, tunnel, commit or deployment.
