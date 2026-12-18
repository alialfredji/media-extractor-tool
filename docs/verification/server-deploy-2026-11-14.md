# Server deployment — 14 November 2026

Issue: [#47](https://github.com/alialfredji/media-extractor-tool/issues/47).
Production source: `4d8f91ea0fcb0db57cf75058ff4d05b752f7ecb4`, containing
merged PRs #45 and #46. Activated and verified on the server at 00:49 CET
(Europe/Stockholm), 14 November 2026. Public URL:
<https://extractor.alfredji.com>.

## Deployment and recovery

Executed the new repository deployment script locally against the existing
`media-extractor-private` Compose project in OrbStack. Only its app image changed.
Browser/OAuth services, Caddy/tunnel routes, startup agent, network isolation,
resource limits, secret files and the persistent speech-budget volume were retained.
There is no database migration. Extraction/jobs/artifacts are ephemeral and reset
on app restart; no durable user-data backup or physical reboot claim is made.

The operator lock retains the prior verified production image as the exact Linux
toolchain (Node 24.20.0, npm 11.19.0, FFmpeg 5.1.9, yt-dlp 2026.08.19).
Host checks used Node 24.20.0, npm 12.0.2 and gitleaks 8.30.1. This records the
installed npm version rather than claiming npm 11 was used on the host.

The first image build exposed inherited production-mode dependency omission;
the Dockerfile now explicitly installs dev dependencies needed by Vite/tsx.
A subsequent public-verification TLS trust failure exercised **real automatic
rollback**: the previous image/config were restored, and the old revision's
health and access checks passed. The final verifier uses the macOS CA bundle
with certificate/hostname validation enabled and an explicit application user
agent. Browser API login redirects are expected; unauthenticated MCP must return 401. No TLS or authentication controls were disabled.

The successful receipt is retained privately under:

`<server-root>/media-extractor/deployments/20261113T234942Z-4d8f91ea0fcb/receipt.json`

It records exact source/image IDs, toolchain, check log, deployer/Dockerfile
checksums, previous image and verification. `latest-deploy.json`, installation
receipts and `current` point to the verified release. Previous images/source are
retained. To restore the prior app from a checkout containing the new command:

```sh
npm run deploy:mac13 -- --rollback 20261113T234942Z-4d8f91ea0fcb
```

## Automated and operational evidence

- Merged-main and deployment-PR worktrees passed `npm run check`: TypeScript,
  lint/format, 331 unit/integration tests in 37 files, 43 browser tests, 8 preview
  notification tests, 5 egress tests, build and secret scan. The PR additionally
  passed 5 deployment tests, covering config preservation, startup/health rollback,
  TLS validation and rejection of unauthenticated successful access.
- Final production Docker image built successfully with the exact locked base.
  Existing Vite chunk-size warnings remain; no unrelated dependency updates occurred.
- Real concurrent deployment attempt was refused by the lock.
- Repeat deployment against unchanged main verified successfully; the container
  ID and start timestamp were unchanged, proving no restart.
- Running image source label matched the intended commit; container health was
  healthy. Authenticated loopback health/UI and MCP initialization passed, required
  media dependencies were available, and untrusted-origin access was rejected.
- Public OAuth resource discovery passed. Unauthenticated MCP returned 401;
  browser/API paths required sign-in. A saved OAuth test refresh grant was rejected,
  so **fresh public OAuth login/authenticated public MCP was not revalidated**.
  Existing authentication services/configuration were unchanged.

## Live provider evidence, separate from fixtures

Fresh authenticated **loopback** requests reached the deployed container after
activation. These are actual provider results, not browser fixtures:

| Sample                                                                 | Extraction and speech                                                                        | Actual media                                                                                                     |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| [LinkedIn coffee shortlink](https://lnkd.in/p/ezsmh5Wg)                | Correct LinkedIn post, thumbnail/video; speech complete, 137 characters and 4 timed segments | Completed MP4, 7,128,355 bytes; ffprobe verified H.264/AAC, 54.149 seconds; FFmpeg decoded the first two seconds |
| [Instagram reported Reel](https://www.instagram.com/reel/Dd6myu3O6WG/) | Correct Instagram video; speech complete, 1,509 characters and 24 timed segments             | Video download not repeated in this smoke check                                                                  |

Private sanitized results are in `data/latest-deploy-smoke.json` under the
installation root; actual MP4 proof is retained there too. No signed media URLs,
tokens or source credentials are committed. These two samples do not establish
universal provider availability. The PRs' documented public-source failures and
speech/access/budget limits remain applicable.
