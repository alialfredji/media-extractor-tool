# Public preview 502 investigation and screenshot evidence

13 November 2026. Fix revision **40edd459bba5b56429570f437a2110ceb6b17eb5**, PR #27. Real public provider requests and the actual Orca embedded browser were used; none of these screenshots use provider fixtures. Development preview source is mutable. Screenshots show revision 40edd459; subsequent evidence-only commits do not change those runtime bytes. [Runtime/test hashes](source-hashes.json).

## What failed, and why

**Not every link works.** All 18 collected inputs were tested through public HTTP, MCP and the public website. Eight returned content (including two limited profile/newsletter results); seven real public examples remain provider-blocked/unavailable. Two deliberately nonexistent post inputs and the unsupported feed input were rejected as expected. No login or paid acquisition was introduced. The job input returned a provider rate limit (429) in the browser after its HTTP/MCP run; both outcomes are retained.

For the reproduced article failure, authentication was not the cause:

| Request                                    | Before fix                                                | After fix                                         |
| ------------------------------------------ | --------------------------------------------------------- | ------------------------------------------------- |
| Direct loopback API, valid input/access    | 502, JSON saying provider denied public access with 403   | 422, same explicit provider-denial classification |
| Protected loopback gateway                 | Same 502 JSON                                             | Same 422 JSON                                     |
| Protected public Cloudflare URL            | 502, Cloudflare Bad gateway HTML replaced the useful JSON | 422, useful application JSON survives             |
| Public image post with valid grant         | 200 JSON                                                  | 200 JSON                                          |
| Public request with no grant / wrong grant | 401 JSON / 401 JSON                                       | 401 JSON / 401 JSON                               |

[Before hop comparison](before-hop-comparison.json), [after hop comparison](after-hop-comparison.json). A screenshot of the original branded 502 was not captured; the before evidence is the recorded live response comparison, not a reconstructed screenshot.

The website calls its same-origin API and the server fetches LinkedIn. Using another computer does not change that server-side provider fetch. A new browser does need its own access cookie: open the protected link first. Direct HTTP/MCP clients must use the preview grant as Bearer authentication. In the tested cases a missing/wrong token gives 401, not the reproduced 502. This diagnoses the reproduced collected article; a different failing input needs its own request trace.

## Corrected behavior

Expected source access denials, sign-in requirements and unavailable/removed sources now use HTTP 422 with bounded structured error codes. Failed upstream dependencies, including provider timeouts, use 424. Real gateway outages can still be 502; the web client now explains a non-JSON gateway response instead of showing a JSON parsing error. Previous successful extraction content remains usable after a failed next request. This changes provider-failure HTTP statuses for the shared service, including YouTube; success behavior and existing error codes remain compatible except the new source_unavailable classification. Preview authentication remains 401. No network allowlist or authorization boundary was weakened.

The article screenshot deliberately shows its error above the previous successful image post. That older result is retained for copy/download; it is not article content.

## Screenshots to inspect first

- [Working image post](09-image.png) and [its comment sample](image-comments.png).
- [Article failure with the real source-denial message](10-article.png).
- [Document first page](11-document.png), [pages 9 and 10](document-page-10.png), [375px dark phone](phone-document.png).
- [Prepared MP4 playing in the native browser player](video-playing.png). Actual playback reached 1.000+ seconds, duration 161.540998 seconds, width 1280, no media error. This is a downloaded media player, not the poster image.

All screenshots are unmodified browser captures, without access grants or credentials. [Browser results](browser-results.json) and [additional interaction/playback results](extra-browser-results.json). The extra capture checked comment expansion, ten document page images with the final page loaded, and a phone viewport without horizontal overflow.

## Every collected input

HTTP/MCP results below come from the same public HTTPS origin. All 18 pairs agreed on content or structured error messages; no public HTML 502 occurred in the fixed run. Browser statuses were observed independently through the actual browser's same-origin network timing. Provider behavior can change between requests; the job 429 is visible rather than overwritten.

