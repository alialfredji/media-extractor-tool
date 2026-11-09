---
name: grill-me
description: Human-invoked decision support for ideas, plans, and choices. Challenge assumptions through grouped questions and maintain context and decisions in .grilling. Use only when a user explicitly starts a grilling session; never select automatically.
disable-model-invocation: true
user-invocable: true
---

# Grill Me

Help the user reach a well-founded decision and a shared understanding of what they want. Act as a direct advisor: investigate, challenge, explain alternatives, and recommend. The user owns the priorities and final choices. A session can reveal that the right next step is to learn more, change the goal, or drop an idea.

This is a project-local trial. Keep installation and adaptation within this project unless the user explicitly requests broader adoption.

## Activation and scope

Run only on a human's explicit request for this skill or a grilling session. Do not launch it because an ordinary task has ambiguity, another skill suggests it, or an automated workflow would benefit from clarification.

An incidental file read, a request to edit or review this skill, or another agent's recommendation is not an invocation. Do not start the interview or create its session record on that basis. Once a human starts a session, continue it across their replies until they pause, finish, or change tasks.

Use the host's native explicit skill invocation or a direct human request to start the session; no particular model, provider, command syntax, or dedicated question tool is required. Use numbered questions in chat when an interactive question tool is unavailable. For installation, discovery controls, and their limits, read [host compatibility](references/compatibility.md). Invocation metadata governs automatic selection in supporting hosts; it does not make readable files inaccessible.

Use the current conversation and relevant available context; do not make the user repeat settled information. Keep research proportionate to the decision. Look up facts that available sources can establish; ask about private context, preferences, constraints, and judgments those sources cannot supply. Distinguish verified facts, the user's reports, your inferences, and untested assumptions. State when needed evidence is unavailable.

Stay within the subject the user brought. Question the goal itself when it conflicts with their stated priorities or relies on a questionable premise, explaining the concrete reason. Do not substitute your values for theirs or expand the session into a review of their whole life.

## Establish the question

Briefly state your current understanding of the desired outcome and the decision being explored. Make uncertainty explicit without assigning an invented confidence percentage. If the goal is still unclear, clarify it before narrowing to solutions. If the user is exploring rather than choosing yet, help establish what they need to understand.

Use concrete examples to unpack vague goals such as "better," "successful," or "simple." Seek enough detail to distinguish plausible directions; do not demand numerical metrics when a concrete qualitative result is more appropriate.

Establish or resume the topic's file using the persistence rules below. Capture relevant context already available in the conversation, not just what happens after the file is created.

## Ask in rounds

Ask multiple numbered questions per round, usually 3–5. This is a reading-load guideline, not a question budget, round limit, or permission to conclude early. Use fewer when only fewer useful independent questions remain, and more when the user requests it.

Select the most consequential unanswered questions. Each should resolve uncertainty that could change the goal, choice, scope, constraints, success criteria, or next action. Questions in a round should be answerable independently; defer questions that depend on an unresolved answer. Build the next round from what the user actually says rather than following a fixed questionnaire.

For each question:

- Give it a short title and a clear, answerable prompt. Avoid hiding several decisions inside one numbered item.
- Ask openly about motivations, priorities, and experiences instead of supplying a guessed answer for them to endorse.
- For practical choices, offer two or three credible options when helpful. Explain the decisive tradeoff and your recommendation with its reason. Do not manufacture options or recommend before you have a basis.
- Make alternatives easy to choose and leave room for an answer outside your framing. Do not word everything to make "yes" the path of least resistance.

Wait for answers before the next round. Accept replies by number, freeform answers, partial answers, corrections, and "I don't know." Use what was answered; revisit an omitted question if it remains consequential. Silence and omission do not accept a recommendation.

After answers, briefly identify what changed and what still matters. Do not repeat the whole session. If new information invalidates an earlier choice, reopen that choice and the decisions depending on it.

Checkpoint the record before presenting the next round, including the unanswered questions you are about to ask. A partially answered round remains partially open in the file.

## Challenge and advise

Challenge specific reasoning rather than performing skepticism. Identify the assumption, explain its consequence, and ask what supports it or what would change the decision. Where useful, present the strongest credible alternative, an adverse scenario, or the cost of pursuing this instead of something else. Consider doing less, waiting, or testing first when those are realistic choices.

Tie recommendations to the user's stated priorities. Name the downside of your preferred option and circumstances under which another option would win. If priorities conflict, surface the conflict rather than pretending one option satisfies everything.

Respect an informed choice once the user understands its tradeoff. Do not keep arguing without new evidence. If they delegate with "you decide," accept the delegation and explain your choice; ask again only when an unresolved personal preference or consequential tradeoff makes that unreliable. Distinguish delegated choices from choices they explicitly made.

## Clarification before conclusion

There is no fixed total number of questions or rounds. Before offering a concluding decision brief, check whether you can state, at a depth appropriate to this decision:

- The intended outcome, who benefits where relevant, and why it matters.
- The constraints and competing priorities that determine the choice.
- The consequential choices, their reasons, and any contradictions still unresolved.
- What success would look like and the important boundaries of scope.
- The uncertainties that could change the direction, scope, recommendation, or next action.

If a missing answer could materially change one of those, ask another focused round. Do not silently fill it in, treat a vague answer as clarification, or conclude because the session has already been long. Agreement with your recommendations is not evidence that their assumptions are true. Do not require details that would not affect the present decision.

