# YouTube extraction package

Independent TypeScript extraction and acquisition. Public exports are in `src/index.ts`; HTTP, MCP, storage indexes and job state belong to the server. UUIDs are generated here for trusted extraction/assets and registered by the server.

## Provenance

Ported by reading the exact read-only Save for Later source at `~/dev/projects/save-for-later`: `mobile/lib/capture/youtube/index.mjs`, `mobile/lib/youtube.test.mjs`, `api/src/media/video-extractor.ts`, and `api/src/media/download.ts`. The public-page balanced JSON/encoded assignments, IOS/ANDROID InnerTube contexts, oEmbed fallback, Community attachment/carousel ordering, caption selection and description chapters follow that implementation. Persistence, sync and capture-pipeline imports were excluded. Tests adapt its representative metadata and Community cases with valid 11-character video identities. Caption XML parsing was replaced with validated XML parsing plus json3/srv3 handling; unsupported/empty responses fail explicitly.

## Network and acquisition bounds

Only supported credential-free HTTPS YouTube identities are accepted. Tracking is removed. Every fetch and redirect uses an explicit host allowlist, public DNS validation and a pinned lookup; responses have a 20-second deadline, four redirects and a byte limit. Image headers must match a supported decoded signature, and decoding has a 40-million-pixel cap. Debug data strips URLs, tokens and tracking, and is bounded to 256 KB. Community titles are derived; relative dates and rounded counts retain that uncertainty.

Video acquisition requires current `yt-dlp`, its matching bundled EJS solver, `ffmpeg` and `ffprobe` on PATH. The current Node process is explicitly selected as the JavaScript runtime; no remote code components, user configuration, plugins, cookies or arbitrary command flags are enabled. See the official [EJS setup guide](https://github.com/yt-dlp/yt-dlp/wiki/EJS). Acquisition uses fixed argument arrays without a shell and native HTTPS media only. Source resolution is selected before codec preference; H.264/AAC is preferred at an equal resolution, with other codecs converted locally to H.264/AAC MP4 when needed.

`quality` accepts `best` (default), `480p`, `720p` and `1080p`. Named limits refer to the shorter edge, matching yt-dlp's documented `res` sort: a portrait 720p source can be 720×1280. Smaller sources retain their actual dimensions and are never upscaled. Post-acquisition probing rejects a source above the requested cap rather than mislabelling yt-dlp's above-cap fallback. Conversion/remuxing uses only local-file protocols, a finite byte budget and the remaining cancellation/deadline signal; output duration is compared to source duration to reject truncated conversions. Real output dimensions/codecs are returned.

A loopback CONNECT proxy validates/pins each destination, including redirect destinations; it rejects plain HTTP and unexpected hosts. Encrypted incoming tunnel bytes are capped across the job (including metadata and TLS overhead), so a video near the byte limit can fail conservatively. TLS certificate verification stays enabled. Native HTTPS media acquisition prevents ffmpeg from opening network inputs. The process group is killed on cancellation or the five-minute deadline. A filesystem monitor additionally caps temporary outputs at twice the file budget during merging/conversion. The final regular MP4 file is probed, size-checked and moved to a UUID filename; temporary files are cleaned on success/failure/cancellation. No file is reported as downloaded before validation.

Caption XML/json3 entities are decoded with a bounded inert-character decoder, including double-escaped punctuation. Whitespace/control artifacts are normalized while non-ASCII speech remains intact. Overlapping rolling automatic-caption prefixes are deduplicated; the full transcript is always formed from the normalized timed segments.

## Verified regression, 2026-10-23

The installed yt-dlp 2026.03.17 reproduced HTTP 403 downloads for `9ltVH8RQYFk` and `bls8ZJ_INMQ`; Homebrew yt-dlp 2026.08.19 plus matching EJS and an explicit Node runtime restored both. Actual 480p runs produced H.264/AAC MP4 files for both URLs. After correcting portrait quality semantics, a separate 720p run for `9ltVH8RQYFk` produced a validated 720×1280 MP4 (67,769,424 bytes). Both actual caption tracks were available with no remaining HTML entity sequences after normalization. These checks establish those dated cases, not universal provider reliability. Best can require large downloads or expensive local conversion and remains subject to the same byte/time budget.

The proxy is network-policy enforcement for this trusted subprocess workflow, not an OS sandbox for a compromised binary. Public extraction/downloads can be blocked by YouTube; fixture tests do not establish live provider reliability. Live verification is recorded separately by the application coordinator.
