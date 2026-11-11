# Retained remote-runtime assets

The controller, enrollment, scheduling and feedback machinery is retired.
Use [on-request previews](../docs/previews.md).

`egress.py` and its tests retain the isolated remote-runtime network policy.
`Dockerfile` and `compose.yaml` remain for existing container installations and
remote-runtime limit fixtures. They are not used by the worktree preview command.
Do not remove installed legacy resources until replacement review acceptance;
see section 8 of the [implementation plan](../plans/simple-worktree-previews.md).
