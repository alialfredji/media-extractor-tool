# Instagram anonymous adapter

Recognizes public post, Reel, legacy tv, profile, account-prefixed, plural reels and bounded content-share paths. Stories, live, highlights, audio and feeds are unsupported. No cookies, credentials, paid providers, authentication or comment collection.

Fetches public page and captioned embed through the shared DNS-pinned bounded transport. Only Instagram page hosts and cdninstagram.com/fbcdn.net media subdomains are permitted, including redirects. FFmpeg and FFprobe receive local files only; they cannot fetch provider URLs. The remote CONNECT policy includes the same destinations.

Parses identity-matched JSON records and structured objects without evaluating scripts. Preserves caption/biography, author/counts, ordered source identities, dimensions/alt text and bounded sanitized provider evidence. Missing slides retain their original numbering and produce warnings. Signed acquisition URLs remain server-side in ExtractionService. Provider evidence is limited by depth, nodes, strings and bytes; cookies, credentials, tracking and comment trees are omitted.

Direct video bytes enter the common download jobs; output is probed H.264/AAC MP4 with a shorter-edge quality cap and no upscaling. Source plus output fit the shared workspace reservation. One bounded source refresh matches provider identity and position; no sibling substitution. Audio acquisition fetches and probes the selected source directly for existing backend speech, without re-encoding its video. Speech preparation decodes the audio locally; no-audio, duration, byte, cancellation and cleanup limits still apply. Source transcript text is attached only when contentUrl matches the video; ambiguous evidence never suppresses speech for siblings.

Limits: 100 content slides, 5 MiB pages, 20 MiB images, 512 MiB source/video maximum, 5-minute media deadline, 20-second requests, four redirects. Existing service queues, retention, cancellation and speech budgets apply. Missing original video URLs can use bounded yt-dlp metadata resolution through the existing guarded proxy with Instagram-only hosts and exact provider-ID selection. Public structured transcripts currently preserve text only; timed exports require real segments from backend speech.

See [verification](../../docs/verification/instagram.md). Fixtures do not prove live public media availability or downstream AI-editor retrieval.

If a public post/Reel page and embed omit usable media, the adapter tries Instagram’s bounded logged-out post query and checks root identity before selecting media. No account cookies are used. See the [three-Reel failure investigation and live evidence](../../docs/verification/instagram-failures/README.md).
