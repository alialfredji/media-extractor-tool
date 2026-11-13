# TikTok where Ali needs to focus

> Implementation decision, 13 November 2026: Ali explicitly instructed “skip comments for tiktok”. Comment bodies, replies and pagination are excluded from this integration. Provider-reported comment counts remain included. Codex CLI is the required real AI client. Original planning text below is retained as the baseline; this decision supersedes its comments acceptance requirements.

Ready to start? Use the [new-worktree launch prompt](tiktok-handoff.md).

**The scope is settled:** preserve Save for Later's extraction, add comments/replies, and provide the current YouTube-style workflow through the website, HTTP and MCP. The agent may extend shared features to achieve this.

## Your attention is needed in two places

1. **A real blocker.** If required content needs login, a paid service, extra budget or reduced coverage, the agent brings failed examples, tested alternatives and one recommendation. You decide that specific trade-off.
2. **The working result.** After the agent's QA, try the five AI instructions below and review the website preview. Approve or request changes.

**No decision is needed now.** Schema names, endpoints and implementation order belong to the agent. Required comments or carousel support cannot silently disappear from scope.

## Defaults and trade-offs

| Agent default                                | What it means for you                                                                           |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Public extraction first                      | TikTok restrictions can prevent access; profiles/pages need honest outcomes, not invented media |
| Captions first, existing backend speech next | Captionless video can take longer and use the current provider/budget; no increase by default   |
| Paginated comments/replies                   | Large threads need multiple requests; fetched coverage and limits stay visible                  |
| Actual image/video delivery to AI            | A thumbnail or inaccessible URL is insufficient; the AI client must support the delivered media |

Your consuming AI can analyze or repurpose a reference image. Generation, editing and OCR remain in that tool; Media Extractor supplies the correct image and source data.

## Five instructions to try in your AI client

1. “Extract this TikTok's caption, creator and statistics.”
2. “Get every carousel image in order. Open image 2 as a layout reference.”
3. “Download this video and give me a file I can open.”
4. “Get the spoken transcript, using captions first. Flag missing or incomplete text.”
5. “Show the provider-reported comment count only. Do not collect comments or replies.”

You receive **passed / failed / needs your decision**, a working preview and verified examples. Detailed evidence stays with the agent.

[Agent plan](tiktok.md) · [Full-link QA contract](../docs/tiktok-qa-plan.md) · [Source reference](../docs/tiktok-integration-map.md)

Status: planning only. TikTok is not enabled; no paid/login dependency, budget increase or reduced scope is selected.
