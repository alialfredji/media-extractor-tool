Verified using `linkedin_qa.extract_media`, `get_extraction`, `read_asset`, `download_asset`, and `get_download`, plus the provided download helper and `ffprobe`.

- **Image:** Visually inspected actual returned bytes: three tilted LinkedIn screenshots; red Devil Wears Prada and green “Happy Hour” panels. Typed comments returned two items; coverage is partial (10 captured of 44 reported). Saved `image.jpg`: **69,749 bytes**.
- **Document:** `documents limit=2` confirmed **10 pages**. Visually verified page-one title: **“The Types of LinkedIn Posts That Build Visibility in 2026.”**
- **Video:** Captions belong to the selected **root video asset**; transcript method was `captions`. No speech job started. Best-quality download reached `completed`; fetched the exact resource URL emitted by `read_asset`. Saved `video.mp4`: **13,402,815 bytes**. `ffprobe` verified **H.264, 1280×720, AAC, 161.540998 seconds**.
- **Failures:** No requested operation failed. Document extraction warned “Provider image URL failed validation,” but all 10 page assets were captured and page one rendered successfully.

---

**Tail:** All three requested checks completed with actual image inspection and downloaded file bytes verified.
