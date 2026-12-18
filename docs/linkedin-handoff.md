> Historical preview workflow: controller/enrollment/deployment instructions and results below are superseded by [on-request worktree previews](previews.md). Product scope and historical evidence are preserved; do not execute the retired operational instructions.

# LinkedIn integration on the server

Issue: https://github.com/alialfredji/media-extractor-tool/issues/3.
This is the next-platform handoff, not a claim that LinkedIn is implemented.

## Task to give Codex

> Implement issue #3 on the server. Read AGENTS.md and follow the repository skill
> `.agents/skills/media-extractor-review/SKILL.md`. First propose a bounded
> LinkedIn scope and test plan; wait for maintainer agreement before implementation.
> Preserve YouTube and other workers' changes. Deliver one PR with a protected,
> revision-matched preview, real public examples and short test steps. Own preview
> enrollment and verification. Keep revisions on the same PR and preview URL.
> Do not merge until the maintainer approves.

PR #13 and shared speech PR #16 are merged at main `188e563`. Start from current main and do not recreate their infrastructure. Issue #18 supplies the bounded selected-media/caption/proxy/budget integration; hosted speech and genuine feedback receipt remain live acceptance gates. The seven platform issues are unordered; metadata/parser work may proceed independently. On the server, create a development
worktree under the app's `workers/` directory; never edit the controller's detached
deployment snapshots. Use Node 24/26 and npm 11; inspect installed tool paths.

## Agree on the first slice

Use `docs/platform-roadmap.md` and inspect the historical source, then verify current
public provider behavior. A useful first slice is public post text, author/date,
images and video when actually exposed. Decide whether document carousels belong
in that first slice after a live feasibility check. Profiles/articles, full comment
collection, authenticated scraping and speech fallback are separate scope decisions.
Report unavailable data as unavailable; do not fill schema fields with invented data.

Implement `packages/linkedin/`, register the real adapter, adapt result rendering
and verify shared HTTP/MCP dispatch. Add reviewed LinkedIn/CDN permissions to the
trusted deployment relay **and** package-specific network validation. Do not enable
arbitrary domains. Configure preview metadata and a verified public image sample
using trusted `deploy/enroll.py`. Registration alone does not make LinkedIn work.

## What the maintainer receives

One PR containing the preview URL, deployed head SHA, expiry, 3–5 public sample
URLs that the agent actually tried, and this short test guide adapted to the scope:

1. **Text/image post:** paste, inspect author and text, copy text and download/open
   the actual image. Check missing fields are clear.
2. **Video post:** inspect, choose an available quality, download and play the saved
   file. Check portrait/landscape proportions; distinguish missing transcript from
   extraction failure.
3. **Document/carousel, if included:** inspect page order, download/open pages and
   compare count against the source. Clearly report truncation and missing pages.
4. **Restricted/deleted or unsupported link:** check the error is useful and retry
   works. A LinkedIn login wall must not appear as a successful empty extraction.
5. **YouTube regression:** try the PR's known video, Short and Community examples;
   confirm copying, captions and downloads still work.

Try the core flow on phone and desktop, including light/dark mode. The agent must
also prove HTTP/MCP parity, actual image bytes, playable video, cancellation/limits,
and URL/network rejection. Keep fixture evidence separate from dated live outcomes
on the server. Partial provider support must be visible feature by feature.

## Feedback

For the local server worker, comment on the PR:

```text
/extractor revise On the video sample, Download MP4 stays disabled after the first failure. Let me retry and preserve the extracted text.
```

Include the sample URL and displayed revision when useful. The worker revises the
same branch; after fresh checks the controller rebuilds the same URL and updates
the preview comment/notification. Refresh before retesting. A rebuild discards
temporary jobs/files. `/extractor revise` needs the activated Hermes bridge; native
`@codex` uses the separate OpenAI cloud integration and does not wake local Codex.
Until the bridge is verified, an agent must explicitly pick up the PR feedback.
