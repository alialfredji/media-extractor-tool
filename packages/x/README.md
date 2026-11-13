# X public integration (review draft)

`identifyXUrl` recognizes X/Twitter desktop/mobile and FxTwitter/FixupX aliases,
post suffix selections, profiles and t.co receipts. Unsupported pages, standalone
Articles and Spaces return explicit errors. IDs remain strings.

`extractX` enriches X syndication with public FxTwitter data. Set
`X_FXTWITTER_ENABLED=false` to prevent FxTwitter requests (profiles then have no
source). Sources, disagreements and independent failures are recorded. Provider
content is untrusted. No sessions, cookies or paid X API requests are used.

Photos use original bytes; MP4 variants retain provider asset and object identity.
Downloads select the requested shorter-edge cap and probe a contained local file.
One refresh reconciles both object and asset identity. No positional yt-dlp or
network-enabled FFmpeg fallback can substitute another video. The existing
bounded subprocess runner is reused; YouTube network permissions are not reused.
X checks FFmpeg/FFprobe rather than requiring yt-dlp. Shared speech keeps current
configuration, limits and root/related policies. Genuine exposed WebVTT tracks
are parsed per asset; missing captions do not become post text or synthetic cues.

Rich metadata, quote/article children, mixed media and section retrieval use the
existing contracts/service/HTTP/MCP/browser. Added fields are optional; the new
profile enum value is additive for clients consuming the current schema. Fixed
legacy clients must update before using X profiles. Source detail is redacted,
bounded and explicitly truncated. Articles expose full supplied block text or
label previews; external pages are references only.

Open acceptance gates: real reply bodies/pagination (public sources currently
provide counts only), actual target AI-client verification, and uncovered live
states. Fixture tests do not close those gates. See the dated QA record for
current provider failures and media proof. Do not treat this draft as completed
end-to-end acceptance.

Run `npx tsx scripts/x-live.ts` for the frozen HTTP/MCP corpus. It writes evidence
to `/tmp/x-live-evidence.json`, does not enable paid speech, and labels SDK proof
separately from target-client proof. `npm run check` runs deterministic checks.
