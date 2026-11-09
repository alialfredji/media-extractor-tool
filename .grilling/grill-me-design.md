# Grill-me skill design and project-local trial

Created: 2026-11-09
Updated: 2026-11-09
Status: Core behavior and persistence choices agreed; installed only in this project for evaluation. Broader adoption is undecided; real-session behavioral evaluation remains open.

## Current brief

The user wants a reusable, explicitly human-activated decision-support skill for any user and Agent Skills host. It should challenge the user's thinking, show credible alternatives and tradeoffs, help them decide, and establish enough shared understanding to pursue their intended outcome. It applies broadly across software, products, business, writing, and personal decisions. Cross-host enforcement depends on the host honoring invocation controls; it is not a universal filesystem restriction.

The skill acts as a direct advisor and asks multiple questions per round. It must not conclude prematurely when consequential clarification is still needed. Its outputs are a concise decision brief in chat and a living file in `.grilling/<topic>.md` containing the relevant context, decisions, reasoning, and unresolved questions.

Implementation:

- Skill: `.agents/skills/grill-me/SKILL.md`
- Host compatibility: `.agents/skills/grill-me/references/compatibility.md`
- Invocation metadata: `.agents/skills/grill-me/agents/openai.yaml`
- Human invocation: host-native command such as `/grill-me` or `$grill-me`.
- Implicit invocation controls: `disable-model-invocation: true`, `user-invocable: true`, and Codex's separate `policy.allow_implicit_invocation: false`.

This record lives at `.grilling/grill-me-design.md` in this project. Its subject is the reusable skill, not a Media Extractor product change. The user explicitly chose this project as the trial location. The global installation created earlier was removed when the skill was moved here.

## Context and source material

The user supplied these repositories and asked to compare their interview/grilling skills before creating their own:

- https://github.com/addyosmani/agent-skills
- https://github.com/mattpocock/skills

The assistant read the following sources during this conversation:

