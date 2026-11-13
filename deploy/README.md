# Retained remote-runtime assets

The controller, enrollment, scheduling and feedback machinery is retired.
Use [on-request previews](../docs/previews.md).

`egress.py` and its tests retain the isolated remote-runtime network policy.
`Dockerfile` and `compose.yaml` remain for remote-runtime limit fixtures and explicit future container deployments. They are not used by the worktree preview command.
Dedicated legacy resources were retired after maintainer acceptance on 12 November 2026; see the [verification and recovery record](../docs/verification/simple-worktree-previews.md).

The [native containment experiment](native/README.md) records the first mac13
production engineering gate. It is not a production installer or a replacement
for isolated egress.
