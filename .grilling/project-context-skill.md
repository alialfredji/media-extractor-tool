# Project context setup skill

Created: 2026-11-09
Updated: 2026-11-09
Status: Exploring; awaiting first clarification round. No skill design or implementation agreed yet.

## Current brief

Ali wants a reusable agent skill that helps any person, team, project, or organization establish useful context for AI agents. The intended workflow starts by inspecting an existing folder, asks adaptive clarification questions, continues until the consequential context is understood, plans the context files, and generates them. The scope explicitly extends beyond software; representative non-software uses and the practical meaning of success remain to be clarified.

Ali requested learning from Codex session `01a1c095-f47c-70b1-8af4-d050d048ffa7`, invoked `convos` and `grill-me`, and authorized an eventual skill deliverable. The immediate step is alignment through questions, followed by skill design and implementation within the resulting scope. Do not treat the source project's conventions as universal defaults or copy its private details into a portable skill.

This record is `/Users/alialfredji/dev/projects/media-extractor-tool/.grilling/project-context-skill.md`. It is a separate topic from `.grilling/grill-me-design.md`, which concerns the personal decision-support skill itself.

## Evidence and source coverage

Checked on 2026-11-09 using `convos show 01a1c095-f47c-70b1-8af4-d050d048ffa7 --format digest --transcript --max-chars 30000`, plus the JSON transcript to inspect recorded tool inputs. The initial default digest truncated long messages; the expanded digest was read before drawing conclusions. The JSON export contains 27 transcript entries, including recorded tool-call inputs. These exports support the sequence of actions and user decisions; reported tool outcomes below are attributed to the session rather than independently rerun.

The source session was titled “Identify project stack” and lasted approximately 38 minutes. It concerned this Media Extractor repository.

### Reconstructed process

1. Inspect manifests to establish the actual stack, then map directories, ownership, request flow, and build/run behavior. Code and commands supplied concrete evidence rather than relying on product plans.
2. Read existing root guidance, contribution instructions, design guidance, review and platform contracts, historical plans, environment/configuration files, package documentation, and current working-tree state. Identify scattered context, repetition, and missing guidance for particular areas.
3. Ask a first round of four questions about product purpose, agent failure modes, supported working environments, and task workflow. Ali described media extraction for external AI tools, consistent UI and maintainable integrations, local/mac13/cloud portability, and a quick-fix exception to branch/worktree overhead.
4. Ask a second round of three questions about extraction versus AI authoring, scope of incidental refactoring, and visible evidence for small UI changes. Ali selected extraction only, reporting autonomous changes/decisions and plan departures before shipping, and something visible for every UI change.
5. Explain the proposed documentation structure and implement a short root guide, focused nested guides, architecture and environment references, and aligned contribution/design/review/PR guidance. The source session moved from clarified answers directly into the announced file plan and writing; it did not have a separate formal plan-approval round.
6. Add nested guides for web, server, packages, and contracts where their responsibilities differ. Give contracts a narrower guide because changes affect every layer. Retain YouTube's existing detailed README rather than create duplicate instructions.
7. Check formatting, whitespace, relative links, and consistency across existing guidance. The session reported 46 links passing for the initial revision. No application code changed, and full application checks were not run.
8. After Ali asked to commit/push and then reduce tokens, preserve the baseline as `38c72ae` and perform a separate compression pass. Remove repeated rules and route reference reading by task. The session reported nine documents becoming 32% smaller by character count, with the root guide 25% smaller. This was a character-count proxy, not a verified token measurement. The shortened revision reported 43 links passing.
9. On explicit requests, commit/push the shortened revision as `bf2190f` and open PR #14: https://github.com/alialfredji/media-extractor-tool/pull/14 . Preserve the unrelated `PLAN.md` move and `.grilling/` content. The source session ended without merging; this is a historical observation, not a current PR-status check.

### Reusable lessons (assistant interpretation, not yet accepted skill requirements)

- Separate observed reality, user intent, future plans, and unresolved assumptions.
- Inspect before interviewing. Ask the user for goals, preferences, and judgments that the available materials cannot establish.
- Use adaptive rounds to clarify consequential ambiguity, such as whether media summarization belongs inside or outside an extraction product.
- Design a small entrypoint and task-relevant references; add nested instructions only when a meaningful boundary requires different guidance.
- Reconcile existing documents so multiple active sources do not contradict one another. Preserve existing work and useful documents.
- Optimize both document size and what an agent must load for a task. Preserve meaning and label size measurements honestly.
- Verify navigation, internal consistency, and observable usability. The source session did not demonstrate a fresh agent using the new guidance, so link checks alone cannot establish that agents thrive.
- Keep committing, publishing, and merging within the user's actual authorization; the source's publication sequence is not a universal workflow requirement.

## Accepted requirements and open interpretation

Explicitly requested by Ali:

- A reusable agent skill, informed by the complete process in the supplied conversation.
- Applicability to people, teams, projects, and organizations, beyond this particular repository.
- Folder investigation before clarification; continue clarifying until enough context is established, then plan and generate useful files.
- Ask the questions needed to understand the request and build alignment.

Assistant proposals, awaiting discussion:

- Define readiness as enough verified context for the intended work, with material unknowns resolved or made explicit, rather than promising all possible context.
- Preserve a portable core workflow and adapt artifacts to the actual project and agent environment instead of treating this repository's files as a universal template.

Unsettled: representative non-software cases, behavioral success criteria, initial setup versus repair and maintenance, supported agent ecosystems, generation/approval boundary, artifact selection, interviewing depth and persistence, validation approach, skill name/location/distribution, and whether any dependencies are justified. Do not assume this skill must invoke `grill-me` or `convos` in future environments.

## Current unanswered round

1. **Beyond software:** What is one concrete non-software folder or organization this should work for, and what work would an agent be doing there? This determines whether the general workflow genuinely fits the requested breadth.
2. **Success:** After the skill finishes, what should a fresh agent reliably do that it struggles to do today? Concrete behavior will determine what context and validation matter.
3. **Lifecycle:** Should the skill cover first-time setup, repair of existing guidance, ongoing maintenance, or a combination? This determines workflow modes and how to treat established documents.
4. **Portability:** Should the first version support a shared, tool-neutral context structure, tailored files for specific agent tools, or both? A portable core with optional tool-specific entrypoints is the current recommendation; tool support adds conventions to maintain. This determines artifact behavior and compatibility scope.
5. **Writing boundary:** Once enough context is established, should the agent show a proposed file plan and wait for agreement, or proceed to create a reviewable draft while surfacing consequential choices? This determines the interview-to-writing transition; it does not authorize publishing.

## Next actions

- Ali: answer the current round by number, freeform, or partially; uncertainty is acceptable.
- Assistant: update this record after material answers, ask follow-up rounds only for consequential gaps, then formulate the skill design and build the authorized deliverable once aligned. Do not conclude prematurely or generate a finished skill before its material requirements are understood.

## History

- 2026-11-09: Read the supplied skills, reconstructed the source conversation using expanded digest and JSON tool inputs, and established this separate living record before the first question round. Current repository changes (`PLAN.md` move, `.agents/`, and the existing `.grilling/` topic) were observed and preserved. No product code or existing guidance was changed.

- 2026-11-09 recovery: Ali deferred this reusable context-setup skill for a later session. Preserve the research and unanswered questions above; resume clarification before implementation. No implementation requested now.
