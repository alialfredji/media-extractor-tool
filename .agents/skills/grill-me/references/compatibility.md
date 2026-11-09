# Host compatibility and human invocation

The interview workflow is provider-neutral and addresses the user. It needs a live user and workspace file read/write access for `.grilling`. A special skill tool, question widget, browser, model, or API is not required. Use ordinary chat questions and available file tools.

## Invocation controls

Keep both frontmatter fields in `SKILL.md`:

```yaml
disable-model-invocation: true
user-invocable: true
```

The first opts out of model-driven activation in supporting clients. The second keeps the human-facing command available in clients that support it. `user-invocable: false` would hide the human command and does not by itself stop model invocation.

Also retain the separate Codex policy in `agents/openai.yaml`:

```yaml
policy:
  allow_implicit_invocation: false
```

The body requires a direct human request as a behavioral fallback. Reading the file to maintain it or encountering a reference to it does not start a grilling session.

## Documented host support

Checked 2026-11-09 against the primary documentation below. This is a documentation review, not a runtime certification across clients or versions.

| Host                          | Automatic invocation control                                                                                    | Human entry point                                                   | Project discovery                                        |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------- |
| Claude Code                   | `disable-model-invocation: true`; `user-invocable: true` retains the user command                               | `/grill-me`                                                         | `.claude/skills/grill-me/`                               |
| Cursor                        | `disable-model-invocation: true`                                                                                | `/grill-me`                                                         | `.agents/skills/grill-me/` or `.cursor/skills/grill-me/` |
| VS Code Copilot/local harness | `disable-model-invocation: true`; `user-invocable: true` retains the user command                               | `/grill-me`                                                         | `.github/skills/grill-me/`                               |
| Codex                         | `agents/openai.yaml` with `policy.allow_implicit_invocation: false`                                             | `$grill-me` or the host's skill selector                            | `.agents/skills/grill-me/`                               |
| Other Agent Skills clients    | Verify that the client filters model-driven discovery and activation; do not assume unknown fields are enforced | Client-specific explicit invocation, or human-attached instructions | Client-specific                                          |

This project's canonical source is `.agents/skills/grill-me/`. When testing a host that requires another discovery path, install or link the entire folder into its documented project skill directory, including `references/` and `agents/`. Do not maintain independent edited copies. Keep the trial project-local; do not install globally as part of compatibility setup. Discovery paths are host conventions, not requirements of the core Agent Skills format.

## Limits and strict validators

The core Agent Skills specification defines the portable file format but not a universal human-only enforcement field. Its client implementation guide recommends excluding opted-out skills from the model's catalog. Claude Code documents that `disable-model-invocation: true` excludes the description from model context and blocks autonomous invocation; Cursor documents explicit-only inclusion. Codex documents suppression of implicit invocation. Do not claim identical visibility semantics for every host.

These flags control the host's skill mechanism. They are not filesystem access controls, and do not prevent an agent with file access from reading the instructions. After a human invokes the skill, the agent necessarily receives and follows them.

If a host does not enforce an equivalent control, do not register the skill in that host's automatically discoverable catalog while claiming it is human-only. Use a human-attached instruction file without auto-registration, or configure a documented host-side filter first. Do not assume the prose rule alone provides enforcement.

`disable-model-invocation` and `user-invocable` are documented client extensions rather than core schema fields. Strict core-only validators and some skill-upload APIs reject them. Do not silently remove them to make validation pass and then advertise the resulting skill as human-only. Validate the standard fields and documented extensions separately where needed, and report that limitation. Do not change a user's global validator or agent configuration to hide a validation failure.

## Trial checks

For each host actually used, start a fresh session in this project and check both paths:

1. A normal advice or ambiguous-task request must not automatically activate `grill-me` or create its `.grilling` record. Inspect available catalog/tool activity where the host exposes it.
2. An explicit human invocation must load this skill and begin the interactive workflow with a `.grilling` record.
3. A later user reply must continue the active session, and a resumed session must read the existing topic record.

Passing YAML and formatting checks does not establish these runtime behaviors. Record which hosts were actually tested and keep untested hosts explicitly unverified.

## Primary sources

- [Agent Skills specification](https://agentskills.io/specification)
- [Client implementation: catalog filtering and user-explicit activation](https://agentskills.io/client-implementation/adding-skills-support)
- [Claude Code: control who invokes a skill](https://code.claude.com/docs/en/skills#control-who-invokes-a-skill)
- [Claude Code: frontmatter outside Claude Code](https://code.claude.com/docs/en/skills#using-skill-frontmatter-outside-claude-code)
- [Cursor: disabling automatic invocation](https://cursor.com/docs/skills#disabling-automatic-invocation)
- [VS Code: use skills as slash commands](https://code.visualstudio.com/docs/agent-customization/agent-skills#use-skills-as-slash-commands)
- [Codex: optional invocation metadata](https://learn.chatgpt.com/docs/build-skills#optional-metadata)
