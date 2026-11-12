# Media Extractor Tool execution plans

Prepared 9 November 2026. `plans/` is tracked in this repository. GitHub issues contain the corresponding assignable plan bodies. No agents have been started.

| Plan                                                                | GitHub issue                                                         | Repository Markdown                                      |
| ------------------------------------------------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------- |
| Verify YouTube baseline and integrate shared missing-caption speech | [#8](https://github.com/alialfredji/media-extractor-tool/issues/8)   | [youtube.md](youtube.md)                                 |
| Integrate Instagram extraction adapter                              | [#1](https://github.com/alialfredji/media-extractor-tool/issues/1)   | [instagram.md](instagram.md)                             |
| Integrate TikTok extraction adapter                                 | [#2](https://github.com/alialfredji/media-extractor-tool/issues/2)   | [tiktok.md](tiktok.md)                                   |
| Integrate LinkedIn extraction adapter                               | [#3](https://github.com/alialfredji/media-extractor-tool/issues/3)   | [linkedin.md](linkedin.md)                               |
| Integrate Threads extraction adapter                                | [#4](https://github.com/alialfredji/media-extractor-tool/issues/4)   | [threads.md](threads.md)                                 |
| Integrate X / Twitter extraction adapter                            | [#5](https://github.com/alialfredji/media-extractor-tool/issues/5)   | [x.md](x.md)                                             |
| Integrate Reddit extraction adapter                                 | [#6](https://github.com/alialfredji/media-extractor-tool/issues/6)   | [reddit.md](reddit.md)                                   |
| Integrate Substack extraction adapter                               | [#7](https://github.com/alialfredji/media-extractor-tool/issues/7)   | [substack.md](substack.md)                               |
| Implement shared backend transcription and local speech feasibility | [#9](https://github.com/alialfredji/media-extractor-tool/issues/9)   | [shared-speech.md](shared-speech.md)                     |
| Prove protected mac13 previews and Hermes PR feedback loop          | [#10](https://github.com/alialfredji/media-extractor-tool/issues/10) | [preview-and-review-loop.md](preview-and-review-loop.md) |

PR #16 (shared speech) and PR #13 (protected preview implementation) are merged. Issue #18 reconciles integration; issue #20 owns local speech feasibility. The seven platform issues are unordered. Metadata/parser work may proceed independently; only acceptance cases requiring integration or live protected speech remain gated. Keep the current two-preview cap; #19 owns any capacity extension. Each worker records owner and current base SHA and preserves others’ work. the maintainer reviews before merge.

The seven original issues (#1–#7) were expanded, not duplicated. YouTube is already implemented; #8 verifies and extends that baseline. #9 and #10 expose the shared prerequisites.

Full source copies are in `reference/`: incremental roadmap, original broader plan, audit, summary, design, deployment contract, tokens, and the complete vault workflow note. The newer incremental roadmap and current repository contract govern execution; older all-platform scaffolding/build-order proposals are historical. Reference image/canvas files remain at their original source locations; text plans and issue bodies are self-contained.

Browser history, bulk export, generic website fallback and additional platforms in the older broad plan remain later roadmap scope. Do not add them incidentally to a platform PR. Full historical requirements are preserved in reference/plan.md and reference/design.md.

Plan bodies match GitHub issue bodies at handoff. Later edits must be kept in sync explicitly; no automatic synchronization is configured.

- [Simple worktree previews](simple-worktree-previews.md): current on-request preview implementation, issue #24; supersedes controller preview directions.
