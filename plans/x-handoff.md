# X integration new worktree handoff

Paste this into the agent session in your new Media Extractor worktree:

```text
Implement the X/Twitter integration end to end. This is an implementation task,
not another planning pass. Follow the bootstrap and execution instructions in:
/Users/admin/dev/projects/media-extractor-tool/plans/x-handoff.md

Deliver a tested PR and a working protected preview for me to review. Start the
preview near handoff with a 24-hour lifetime. Continue through QA and delivery;
do not stop after scaffolding, metadata-only extraction or opening a PR.
Do not merge. Escalate only concrete access/cost/coverage blockers.
```

## Bootstrap for the implementing agent

1. Read repository AGENTS.md and CONTRIBUTING.md. Inspect the current worktree, branch, base and dirty state. Work from current accepted main in an isolated X branch/worktree; if the user already created the intended worktree, use it. Follow the Orca skill when managing an Orca worktree. Do not implement in the shared planning checkout or overwrite concurrent work.
2. The latest planning packet is currently local and uncommitted in **/Users/admin/dev/projects/media-extractor-tool**. A new worktree may contain an older plans/x.md and lack the other files. Compare and copy exactly these files into the corresponding paths in the implementation worktree, preserving any newer changes and reporting conflicts:
   - plans/x.md
   - plans/x-decisions.md
   - docs/x-integration-map.md
   - plans/x-handoff.md
3. Do not copy the whole dirty checkout, runtime files, secrets or other platforms' planning edits. If the source path is inaccessible, look for the packet in the repository before requesting it; do not substitute the older plan silently.
4. Read the imported packet. The execution plan owns the scope and QA gates; the decision guide owns escalation defaults; the audit is supporting evidence. Claim existing GitHub issue #5, record owner/base/scope and make its assigned plan consistent with this packet. Do not create a duplicate issue.

## Execute without another approval round

- Follow work packages A–G in [the agent plan](x.md). Implement source-field parity, required shared features, exact media acquisition, caption/shared speech, replies, HTTP/MCP and browser integration. Preserve existing YouTube behavior.
- Investigate reply-body acquisition early. A reply count or unavailable state is not completed comments support. Handle every URL family honestly; unsupported recognition is not full extraction.
- New shared features are authorized where needed. Coordinate contracts, registry, service, UI and lockfile changes; keep all source fields accounted for. Do not ask Ali to choose internal names or routine implementation details.
- Keep current providers, budgets, resource limits and public-only access defaults. Bring back a concrete recommendation only for new login/payment, increased spending, changes to current behavior or a required scope reduction. Continue independent work while such a decision is pending.
- Do not start paid speech without the existing configured authorization. Do not silently reduce coverage to meet a handoff time. If a required feature is blocked, deliver the useful reviewable slice and clearly mark the PR incomplete/draft and the gate open.

## QA before review

- Freeze the full link corpus from the plan and source examples, including all ten historical URLs and any later supplied links. Test every entry through actual HTTP and MCP, preserving failures and expected-negative cases.
- Prove actual image bytes, playable selected video, exact transcript ownership/exports and paginated reply bodies. Test browser flows and the actual target AI/MCP client; SDK fixtures alone do not establish client artifact access.
- Run npm run check, preserve YouTube regressions and collect UI visual evidence. Keep fixture, live-provider, browser and target-client results separate. Record pass/fail/blocked/unverified per link, feature and transport with revision and timestamp.
- An unavailable client or credential is a stated verification blocker, never a fabricated pass. Record what was tested and the exact remaining review action.

## Deliver a reviewable result

1. Commit only owned changes, push the branch and open one PR linked to issue #5. Keep the same PR/worktree through feedback. Link the QA record and include 3–5 sample links and concise manual review steps.
2. A protected worktree preview is explicitly requested by this handoff. Follow [the delivery skill](../.agents/skills/media-extractor-review/SKILL.md) and [preview runbook](../docs/previews.md). Near handoff run **npm run preview -- up --ttl 24h** from the implementation worktree; reuse a healthy preview and extend it when needed. Respect current capacity limits; never stop someone else's preview to free a slot.
3. Verify serving, anonymous denial, authenticated UI/API/MCP/artifact access and notification delivery independently. Use only the exact approved Hermes destination in the runbook, currently slack:C0CGY0A8DV3. Never publish protected grants in a PR or logs. Missing setup/capacity/delivery is a blocker to report, not permission to weaken protection.
4. Report the real expiry in Europe/Stockholm local time, PR, revision/dirty state, mode and known limits. A 24-hour TTL is a bounded lifetime, not a guarantee through host sleep/network loss. Refresh the same preview after requested revisions and rerun affected checks.
5. Give Ali a short handoff: **passed / failed / decision needed**, with the private preview delivered through the approved route, PR link, QA record and five prompts from the plan to try in the AI client. Distinguish reviewable partial work from completed acceptance.
6. Await maintainer review and merge approval. Do not merge, promote production, invent reviewer feedback or stop the review preview immediately after handing it over.

## What this handoff authorizes

When invoked in the new worktree, this authorizes implementation, necessary compatible shared-feature changes, tests, owned commits/push/PR, the requested protected preview and the runbook's approved review notification. It does not authorize a new subscription, login/session scraping, increased budget, reduced requirements or merging.

Preparing this file does not start an agent or schedule an end-of-day run. If implementation cannot finish by review time, the implementing agent must give an accurate partial-result handoff and continue as authorized, without representing outstanding QA or required features as complete.