- [Addy's interview-me](https://github.com/addyosmani/agent-skills/blob/main/skills/interview-me/SKILL.md): sequential questions with a proposed interpretation, an intent summary, numerical confidence, and strict confirmation rules. Useful inspiration: establish the underlying desired outcome, constraints, success, and exclusions. The numerical confidence target and rigid confirmation rules were not adopted.
- [Matt's grilling](https://github.com/mattpocock/skills/blob/4ae2317ddb22b046e26455e4f9c9b3aaaf62212d/skills/productivity/grilling/SKILL.md): grouped rounds of questions whose prerequisites are settled, with recommendations. Useful inspiration: dependency-aware rounds and researching facts rather than asking the user to supply discoverable information. Exhaustive traversal of every branch was not adopted as the stopping rule.
- [Matt's grill-me documentation](https://github.com/mattpocock/skills/blob/4ae2317ddb22b046e26455e4f9c9b3aaaf62212d/docs/productivity/grill-me.md): warns about passive agreement and questions that require a prototype or evidence rather than more talking.
- [Matt's grilling documentation](https://github.com/mattpocock/skills/blob/4ae2317ddb22b046e26455e4f9c9b3aaaf62212d/docs/productivity/grilling.md): explains rounds and skill dependencies. The personal skill is self-contained rather than a wrapper requiring those skills.

These descriptions capture what was reviewed in this conversation; linked upstream main branches can change. No claim was made that conversational agreement validates an external factual assumption.

## Accepted decisions and reasoning

### Scope, advisory style, and output

The user explicitly selected broad applicability, a direct advisor, and a decision brief. The skill should adapt its questions to the subject without forcing technical planning onto every discussion.

The user accepted these recommended behaviors:

- Challenge the goal itself as well as the approach when there is a concrete reason. Respect an informed choice after explaining the tradeoff; reopen it when new evidence matters.
- Ask openly about motivations, priorities, and experiences to avoid steering their answers. Offer credible options and a reasoned recommendation for practical choices when there is enough basis.
- Accept explicit delegation such as "you decide" and explain the choice. Ask further when an unresolved preference or consequential tradeoff makes deciding on their behalf unreliable.

### Clarification depth

The user specifically raised concern about asking too few questions or drawing conclusions when more clarification is needed. This constraint specializes the original proposal to stop when enough is known for the next commitment.

- Usually ask 3–5 questions per round, as a reading-load guideline only.
- There is no fixed total question count or round limit.
- If a missing answer could materially change the direction, scope, recommendation, or next action, continue clarifying rather than silently assuming an answer.
- Check outcome, constraints, priorities, consequential choices, success, exclusions, and material uncertainties before concluding.
- When discussion cannot resolve uncertainty, make the evidence-gathering step explicit and keep the underlying decision open.
- If the user asks to wrap up early, provide a provisional brief with unresolved gaps and their consequences. Do not imply final agreement.

### Human activation only

The user explicitly rejected automatic activation. The skill runs only when a human invokes it or requests a grilling session, not merely because a task is ambiguous or another workflow suggests it. Add `disable-model-invocation: true` and `user-invocable: true` to the Markdown frontmatter for supporting clients, alongside Codex's existing explicit-only policy. Refer to the host compatibility reference for documented support, discovery paths, and limits. Incidental reading or maintenance of the skill does not activate it.

### General users and agents

The user clarified that the skill will be used by other people and agents, not only its original requester or Codex. Address "the user," use neutral pronouns, and avoid provider-specific tool requirements in the workflow. Keep host-specific settings separate from the shared workflow and document any client extensions. A provider-neutral workflow does not establish that every host enforces human-only invocation or shares a discovery path.

### Project-local trial before wider adoption

The user wants to test the skill in this project and evaluate whether it is useful before deciding whether to adapt it elsewhere. Keep the skill in `.agents/skills/grill-me/` here, with no global copy. Its broad decision-support capability remains intentional; installation scope is limited to this project. Broader rollout requires a later decision from the user.

### Persistent records

The user expects the relevant discussion context and decisions to survive beyond the chat. They explicitly selected:

- Always save records in a `.grilling` folder.
- Keep one living Markdown file per topic across sessions.
- Keep records updated throughout the session, including after answered rounds and at pause or completion.

They accepted selective but thorough preservation: enough context to understand and defend decisions, exact constraints and useful examples, without copying every exchange.

The record contains a current brief and supporting context, decision reasons and alternatives, evidence, open questions, next actions, and dated meaningful changes. Saving unresolved information does not make it agreed.

## Implementation defaults and edge cases

The following are assistant implementation choices supporting the accepted requirements; they were not separately selected by the user:

- Use an explicitly selected project/working folder as the root; otherwise use the active working directory. Show the resolved path and do not silently relocate records.
- Inspect existing topic records before creating one; clarify ambiguous matches and keep genuinely different topics separate.
- Checkpoint before presenting questions, preserving the unanswered round and partial answers, as well as after material responses or findings.
- On resume, read the record, retain settled context, and check material facts or priorities that may have changed.
- Preserve superseded decisions with their rationale while updating the current direction and reopening affected choices.
- Respect explicit off-record/no-write instructions and avoid saving credentials or unrelated sensitive details.
- Reconcile concurrent edits rather than overwriting other contributors' work from a stale copy.
- Verify writes; report unsaved checkpoints if persistence fails. Do not silently use another location.
- Do not promise background updates or recovery of messages not processed before an interruption.
- Saving the record does not authorize implementation, publishing, or other downstream actions.

## Change history

### 2026-11-09 — Initial implementation

Created a self-contained skill and explicit-only invocation metadata. The first version kept the decision brief in chat unless saving was requested. Its structure and metadata validation passed; no real-session behavioral evaluation was performed.

### 2026-11-09 — Persistent working record

Superseded the chat-only saving default after the user requested file persistence and selected `.grilling`, one file per topic, and continuous updates. Added checkpointing, resumption, status distinctions, changed-decision history, and save-failure handling. Created this record from the relevant existing conversation so the earlier alignment is preserved.

### 2026-11-09 — Project-local evaluation

Superseded the initial global installation. Moved both skill files from `~/.codex/skills/grill-me/` to this project's `.agents/skills/grill-me/`, verified their contents survived the move, and confirmed the old global folder was removed. Added an explicit project-local trial boundary and updated the current paths. Existing unrelated working-tree changes were preserved.

### 2026-11-09 — PR delivery requested

The user requested a dedicated branch, commit, push, and pull request. Delivery branch: `docs/grill-me-local-trial`, based on `origin/main`, prepared in the isolated worktree `../media-extractor-tool-grill-me`. Include only the skill instructions, explicit-only invocation metadata, and this design/evaluation record. Exclude the existing agent-guidance branch commits and unrelated planning-file changes. This authorizes publishing the PR, not merging or adopting the skill globally.

The initial delivery was committed and pushed as `76b35cc7d5a80af08a48988f54ec7043c40516ae`, then opened as [PR #15](https://github.com/alialfredji/media-extractor-tool/pull/15). Subsequent revisions remain on that branch and PR.

### 2026-11-09 — General users and cross-agent invocation controls

The user clarified that the reusable skill must address any user and work across agents. Replaced personal names and pronouns in the workflow and generalized this design record. Added the documented `disable-model-invocation: true` and `user-invocable: true` frontmatter fields, retained Codex's separate explicit-only policy, and distinguished maintaining the file from invoking a session.

Added a host compatibility reference with native discovery paths, official sources, runtime trial checks, and the limits of metadata-based hiding. The current Agent Skills client implementation guide recommends filtering opted-out skills from the model catalog, while the core format does not define universal enforcement. Claude Code, Cursor, VS Code Copilot, and Codex document their respective controls. Other clients remain unverified. Do not replace this distinction with a claim that all agents are unable to read the file.

The reference is the only additional skill resource needed for this revision. Added guidance for resuming a shared topic with a different user without treating an earlier contributor's preferences as the new user's priorities. Wider installation remains undecided.

## Validation

The persistence update passed the skill creator's `quick_validate.py` structural check. Read back the saved instructions and record, and inspected the YAML metadata: `allow_implicit_invocation` remains `false`, and the invocation prompt mentions maintaining `.grilling`. This verifies file structure and configuration; it does not establish end-to-end conversational or cross-session behavior.

After the project-local move, `quick_validate.py` passed at the new path. Verified the two original files were preserved during the move, then added the local-trial instruction. Confirmed explicit-only policy remains `false` and the original global folder is absent. Working-tree inspection still shows the pre-existing `PLAN.md`/`plans/PLAN.md` changes; those were not modified. Local skill discovery in a fresh session and behavioral usefulness remain untested.

Before PR delivery, `npm run check` passed in the isolated `docs/grill-me-local-trial` worktree using Node 24: typecheck, lint, formatting, 54 unit tests, production build, 15 browser tests, and secret scanning. The skill validator, explicit formatting checks for all three added files, all six external source links, and staged whitespace checks also passed. These automated checks do not evaluate the skill's conversational behavior or live extraction-provider reliability; neither was tested for this documentation-only change.

For the later cross-agent revision, the bundled strict `quick_validate.py` rejects `disable-model-invocation` and `user-invocable` as unexpected core keys. Those fields are retained because the host documentation defines them and the user explicitly requires invocation controls. Validated the unchanged core schema and body separately on a temporary copy excluding only those two documented extensions, and checked the complete file's boolean flags, the neutral workflow, relative compatibility reference, and Codex metadata directly. No global validator was changed, and this does not count as a full-file strict-validator pass or a runtime client test.

The cross-agent revision also passed `npm run check` with Node 24, including 54 unit tests, 15 browser tests, production build, and secret scanning. Cross-agent invocation enforcement remains documentation-grounded rather than runtime-tested; testing actual hosts and conversational usefulness remains part of the project-local trial.

## Open questions and next actions

- No unanswered preference blocks the project-local trial. Do not install or adapt the skill globally before the user decides it merits broader adoption.
- A real decision has not yet been supplied for an end-to-end trial. Use a future human-invoked session here and evaluate the criteria below.
- Skill metadata configuration is evidence of explicit-only setup, not an observed activation test in a fresh client session.

## Proposed trial evaluation

These are assistant-proposed checks supporting the user's request to evaluate usefulness, not a completed evaluation or a formal benchmark:

- Did the questions expose consequential gaps without asking for information already available?
- Did the skill clarify enough before concluding, keeping uncertain assumptions visible?
- Did its challenges, alternatives, and recommendations improve the user's decision while preserving their ownership?
- Was the benefit worth the attention and conversational overhead?
- Did `.grilling` capture the reasoning, exact constraints, open questions, and current direction accurately?
- Could a later session resume from that file without making the user repeat the context?

After a real trial, record specific examples of useful behavior and friction, revise narrowly, and let the user decide whether to keep it project-local, change it further, or adopt it more broadly.
