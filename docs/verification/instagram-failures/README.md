# Instagram Reel failures — 13 November 2026

Issue: [#41](https://github.com/alialfredji/media-extractor-tool/issues/41). Base: 5780274. Tested on the development Mac using this isolated worktree, Node 24.20.0, npm 12.0.2 (the installed version, rather than the workflow's npm 11). No production deployment or protected preview was created.

## Finding

The failed posts are anonymously accessible through Instagram's logged-out post query. Their empty public embeds do not establish that the posts are private, deleted or impossible to extract. The adapter previously stopped after the ordinary page and captioned embed.

| Reel                                                       | Ordinary page           | Captioned embed                | Patched source   | Author             |
| ---------------------------------------------------------- | ----------------------- | ------------------------------ | ---------------- | ------------------ |
| [DepcKnMpI7O](https://www.instagram.com/reel/DepcKnMpI7O/) | Generic Instagram shell | contextJSON null, no video URL | Logged-out query | sineadbovell       |
| [DerR94BBM4g](https://www.instagram.com/reel/DerR94BBM4g/) | Generic Instagram shell | contextJSON null, no video URL | Logged-out query | theianchristianson |
| [Dd6myu3O6WG](https://www.instagram.com/reel/Dd6myu3O6WG/) | Generic Instagram shell | Owned video data present       | Existing embed   | niksetting         |

All six page/embed requests returned HTTP 200. The failing embeds were about 182 KB each versus 244 KB for the working example. This is a difference in returned content, not an HTTP status failure. The URL identifier already removes the supplied tracking parameters.

## Independent comparisons

- Opened the first Reel in the Orca browser; Instagram initially showed its cookie consent screen. This alone provides no proof of media availability.
- Submitted both failed canonical links separately to [SnapInsta](https://snapinsta.to/en46) in the browser. Each returned a Download Video link. These links were observed, not downloaded or used by our adapter. This proves that its UI offered a result, not which internal technique SnapInsta uses.
- Ran installed yt-dlp 2026.10.26 with ignore-config, no plugins and skip-download against both failures. It resolved the correct IDs and authors; it warned that Instagram did not set a CSRF token. Duration was unavailable. No browser cookies or account credentials were supplied.
- Inspected [yt-dlp's Instagram extractor](https://github.com/yt-dlp/yt-dlp/blob/master/yt_dlp/extractor/instagram.py), which uses PolarisLoggedOutDesktopWWWPostRootContentQuery at /api/graphql. Independently POSTed that logged-out query for all three media IDs: all returned the correct root post and video renditions without credentials.
- [Upstream reports](https://github.com/yt-dlp/yt-dlp/issues/14241) show similar anonymous page/embed failures elsewhere. They do not show that everyone fails on these exact URLs; our current yt-dlp and SnapInsta results demonstrate otherwise.

## Change and boundaries

After page/embed extraction fails to produce a usable asset, request the logged-out query through the existing bounded transport. Convert the shortcode to its numeric media ID. Require matching root/ungated shortcodes and media IDs, then select only root media fields. The response also contains unrelated author timeline posts, which must never become this post's media or provider evidence.

Existing host/DNS/redirect, timeout, byte, cancellation, acquisition and storage checks remain in force. No cookies, paid downloader dependency, browser automation or unrestricted host access was added to the adapter. Successful embeds avoid the extra query. Profiles and share identities continue through their existing resolution path. This bounded fix validates the three single-video Reels; it does not establish new carousel coverage.

## Live tool evidence

Both HTTP POST /api/extractions and MCP extract_media returned the same object ID, author, caption and asset count for each sample. HTTP download jobs completed for all three. GET /api/assets/:id then returned actual MP4 bytes, independently probed with ffprobe. [Sanitized results](results.json) record sizes, hashes, codecs and durations; no signed CDN URLs or login material are retained.

| Reel        | Prepared dimensions | Duration  | Retrieved bytes | Streams     |
| ----------- | ------------------- | --------- | --------------- | ----------- |
| DepcKnMpI7O | 720 × 1280          | 72.867 s  | 24,712,487      | H.264 + AAC |
| DerR94BBM4g | 1276 × 718          | 148.214 s | 17,982,149      | H.264 + AAC |
| Dd6myu3O6WG | 960 × 720           | 91.959 s  | 17,186,959      | H.264 + AAC |

Decoded frames at 2 seconds: [first failure](DepcKnMpI7O.jpg), [second failure](DerR94BBM4g.jpg), [working control](Dd6myu3O6WG.jpg). These are real provider media, separate from fixture tests.

The local browser initially extracted the first failure correctly but a repeated download hit the existing storage reservation limit: the default 512 MiB download allowance reserves the full 2 GiB work budget, leaving insufficient headroom once earlier proof files are retained. No quota code changed. Browser evidence uses an isolated instance with maxDownloadBytes set to 128 MiB, preserving the 2 GiB total limit.

Browser playback was also observed in the actual tool after preparing the first failure: [playback screenshot](tool-playback.png) shows the native player at 20 seconds, its 720p prepared file and the correct author. The [second failure also plays in the tool](tool-playback-second.png). No UI code changed.

## Automated checks and review

Regression fixtures cover owned root selection, recommendation exclusion, caption script delimiters, gated/mismatched/unsafe responses, exact numeric request identity, successful-embed preservation and cancellation. These do not prove live provider reliability.

Run npm run check from the repository root. The full run covers TypeScript, lint, formatting, unit/integration tests, preview notification policy, egress policy, build, browser fixtures and secret scanning. Final run: exit 0 on 13 November 2026 at 22:49 CET. All 37 unit/integration files (325 tests), 43 browser tests, notification/egress checks, build and secret scan passed. The checked code is the patch committed with this record on base 5780274; documentation/evidence additions were subsequently formatted and link-checked. Initial test setup required npm ci because this new worktree had no dependencies. One newly added embed fixture initially contained an unescaped script delimiter; the fixture was corrected and the full check rerun successfully.

To reproduce manually, start an isolated local server with adequate storage headroom; paste each sample into the tool, inspect its author/caption, prepare an MP4 and play it. Repeat extraction through MCP extract_media and compare metadata. The second Reel exposes no written caption in this response, so none is invented. Speech was disabled in the local proof instance and is not an acceptance claim of this change.

## Limits

The query document ID and logged-out endpoint are undocumented provider internals and may change or be rate limited. This session proves success from this Mac at this time, not from every server IP. Private, deleted or gated responses remain unavailable. Production must be updated separately after maintainer approval; the connected production MCP failed for the first URL before this local fix.
