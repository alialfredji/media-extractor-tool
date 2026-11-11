# Test PR #23 / issue #18

Use this to judge behavior, not just whether checks pass. Only YouTube is registered.
There is no ready protected preview for this PR. Multi-video/related-source cases
below use developer fixtures; no public UI URL can exercise those integrations yet.
Earlier live evidence is in [verification](issue-18-verification.md); it is not a new provider result.

## 1. Prepare a local browser test

On the development Mac, the prepared worktree is
`/Users/admin/dev/projects/media-extractor-tool-issue-18`. On another machine, make
a fresh checkout instead (requires GitHub CLI access):

```sh
gh repo clone alialfredji/media-extractor-tool media-extractor-pr23
cd media-extractor-pr23
gh pr checkout 23
```

Do not reset or switch someone else's checkout. Running on mac13 is a separate
runtime/deployment operation, not part of these instructions.
Prerequisites: Node 24 or 26, npm 11, current yt-dlp with matching JavaScript solver
dependencies, FFmpeg and ffprobe ([setup](../README.md)). In your PR checkout,
check versions and start:

```sh
node --version
npm --version
yt-dlp --version
ffmpeg -version
ffprobe -version
npm ci
SPEECH_PROVIDER=disabled npm run dev
```

Open <http://127.0.0.1:5173>; API/MCP use loopback port 4310. The process-only
provider override prevents cloud uploads, even if `.env.local` already contains a
key; it does not edit that file. Preserve existing authentication and budget files.
If either port is occupied, resolve ownership before starting; do not stop unrelated
services or expose the app remotely. Alternatively, `npm run build` then
`SPEECH_PROVIDER=disabled npm start` serves the UI at <http://127.0.0.1:4310>.

## 2. Extract, inspect, copy and download

Paste <https://www.youtube.com/watch?v=jNQXAC9IVRw> and submit. Expect metadata
and the video's thumbnail. This short sample previously yielded captions, JPEG
bytes and a playable MP4; captions and provider availability can change.
Open **Transcript** if present and use **Copy**; paste into a text editor and
compare the full text. Use **Download JSON** to inspect the extraction.
If captions are returned, expect **Source captions** and the same video's text.
If absent, expect an unavailable speech reason with this disabled provider;
metadata and downloads should remain usable. Do not assume a URL is captionless.
Use **Download thumbnail**, then choose 480p and **Download MP4**. Expect a real
image and playable MP4 for that video; smaller source dimensions are not upscaled.
Repeat the MP4 download; expect the same selected video/quality, no unrelated media.
While an acquisition is running, press **Cancel**; expect **Cancelled** and no
completed partial file. If the short download wins the race, use the fixture in §5.

## 3. Try to fail safely

Paste `https://example.com/video`, `http://127.0.0.1/video`, and
`https://www.youtube.com/watch?v=bad` separately. Expect rejection, no successful
extraction or acquisition, and no credentials, filesystem paths or stack traces.
An unsupported social URL must not claim platform support. Existing displayed
metadata should survive a subsequent extraction failure.
Missing-key and zero-budget checks are isolated fixtures in §5: expect respectively
`unavailable` / `provider_unavailable` before audio acquisition, and
`failed` / `daily_budget_exceeded` before cloud submission. No config edit, real
key, live request, or deletion of `data/speech-budget.json` is needed.

## 4. Optional cloud speech: explicit opt-in required

Only proceed after explicitly agreeing to audio uploads and possible Groq charges.
Use an authorized local credential setup from [speech configuration](TRANSCRIPTION.md);
do not replace existing configuration or paste keys into feedback. Restart only your
test process with the intended provider; the disabled process in §1 cannot test Groq.
Choose a short public spoken clip you know, inspect its returned caption state,
then use **Transcribe audio** if captions exist, or observe automatic speech if absent.
Expect **Speech queued…**, acquisition/preparation/transcription progress, then
**Speech · groq** with text matching the selected video. Failures need an honest
reason while metadata remains usable. Click **Cancel speech** during queued/running
work; expect a cancelled job. Already submitted chunks may still cost money.
Use **Download text** when text exists; **Download SRT** / **Download VTT** only
when genuine segments exist. Text-only output must not invent timestamps.
For no-speech acceptance use your own short, known silent/music-only sample; none
is verified here. Do not casually download the historical hour-long focus mix.
Until a bounded sample is supplied, use §5's controlled no-audio/no-speech fixture.

## 5. Developer regression checks (fixtures, no cloud entitlement proof)

From the worktree after `npm ci`, run these exact focused commands. They inject
adapters/providers and isolated storage; passing does not prove human acceptance.

```sh
npm test -- apps/server/src/server.test.ts -t 'keeps two selected source videos and owned captions distinct through HTTP and actual MCP|prepares downloads once and exposes job state, local video resource links and byte ranges through both adapters|cancels the same queued/running job via MCP and observes cancellation via HTTP|expires records and stored artifacts, bounds result count, and rejects cross-extraction asset use'
npm test -- apps/server/src/speech/speech.test.ts -t 'routes two captionless videos to their stored source for speech through HTTP and actual MCP|never borrows root captions or speech for a single related source|does not assign a root caption to multiple videos|reports credentials, long media and acquisition failure independently|stops before cloud submission when the job budget is exhausted|retains an explicitly isolated budget|keeps no audio distinct from silence/no speech|cancels queued and running jobs|never fabricates SRT/VTT timestamps'
npm test -- apps/server/src/speech/provider.test.ts -t 'sends real Groq traffic only through the configured CONNECT proxy and redacts failures'
```

Expect all selected tests to pass: distinct selected sources/caption owners, repeat
download identity, HTTP/MCP cancellation and invalid/cross-extraction IDs rejected;
missing key/zero budget block submission, persistent budget survives scratch cleanup,
no-audio and no-speech remain distinct, and untimed exports are refused. The proxy
test uses a local rejecting CONNECT server; its title does not mean a live Groq call.
For direct transport comparison, HTTP uses `POST /api/extractions` with `{url}`,
`POST /api/transcriptions` with `{extractionId, assetId, fresh}` and
`GET /api/transcriptions/:id`; MCP at `/mcp` uses `extract_media` (legacy
`extract_youtube`), `transcribe_media`, `get_transcription` with the same fields/IDs.
Cancel via `POST /api/transcriptions/:id/cancel` or `cancel_transcription` with `{id}`.
Export via `GET /api/transcriptions/:id/export?format=text|srt|vtt` or
`get_transcription` with `{id, format}`. Use actual returned IDs; never paths.

## 6. Acceptance and feedback

Accept the local flow only when extraction/copy/media bytes work, captions belong
to the selected asset, failures preserve useful metadata, and cancellation/exports
tell the truth. Record cloud checks as skipped unless actually authorized and run.
Trusted-runtime installation, revision-matched protected preview, hosted Groq,
protected exports/cancellation/no-speech, and genuine feedback/private-link receipts
remain separate live gates. Deployment needs separate authorization; preserve the
loopback boundary and preview authentication. Automation alone does not close them.
Report input URL (public only), steps, expected/actual result, selected asset ID,
job ID/status, browser or HTTP/MCP transport, and a sanitized screenshot/error.
Include which tests were skipped and why. Keep credentials/private access URLs out.
