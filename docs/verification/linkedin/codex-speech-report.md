Verified through the actual `linkedin_qa` MCP tools:

- Extraction `089c51ae-498a-4b8a-9c75-2e24bd28fccd` links job `3fd5d102-e7b4-4951-b77c-5a848995e66e` to selected asset `eb6a00b3-fe82-4baa-80ab-d29c35bce7d4`.
- Job: **complete**, method **speech**, provider **Groq**, model `whisper-large-v3-turbo`; 2/2 chunks complete.
- Default JSON: **2,666 transcript characters**, **28 real timed segments**; first start **1.494 s**, last end **160.714 s**.
- Text: **2,666 characters**, matches JSON text; no timestamps.
- SRT: **3,609 characters**, **28 timestamped cues**.
- VTT: **3,617 characters**, **28 timestamped cues**, valid `WEBVTT` header.
- Both subtitle exports’ timestamps match all JSON segments, spanning **00:00:01.494–00:02:40.714**.
- Failures: **none reported**; all five reads succeeded.

This was a forced speech run on a source-captioned video (`captionState: available`), **not proof of automatic captionless transcription**.
