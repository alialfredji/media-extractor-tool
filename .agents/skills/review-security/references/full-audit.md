# Full source security audit

Use only for an explicitly requested codebase audit or whole-target security report. This extends focused review; it does not grant permission to execute code, probe live services, install dependencies, spend quota or modify the target.

## Scope, execution and budget

Resolve the target/revision, in-scope subsystems, important assets/actors, relevant deployment facts, output destination and any user budget. Use the user's existing artifact convention; otherwise put requested report artifacts in a new directory outside the target. Keep source read-only. Do not turn a review into a penetration test without explicit authorization and defined scope.

State the inspection depth and major exclusions. Plan effort around trust boundaries and impact rather than file count. Reserve effort for validation and reporting before expanding investigation. Stop at an explicit budget, disclose deferred work, and label the result incomplete. If runtime sandboxing, tools or source are missing, use static analysis where useful and state the unresolved evidence.

## Workflow

1. **Map:** identify entry points, actors, assets, trust boundaries, privileged operations and relevant runtime/configuration assumptions. Record the reviewed revision and dirty state.
2. **Plan coverage:** list units as surface/boundary/attack class. Track each as planned, inspected, needs validation, or deferred, with evidence. Use these states to explain actual coverage; inspected does not mean proven safe. Do not mark out-of-scope work covered.
3. **Investigate:** trace realistic abuse cases through code. Keep candidate root causes distinct from confirmed findings. With permitted delegation, give each investigator a bounded target and separate output ownership; do not expose unrelated secrets or writable shared state.
4. **Validate:** attempt to disprove each candidate against guards, callers and intended authority. Use fresh independent verification when available and permitted, especially for high-impact findings. Report a same-reviewer check honestly when independent validation is unavailable. Use bounded local reproductions only when the execution controls in the main skill are available.
5. **Reconcile:** deduplicate root causes, assign priority only to confirmed findings, identify the smallest effective correction and useful regression evidence, and check that every statement matches the reviewed source. Revalidate inherited findings and coverage when relevant source or conditions changed.
6. **Report:** describe scope/revision, boundary map, prioritized confirmed findings, needs-validation items, coverage/deferred work and practical next actions. If artifacts were requested, save the report and the structured records below. Otherwise provide the result in chat; do not create extra files solely because this reference was loaded.

## Artifacts when requested

Write `REPORT.md` and `findings.json` in the selected destination. Use a JSON object with:

- `target`, `revision`, `dirty`, `scope`, `depth`, `status` (`complete_for_scope` or `incomplete`). Completion means the declared work is finished, not that the target is vulnerability-free.
- `coverage`: units containing `surface`, `boundary`, `attack_class`, `state`, and `evidence_or_gap`.
- `findings`: records containing a stable `id`, `state` (`confirmed`, `needs_validation`, `rejected`), `title`, `locations`, `actor`, `preconditions`, `control`, `impact`, `evidence`, `execution` (`static` or `reproduced`), `validation` (`independent` or `same_reviewer`), and `fix_or_next_check`. Use `priority` only for confirmed records. State the verifier identity or method in `evidence`.

Validate JSON syntax and required record fields before delivery. Ensure every finding maps to reviewed coverage, priorities occur only on confirmed records, unresolved work makes its gap visible, and report text agrees with the final JSON. Do not describe an unexecuted reproduction as reproduced or use rejected candidates as findings. Never invent independent verification to complete a field.
