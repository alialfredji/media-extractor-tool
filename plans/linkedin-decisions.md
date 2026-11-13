# LinkedIn where Ali needs to focus

## The requirement is settled

Bring over everything the previous tool could extract, add the current tool's
YouTube-style copy/download/transcription workflow, and make it work equally
through the website, HTTP and MCP. Add shared features where needed.

Your main use is AI: give it a LinkedIn link and ask for the text, comments,
images, carousel pages, video or transcript. It must receive usable content and
files, not just metadata or an inaccessible download URL. Images must be usable
as references by the consuming AI for repurposing.

## Your attention is needed in only two places

1. **A real blocker:** if LinkedIn hides required content, the agent shows what
   failed and recommends a solution. You decide only if that needs login access,
   a paid service, extra spending or a reduction in required coverage.
2. **The working result:** try a small set of example instructions in your AI
   client and review the website preview. Approve it only after the agent's
   broader QA passes and the known limits are clear.

You do not need to approve schema names, implementation order or a technical
checklist. The [agent plan](linkedin.md) handles those details.

## Defaults the agent should follow

- Keep the current YouTube behavior, provider configuration and resource limits.
- Preserve every available source field; clearly label missing or sampled data.
- Include ordered carousel images/text and comments exposed by the source.
- Test all collected LinkedIn examples through HTTP and MCP, including actual
  file retrieval. Keep failures visible; do not replace failed examples to get
  a green report. Confirm existing YouTube behavior still works.
- Keep extraction here; let your consuming AI analyze or repurpose the results.

The meaningful trade-offs are simple: public access can limit coverage; full
comment threads may need more than the old tool offered; automatic transcription
can use the existing configured cloud provider and budget. Bring these back only
when they create a concrete blocker or require changing existing behavior.

## What you receive for review

A working preview, an AI/MCP test walkthrough, and a short report:
**what passed, what failed, what needs your decision**. The full QA evidence stays
in the agent's verification record. Planning does not claim live tests passed.

## Follow-up decisions — 13 November 2026

Ali selected **public-only acquisition; retain access failures as blockers**. This does not waive required coverage or authorize login-backed acquisition. Ali supplied the existing Groq credential and authorized rerunning speech under its configured budget, and selected **Codex** for actual AI-client verification. The supplied settings remain concurrency 5, daily budget USD 1 and maximum media duration 3,600 seconds. Credentials remain in ignored local configuration, never in this record. See the [speech and actual Codex follow-up](../docs/verification/linkedin/speech-codex-follow-up.md).