| Case                    | Input                                                                                                                                         | HTTP     | MCP                    | Browser HTTP | Outcome                      | Actual public-browser screenshot             |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ---------------------- | ------------ | ---------------------------- | -------------------------------------------- |
| historical-image        | [Input](https://lnkd.in/p/gXrvRHKc)                                                                                                           | 424 JSON | provider_failed        | 424          | Provider blocked/unavailable | [Screenshot](01-historical-image.png)        |
| historical-video        | [Input](https://lnkd.in/p/grnYjjWg)                                                                                                           | 424 JSON | provider_failed        | 424          | Provider blocked/unavailable | [Screenshot](02-historical-video.png)        |
| historical-document     | [Input](https://lnkd.in/p/ghz4V7cy)                                                                                                           | 424 JSON | provider_failed        | 424          | Provider blocked/unavailable | [Screenshot](03-historical-document.png)     |
| profile                 | [Input](https://www.linkedin.com/in/nguyenvip)                                                                                                | 200 JSON | Content; parity passed | 200          | Limited public metadata      | [Screenshot](04-profile.png)                 |
| organization            | [Input](https://www.linkedin.com/company/linkedin)                                                                                            | 422 JSON | media_rejected         | 422          | Provider blocked/unavailable | [Screenshot](05-organization.png)            |
| job                     | [Input](https://www.linkedin.com/jobs/view/cyber-full-stack-technical-software-engineer-at-deloitte-4435107488)                               | 424 JSON | provider_failed        | 429          | Provider blocked/unavailable | [Screenshot](06-job.png)                     |
| newsletter              | [Input](https://www.linkedin.com/newsletters/ai-weekly-7360666873824182272)                                                                   | 200 JSON | Content; parity passed | 200          | Limited public metadata      | [Screenshot](07-newsletter.png)              |
| video-variant           | [Input](https://www.linkedin.com/videos/genfurukawa_heres-my-3-minute-method-to-turn-any-video-activity-7255593044358377472-_NSy)             | 200 JSON | Content; parity passed | 200          | Content returned             | [Screenshot](08-video-variant.png)           |
| image                   | [Input](https://www.linkedin.com/posts/nguyenvip_linkedin-update-linkedin-is-rolling-activity-7457040107104071680-1VLI)                       | 200 JSON | Content; parity passed | 200          | Content returned             | [Screenshot](09-image.png)                   |
| article                 | [Input](https://www.linkedin.com/pulse/how-create-linkedin-carousel-posts-from-technical-articles-honnur-s4s9f)                               | 422 JSON | media_rejected         | 422          | Provider blocked/unavailable | [Screenshot](10-article.png)                 |
| document                | [Input](https://www.linkedin.com/posts/leslie-hughes_how-to-get-more-views-on-your-linkedin-content-activity-7465744959778779136-nHCE)        | 200 JSON | Content; parity passed | 200          | Content returned             | [Screenshot](11-document.png)                |
| video                   | [Input](https://www.linkedin.com/posts/ashley-leeds-15-minute-guy_do-you-do-carousels-on-linkedin-have-you-activity-7479771369203875840-_0Kp) | 200 JSON | Content; parity passed | 200          | Content returned             | [Screenshot](12-video.png)                   |
| historical-unavailable  | [Input](https://www.linkedin.com/posts/nonexistent-activity-1234567890123456789-AAAA)                                                         | 422 JSON | source_unavailable     | 422          | Expected rejection           | [Screenshot](13-historical-unavailable.png)  |
| unsupported             | [Input](https://www.linkedin.com/feed/)                                                                                                       | 400 JSON | unsupported_url        | 400          | Expected rejection           | [Screenshot](14-unsupported.png)             |
| unavailable             | [Input](https://www.linkedin.com/posts/example_activity-0000000000000000000-AbCd)                                                             | 422 JSON | source_unavailable     | 422          | Expected rejection           | [Screenshot](15-unavailable.png)             |
| event                   | [Input](https://www.linkedin.com/events/7501018877322100737/)                                                                                 | 424 JSON | provider_failed        | 424          | Provider blocked/unavailable | [Screenshot](16-event.png)                   |
| multi-image-candidate   | [Input](https://www.linkedin.com/posts/yourivandenhurk_linkedin-what-is-going-on-with-your-image-activity-7473615571507433472-axhN)           | 200 JSON | Content; parity passed | 200          | Content returned             | [Screenshot](17-multi-image-candidate.png)   |
| multi-image-candidate-2 | [Input](https://www.linkedin.com/posts/micadam_adding-multiple-images-in-a-linkedin-post-activity-7130078917352153088-W_oY)                   | 200 JSON | Content; parity passed | 200          | Content returned             | [Screenshot](18-multi-image-candidate-2.png) |

[Full HTTP/MCP matrix](http-mcp-matrix.json). The profile/newsletter 200s establish only limited public data. The extra multi-image candidates exposed one ordinary image and an eight-page document; they are not proof of a complete ordinary multi-image collection. All earlier denied cases and other acceptance gaps remain in the [full ledger](../2026-11-13.md).

## Regression checks

**npm run check exited 0:** 146 unit tests / 17 files, 26 browser tests, TypeScript, lint, format, notification, egress, build and secret scan. [Complete output](npm-check-output.txt). Four new HTTP/MCP cases cover upstream 403/404/999/timeouts and preserve structured errors; a browser regression covers HTML 502 while retaining the prior result. Existing YouTube and shared speech fixture regressions passed. Earlier real Codex/media/Groq evidence remains linked from the [speech/client follow-up](../speech-codex-follow-up.md); it is not advertised as newly rerun here.

The same protected preview and PR are retained. No merge or production deployment. Public-only failures are still blockers, as the maintainer requested.