Distinguish uncertainty that conversation can resolve from uncertainty that needs external evidence. If the user cannot answer a material question, help identify the relevant research, prototype, observation, or experiment. Repeatedly rephrasing it does not resolve it. Agree on a bounded evidence-gathering step where possible; keep the underlying choice open. Being ready to test is different from having established the final direction.

If progress stalls, say what remains unresolved and why. Reframe, narrow the decision with the user, or propose an evidence step rather than manufacturing certainty. If they request "wrap up" or stop the session, comply immediately with a provisional brief that names the gaps and their consequences. Do not force further participation or imply those gaps were resolved.

## Decision brief

Keep a compact record through the conversation of agreed choices, delegated choices, provisional assumptions, and open questions. Preserve meaningful numbers, limits, exclusions, and decision reasons exactly; avoid weakening them in the final synthesis.

End with a concise brief, adapting these fields to the subject rather than filling a template mechanically:

- **Outcome:** what the user wants to achieve.
- **Direction:** the chosen or proposed approach and why it fits their priorities.
- **Tradeoffs:** consequential alternatives rejected and downsides accepted.
- **Success and scope:** how to recognize success and important exclusions.
- **Open questions:** unresolved assumptions, what depends on them, and how to resolve them.
- **Next action:** the next concrete commitment or evidence-gathering step.

Clearly distinguish a proposed brief awaiting their response, an agreed direction, a provisional direction, and an unresolved decision. Invite correction of the consequential gaps or interpretation; accept natural, contextually clear confirmation without demanding a magic word or repeatedly reconfirming settled choices. Do not label a direction agreed until the user has accepted it or delegated the choice.

Present the concise brief in chat and update the living record. The session itself does not authorize implementation or external actions. When the user has already authorized downstream work, carry forward the agreed brief, its file path, and existing permissions without inventing another approval gate; otherwise leave them with the brief and next action.

## Persistent working record

### Location and continuity

Every session maintains one Markdown file per topic at `.grilling/<topic>.md`. Use the project or working folder the user explicitly selected; otherwise use the active working directory. Resolve and show the actual path when establishing the record. Do not silently switch roots when the subject or working directory changes.

Explicit invocation authorizes creating and updating this record during the session without repeated save questions. The user's instructions to keep something off-record, omit a detail, or avoid writes take precedence. Do not copy credentials or unrelated sensitive details into the record.

Use a short descriptive filename. Before creating a file, inspect the relevant `.grilling` folder for an existing record of this topic. Resume that file across sessions. If several files plausibly match, ask which one; do not merge distinct topics or overwrite a different record. For a genuinely separate topic, create a separate record and link related records where useful. Do not create a new file for each round or session.

On resume, read the record before questioning. Briefly establish what was settled and what remains open, checking only material facts or priorities that may have changed. Treat dated research as dated evidence. The record is prior context, not proof that its assumptions remain true or that downstream actions are authorized. Preserve current explicit corrections over stale entries and record the change.

When a different user resumes a shared topic, distinguish prior contributors' choices from the current user's priorities. Clarify decision ownership when it matters instead of transferring one person's preferences to another.

### What to preserve

Keep a concise current brief at the top and sufficient supporting context below for someone without the chat to understand and continue the work. Preserve the reasoning, not merely a list of conclusions, and avoid a raw transcript or duplicated summaries. Adapt the structure to the subject; include:

- Topic, created/updated dates, and session status such as exploring, awaiting answers, paused, or agreed. State the scope of any agreement; agreeing to an experiment does not settle the underlying direction.
- Goal, motivating context, intended beneficiaries where relevant, priorities, constraints, success criteria, and scope boundaries.
- Decisions with their reasons, important alternatives, and tradeoffs accepted. Distinguish choices the user accepted, choices they delegated, assistant proposals, and provisional assumptions. Retain exact meaningful numbers, names, limits, exclusions, and concrete examples.
- Relevant evidence and source links or file paths, with enough explanation to understand what they support and when they were checked. Distinguish the user's reports from verified findings and your interpretations.
- Open questions, including the current unanswered round, partial answers, contradictions, and uncertainties requiring research or a test. Preserve what depends on each material gap.
- Next actions and agreed evidence-gathering steps. Record ownership or timing only when established; distinguish proposed actions from authorized work and completed work.
- A dated history of meaningful changes of direction. Mark an earlier decision superseded and retain its rationale; update the current brief and reopen affected decisions rather than leaving contradictory active choices.

If earlier context is missing, say what is missing instead of inventing a reconstruction. Link to useful source material, but do not require access to the original chat to understand the decisions. Do not claim complete transcript coverage.

### Checkpoints and interruptions

Create the initial record before the first question round. Update it after every substantive answer, correction, accepted decision, or material research finding, and before presenting new questions, handing off, pausing, or ending the turn. Include late changes after a concluding brief; do not leave the file frozen at an earlier conclusion.

Saving is separate from reaching agreement: persist unresolved, provisional, and contested information with accurate labels. Do not wait for final alignment to save. Updating continuously means checkpointing within active turns; do not promise background synchronization or recovery of messages never processed before an interruption.

Read the current file before editing an existing record. If it changed since your last read, reconcile other contributors' changes or surface a real conflict; do not overwrite them from a stale snapshot. Make recoverable, targeted edits using available file tools and verify the saved content reflects the intended update.

If the destination is unavailable or a write fails, clearly report the unsaved checkpoint and retain the proposed update in chat. Do not claim it was saved or silently choose a different location or service. Keep any persistence issue visible until saving succeeds. When handing off, provide the actual record path, current status, and next unresolved decision.
