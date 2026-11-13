# X integration where Ali needs to focus

**Your requirement is settled:** bring over everything Save for Later can extract, add the current YouTube-style copy/download/transcription workflow, and make it work through the website, HTTP and MCP. Add shared features where needed.

Your main use is AI: give it an X link and ask for text, images, carousel items, video, captions, transcripts or replies. It must receive readable data and usable files. For an image you want to reuse as a reference, the AI must be able to see the actual image. Analysis, redesign and repurposing then happen in your AI tool.

## Your attention is needed in two places

1. **A concrete blocker.** The agent shows what failed, what would fix it and its recommendation. You decide only if the fix needs login access, a new paid service, spending beyond current limits, a change to current behavior or reduced required coverage.
2. **The working result.** Try a few instructions in your usual AI client and review the website preview after the agent completes broader QA. Approve the result when the behavior and remaining limits are clear.

You do not need to choose schema names, code structure or test tools. The [agent plan](x.md) owns those decisions.

## The trade-offs that matter

| Concern                                | Default for the agent                                                                            | When it comes back to you                                                                |
| -------------------------------------- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Public access versus complete coverage | Reuse public sources, with clear source and failure states                                       | A required field needs login, payment or a coverage reduction                            |
| Comments                               | Build real reply-body acquisition and pagination; a reply count is insufficient                  | No usable reply source is proven, or it needs new access/cost                            |
| Transcripts                            | Prefer source captions; otherwise use existing configured speech and budgets, per video          | New provider, higher spending limits or a change to automatic cloud processing           |
| Image/video quality                    | Preserve originals and available variants; download the selected asset and report actual quality | Required media cannot be acquired within current limits                                  |
| Any X link                             | Recognize the link family and give an honest outcome                                             | You need full extraction of a family the source cannot handle, such as standalone Spaces |

Save for Later already handles posts, profiles, images/carousels, video/GIF variants, quotes, attached Articles, available statistics, polls, community notes and link cards. **Reply bodies and subtitle-track extraction are additional work.** Standalone Articles and Spaces were recognized by the old tool but not fully extracted.

These defaults preserve existing configuration and resource limits. They do not authorize new subscriptions, logged-in scraping or unlimited transcription.

## What you receive for review

- A working protected preview and the same PR for any revisions.
- A walkthrough in your actual AI/MCP client: get text, inspect an image, retrieve a video, get the correct transcript and page through replies.
- A short report: **what passed, what failed, what needs your decision**. Detailed evidence stays in the agent's QA record.

The agent tests every supplied and discovered X example, preserves failed examples, and checks YouTube regressions. A successful metadata response alone does not pass media, transcript or comments QA.

The [source audit](../docs/x-integration-map.md) is reference material; you do not need to read it to review the result. Implementation is available in [PR #35](https://github.com/alialfredji/media-extractor-tool/pull/35). The [updated review and QA record](../docs/verification/x-review-2026-11-13.md) separates completed checks from the remaining acceptance gaps. Public-only access is settled; no paid reply API or logged-in scraping is authorized.
