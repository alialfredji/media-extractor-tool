# Threads verification — 13 November 2026

Historical initial partial result. See the [Save for Later parity revision](threads-parity.md) for the current implementation and fresh comment/media proof.

**Reviewable partial; full acceptance remains open.** Continues issue #4 and draft PR #30. No merge.

## Source and decisions

Base: current main `3fbc331a8438a06718b2d913b82f37e1b10c6e58`, merged with existing Threads PR head `331de195e3f122f9c70222caf467b32f7d373832`. Imported only the three handoff planning documents. The newer plan supersedes the historical tracked plan; unrelated platform work, credentials and runtime files were not copied.

Threads schema version 2 extends the common extraction envelope with optional bounded conversation/context/profile fields. YouTube version 1 and legacy extract_youtube remain supported. Actual SDK output-schema validation passed. Handles no longer populate channelId. Nested media receive public IDs; conversation/quote references are remapped while source owner/post/order remain intact. Context never implies complete replies. No paid service or login enabled. MP4 audio uses the existing acquisition queue and root-speech budget. Related source captions remain readable; related generated speech remains unavailable.

Limits: 4 MiB primary HTML plus 1 MiB embed, aggregate 45-second extraction deadline, checked DNS/redirects, 35 JSON levels and 50,000 visited nodes, 50 conversation items, 50 media per post and 150 aggregate assets, 20,000 root text characters and 4,000 per context item. Evidence contains capture counters/flags rather than raw provider/auth/session data. Only the exposed rendition at Best is offered. Expired media fails rather than switching to a sibling.

## Fresh public-source evidence

[Per-link inventory](threads-live.json): all eight unique Threads URLs in Save for Later docs/links.md. Its test-threads-links.mjs reads that same document and adds no other links. Six returned metadata/embed extraction; two ended outside supported path grammar and were blocked. This is **not six full-feature passes**: current pages did not expose structured root/conversation JSON; fallback text may be shorter than complete post text.

[Public MCP/HTTP client results](threads-client-live.json): actual SDK connected through the protected public tunnel, discovered tools, extracted image/video sources and fetched emitted media URIs using Bearer auth. JPEG: 80,082 bytes, validated signature/MIME, 1214 × 246; inline MCP and HTTP SHA-256 matched. The current assistant visually inspected the returned image bytes. Selected video: 3,073,673 bytes, completed download job and full FFmpeg decode passed. Anonymous API and both artifact requests returned 401. HTTP/MCP stored extraction identity agreed. Legacy extract_youtube rejected Threads.

This proves SDK transport and current-assistant image inspection. A separately configured external AI client such as ChatGPT/Claude is **not verified**. Hosted generated speech remains unproven; no cloud upload was enabled.

## Browser and checks

Live protected browser: share URL → extraction card, real image, source link and explicit unavailable conversation. [Desktop light](threads/desktop-live.png), [390px dark](threads/mobile-live.png). Fragment exchange cleared the grant from the URL. Screenshots contain no grants. Browser fixtures separately cover native media, per-video speech controls and v2 partial context.

Full npm run check passed on 13 November: 151 tests in 21 files, 22 browser tests, 8 preview-notification Python checks, 4 egress Python checks, typecheck, lint, formatting, build and secret scan. Dedicated browser port: 59270. The final documentation-only update was format/secret checked separately. Earlier attempts found MIME acceptance and YouTube Community rendering regressions, both corrected. Interrupted browser attempts do not count as passing checks. The final run uses a dedicated port to avoid other platform worktrees. Native FFmpeg/ffprobe were installed outside the repository using platform installer packages; no project dependency was added for those tools.

## Protected preview

Mutable dev worktree preview, initially dirty at merge HEAD `a7c03f6cf2b3cb521a7aa4381af410f63d0bac2b`. Public readiness, anonymous denial and authenticated artifact delivery passed. Expiry: **14 November 2026 at 13:58 CET (Europe/Stockholm)**. Hermes receipt `1794574749.121849` confirms delivery to `slack:C0123456789`. The private grant is not stored here. Final refresh source/receipt is recorded in the handoff.

An initial reused notification configuration unexpectedly routed to the legacy DM. That preview was stopped and its grant revoked; a fresh current pinned-channel configuration replaced it. An intervening startup failed public verification and stopped before the successful instance. Delivery does not prove human access or acceptance.

## Open acceptance gates

- Two blocked inventory links: share/EsGSm5HIk and @audienceassetlab/post/DdFIUQ1Act4. Complete current mixed-carousel media proof remains open.
- Complete post text, populated public conversations, quote/repost media and profile follower/bio-link fields: fixture coverage, but current pages exposed only metadata/embed. Completeness remains open.
- Public audio-only sample, non-MP4 audio, timed/source captions, caption ownership across multiple live videos, topic/feed examples, expired/private/deleted outcomes and live provider cancellation remain unverified. URL variants and ownership/rejection are fixture tested.
- Generated hosted speech and a separately configured external AI/MCP client remain unverified. SDK transport and assistant image inspection do not close that external-client gate.
- No full parity claim. Keep PR draft and issue #4 open; further provider-capability work is required for acceptance.

## Review samples

1. https://www.threads.com/share/FHnK37wq5/ — post text plus one image; preview/download shows the handwritten quote.
2. https://www.threads.com/@jpbuilds.dev/post/DdDd_qmDChI — prepare selected video at Best; playable MP4, missing captions explicit.
3. https://www.threads.com/@jpbuilds.dev — profile metadata; no YouTube player or invented complete conversation.
