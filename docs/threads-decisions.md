# Threads what needs your attention

**You do not need to choose the architecture.** The implementation must preserve Save for Later's public Threads capabilities, add the current Media Extractor capabilities, and follow the existing YouTube workflow. Technical choices belong to the implementing agent.

## What you will get

Give an AI a Threads link and instructions. It can retrieve the available text, images, carousel items, video/audio, captions/transcripts and public conversation/context through MCP. The browser and HTTP API expose the same data and media capabilities.

Images must reach the AI as usable image bytes/resources, not just a caption or inaccessible URL. This lets your consuming AI inspect a design/template and help repurpose it. Repurposing stays in that AI; Media Extractor supplies the source material.

## Where your attention is needed

1. **Try the finished result:** does the AI receive the content and usable media you asked for, and does the browser feel as straightforward as YouTube?
2. **Review real gaps:** if public Threads access prevents a required capability, you receive the failing link, what still works, and a recommendation.
3. **Approve the finished change:** after QA evidence and a working review preview are ready.

Only a necessary new paid service, account/login access, material cost increase, or reduced feature scope needs an extra decision. Schema design and internal implementation are the agent's responsibility.

## QA the agent must deliver

- Test every Threads example link in Save for Later's link inventory, plus missing content/media types and URL variants. Keep a per-link result list.
- Verify browser, HTTP and MCP using the same sources. Exercise an actual AI/MCP client, not only mocked tool calls.
- Retrieve and inspect real image bytes, playable selected video/audio, full available text, comments and transcripts. Check carousel order and ownership.
- Test missing captions, partial comments, expired/private/deleted links, cancellation and independent failures. Recheck existing YouTube functionality.
- Report what passed, failed or could not be verified. Do not declare full parity while required functionality is missing.

**The unavoidable limit:** public extraction cannot guarantee private content or comments/transcripts that Threads does not expose. Any resulting gap must be visible.

[Detailed agent plan](../plans/threads.md) · [Source capability map](threads-integration-map.md)

Status: implemented in draft PR #30. See [current verification and remaining live acceptance gates](verification/threads-parity.md).
