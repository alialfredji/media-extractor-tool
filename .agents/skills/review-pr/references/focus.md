# Focused review questions

Use the sections relevant to changed behavior. These are investigation prompts, not a demand to generate findings in every category.

## Requirements and compatibility

Compare expected outcomes, exclusions and failure behavior with the issue/spec. Trace public APIs, persisted formats, CLI flags and downstream consumers. Check intentional behavior changes against compatibility commitments. Distinguish missing implementation from missing verification. A branch can satisfy coding standards while implementing the wrong requirement.

## Architecture and maintainability

Ask which concept owns the behavior. Look for feature details leaking into shared paths, repeated decisions that can disagree, type casts or silent fallbacks hiding a broken invariant, and new concepts with no present use. Prefer a concrete move that removes complexity over moving the same complexity across files.

A large file or repeated conditional is an inspection signal. Do not block solely on line count, a named code smell, or personal preference. Explain the likely maintenance failure, violated boundary or extra reasoning burden. Keep ambitious redesign proposals optional unless the introduced design creates a material problem. Respect documented ADRs and intentional compatibility wrappers. Review is not permission to refactor.

## Tests

Look for independent expected results and observable behavior, including the important failure path. Check that mocks do not erase the boundary under review. Test count and coverage percentages do not establish that a meaningful regression would be caught. Recommend the smallest missing case that matters. Read tests before asking for more; source reasoning may be sufficient for a trivial change. Mutation experiments belong in a disposable copy with separate authorization to execute, never an author's active worktree.

## Errors, concurrency and lifecycle

Trace thrown and returned errors, fallbacks, partial success and retry behavior. Can a catch convert failure into success or hide information needed for recovery? Can retries duplicate side effects? Follow cancellation, timeouts, ownership, cleanup, shutdown, and state transitions. Consider completion racing cancellation, cleanup racing reads, and work continuing after limits. Logging must remain useful without exposing sensitive values.

## UI and accessibility

Read project design guidance. Inspect rendered behavior when available: primary task, loading/empty/error/success states, keyboard access, focus, labels, contrast and relevant viewport sizes. Check that user-visible claims match implemented capabilities. Ask for the actual preview/revision when project policy requires it. Screenshots demonstrate appearance, not keyboard behavior or backend correctness. If no runtime is available, distinguish source inspection from visual/interaction verification.

## Performance and operations

Trace scale and resource ownership: unbounded fetching/loops, memory or disk growth, N+1 operations, concurrency, blocking work, retries, retention and cleanup. State realistic triggering conditions. Avoid hypothetical optimizations without a meaningful workload. For changed performance claims, seek comparable baseline/results. For migrations and deployment changes, examine rollout order, mixed versions, data retention, recovery and rollback; reverting code may not undo data changes.

## Security triage

Identify who controls each input and which authority it reaches. Pay attention to authentication/authorization, cross-user data, redirects/DNS, subprocess arguments, file paths, dependency and CI permissions, secret handling, unsafe rendering and resource limits. Do not equate missing hardening advice with a demonstrated vulnerability. Escalate boundary changes to focused security review; a PR review is not a comprehensive security audit.
