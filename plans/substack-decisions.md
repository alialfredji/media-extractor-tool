# Substack — where your attention is needed

Current implementation and acceptance evidence: [draft PR #33 QA](../docs/verification/substack/README.md). Public-domain verification was solved using public profile metadata. Live speech configuration, native target-client acceptance and listed live-coverage gaps remain open.

**The requirement is settled:** bring over all public extraction capabilities from Save for Later, add Media Extractor’s existing download/transcription workflow, and make it work through the website, HTTP and MCP. New shared features are allowed where needed.

Your main workflow: give an AI a Substack link and ask for text, comments, images, carousel images, video, podcast audio or transcripts. It must receive usable content and retrievable files. An extracted image can become a reference for your consuming AI to analyze or repurpose; generation stays in that AI tool.

## You only need to step in twice

| When                                     | What you decide                                                                                                                                                           |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A verified blocker changes scope or cost | Whether to add login access, a paid provider, a higher budget or accept a specific limitation. The agent must show the failing link, evidence and its recommended option. |
| The implementation passes QA             | Try a few instructions in your actual AI client and review the website preview. Approve the result only after seeing the short QA report and known limits.                |

**No decision is needed now to write schemas, introduce podcast audio support, add comments, or adapt the UI/MCP.** These are implementation work covered by your request.

## Trade-offs and recommended defaults

| Trade-off                              | Default for the agent                                                                                                                                              |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Public access versus full coverage     | Extract all available public content. Label paid/private/gated content. Escalate a required feature that cannot be delivered publicly; do not quietly remove it.   |
| Complete comments versus speed         | Fetch comments when requested, with pagination and visible coverage. Never claim a capped or hidden discussion is complete.                                        |
| Transcription versus cost              | Prefer source captions; otherwise use the existing configured backend speech provider and budget. Escalate only if required coverage exceeds them.                 |
| Convenient files versus storage        | Keep current expiring storage. Supply usable download/resource links with expiry. Durable storage is a separate decision only if your AI client workflow needs it. |
| Broad URL support versus bulk crawling | Recognize share links and custom domains safely. Profile/feed pages get a clear scope result; they do not trigger extraction of every post.                        |

## What you receive for review

- A short **passed / partial / blocked / untested** report for every collected example.
- Working instructions in your AI client, including retrieving an image as a usable reference and downloading playable video/audio.
- A website preview and clear known limits.
- Evidence that existing YouTube behavior still works.

The [agent plan](substack.md) and [QA checklist](substack-qa.md) carry the detail. The [source audit](../docs/substack-integration-map.md) is reference material; you do not need to read it for routine review.

Status: planning only. Live Substack support and end-to-end QA are not yet implemented.
