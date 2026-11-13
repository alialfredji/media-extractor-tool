| Feature                  | Result | Actual finding                                                                                                                                                                                                                                                  |
| ------------------------ | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Extract → get_extraction | PASS   | Video extracted; caption confirmed by subsequent read.                                                                                                                                                                                                          |
| Creator                  | PASS   | Butterfly Moments — @butterflymoments.se; unverified.                                                                                                                                                                                                           |
| Counts                   | PASS   | 47,400 views; 2,301 likes; 384 shares; 511 saves; 8 comments (provider total).                                                                                                                                                                                  |
| Thumbnail preview        | PASS   | Viewed actual image through `read_asset`: white reception hall, crystal chandeliers, white flowers, decorated stage, cake, DJ equipment, white chairs with gold frames, and a hanging blue butterfly decoration. This is the video cover, not a carousel image. |
| Video download, `best`   | FAIL   | Polled from queued to terminal **failed**: provider rejected download with HTTP 403. No video file produced.                                                                                                                                                    |
| Existing transcript      | FAIL   | Status `unavailable`, phase `done`, error `provider_unavailable`; source captions unavailable, no transcript text or segments. No fresh paid speech requested.                                                                                                  |
| Comments exclusion       | PASS   | Zero comments fetched; only the reported total retained.                                                                                                                                                                                                        |

Actual post caption:

> Hasslarpsparken i Helsingborg @Hasslarpsparken 🦋 #butterfly #weddingtok #sweden #bröllop #foryou

No settings or files edited.
