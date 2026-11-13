# Start Instagram integration in a new worktree

Paste the prompt below into the agent session in your new Media Extractor worktree. It authorizes implementation, checks, a draft/review PR and the protected preview; merge still requires maintainer approval. A reviewable result today is the target, not permission to skip checks or claim blocked work is complete.

## Copy-paste prompt

```text
Implement the Instagram integration end to end in this Media Extractor Tool worktree. Deliver a reviewable PR, protected preview and concise QA handoff today. Continue through implementation and verification; do not stop after another plan. Do not merge.

Bootstrap the instructions first:
- The latest planning documents may still be uncommitted in /Users/admin/dev/projects/media-extractor-tool. A new worktree will not automatically contain them.
- Read that checkout's plans/instagram-handoff.md. Copy only the following five planning files into this worktree if missing or older, checking for local edits before replacing anything:
  plans/instagram-handoff.md
  plans/instagram.md
  docs/instagram-decisions.md
  docs/instagram-qa.md
  docs/instagram-integration-map.md
- Preserve all unrelated files and other platform work. Include these planning changes in your Instagram branch. If this source path is unavailable, locate the repository's latest committed versions or report the missing handoff; do not implement an older comments/provider proposal.

Confirmed scope:
- No Instagram comment/reply collection. No comment paging/jobs/UI. An exposed numeric comment count may stay in metadata.
- Anonymous public Instagram only. If Instagram blocks access, return a clear safe access error in HTTP, MCP and the app. No paid providers, login/cookies, authenticated scraping or bypass. Do not reopen this decision.
- Preserve the old extractor's remaining public data: identity, caption/text, author/profile/counts, dates, ordered media, dimensions/alt text, links, public transcripts and sanitized bounded provider evidence.
- Deliver original images and playable selected videos, mixed carousels and per-video transcripts through the existing ExtractionService, download jobs and backend speech. Preserve YouTube and extract_youtube. AI clients must retrieve usable files, not only see URLs or server-only paths. Image repurposing belongs to the consuming AI tool.

Execute:
1. Read AGENTS.md, CONTRIBUTING.md, plans/instagram.md, docs/instagram-qa.md and the repository media-extractor-review skill. Read applicable nested instructions before editing code. Consult the source audit for details.
2. Reuse this isolated worktree; if the current checkout is not isolated, establish an isolated Instagram worktree using the applicable Orca workflow. Claim existing GitHub issue #1, record owner/current base/scope and synchronize the accepted plan without overwriting others' work. One platform PR. No additional workers are required.
3. Implement the plan, including necessary bounded shared contracts, Instagram package/network rules, selected-asset media/audio acquisition, HTTP/MCP integration and platform-aware frontend. Coordinate shared files and preserve other platform work.
4. Run the QA checklist: deterministic fixtures, all seven known live candidates and added positive cases, HTTP/MCP parity, actual image/video bytes, per-video speech, real MCP-client retrieval, browser visuals and YouTube regressions. Run npm run check. Keep fixture/live evidence separate. Record blocked inputs and prove their error path; use accessible examples to prove successful media extraction. Never relabel a provider failure as a positive pass.
5. Commit owned changes, push the Instagram branch and create/update its PR linked to issue #1. Include review steps, known limits, a short feature scorecard and linked verification evidence. Keep capability-bearing protected links out of the PR/logs.
6. Start and verify a protected preview from this exact worktree using docs/previews.md and the delivery skill. Request a 24-hour lifetime so it remains reviewable later today; use the supported --ttl option. Deliver the protected review link using the skill's configured approved destination. Verify serving and notification separately. Keep the same PR/worktree/preview for revisions. Do not claim hosting or notification success without evidence.
7. Finish with: PR link, privately delivered working preview and expiry, three things to try, check/live/client results and remaining blockers. If a dependency, preview slot, provider or MCP client is unavailable, complete independent work and name the precise unverified gate. Do not invent feedback or merge approval.

Use routine implementation judgment; do not pause to re-ask the settled access/comments questions. No broad new product features, provider spending or extra platform integrations are authorized. If today's work is incomplete, provide the working partial review surface where possible, exact remaining work and honest status rather than declaring completion.
```

## Expected review package

| Deliverable | Required result                                                                                      |
| ----------- | ---------------------------------------------------------------------------------------------------- |
| PR          | Instagram implementation and accepted plan; issue #1 linked; no merge                                |
| Preview     | Protected, verified, from the current worktree; expiry and delivery status known                     |
| QA          | Fixture/check results plus per-link HTTP/MCP outcomes, actual media/client proof and browser visuals |
| Review note | What works, three manual checks, expected errors and any unverified gate                             |

This file prepares the handoff. It does not start a worktree, worker, preview or scheduled delivery by itself.
