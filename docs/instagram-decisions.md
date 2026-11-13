# Instagram: confirmed scope

**Decisions settled.** Use the [new-worktree handoff](../plans/instagram-handoff.md) to start implementation. The agent follows the [execution plan](../plans/instagram.md) and [QA checklist](instagram-qa.md); the [source audit](instagram-integration-map.md) is reference material.

## Confirmed by the maintainer

| Topic                 | Decision                                                                                                                                                                               |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Comments/replies      | Do not collect them. No comments collector, paging, jobs or UI. Keep an exposed numeric comment count as ordinary metadata.                                                            |
| Blocked public access | Show a clear access error in the app, HTTP and MCP. No paid provider, login/cookies, authenticated scraping or bypass.                                                                 |
| Required extraction   | Public metadata/text, originals, ordered mixed carousels, selected videos and per-video source captions/backend speech, using the current YouTube-style service and delivery workflow. |

For “use this image as a template,” the AI retrieves the original image through MCP and passes it to its own image tool. Extraction provides the file; analysis/editing/generation stay in the consuming tool.

## What you review

- **PR and protected preview:** paste, inspect, copy/download and per-video transcripts.
- **Feature scorecard:** implemented behavior, partial coverage and remaining blockers.
- **QA results:** every known example, real HTTP/MCP client delivery, image/video bytes and YouTube regressions.
- **Clear failures:** blocked Instagram links show the agreed error; a title or returned URL alone is not proof of media extraction.

Posts/Reels/carousels are the full media target. Profiles expose public profile data; Story/highlight/live/audio/feed support is reported honestly. Recognizing a URL never guarantees access to private, deleted, expired or unexposed media.

No further access/comments decision is needed to start. The agent implements and tests, supplies review links and evidence, and waits for your approval before merge. These planning changes did not start a worker, implement Instagram or run live Instagram QA.
