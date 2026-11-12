import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fetchBounded } from "@extractor/transport";
import sharp from "sharp";
import {
  identifySubstackUrl,
  extractSubstack,
  validateSubstackCaptionUrl,
  parsePublicArticle,
  parseSubstackPage,
  validateSubstackAudioUrl,
  validateSubstackVideoUrl,
  validateSubstackImageUrl,
  safeSubstackImageFetch,
  downloadSubstackVideo,
  downloadSubstackAudio,
} from "./index";

vi.mock("@extractor/transport", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@extractor/transport")>()),
  fetchBounded: vi.fn(),
}));

it("accepts an AVIF image reported by Sharp as HEIF with AV1 compression", async () => {
  const bytes = await sharp({
    create: { width: 2, height: 2, channels: 3, background: "red" },
  })
    .avif()
    .toBuffer();
  vi.mocked(fetchBounded).mockResolvedValueOnce({
    bytes,
    mime: "image/avif",
    url: "https://substack-video.s3.amazonaws.com/video_upload/post/123/4778846d-d0c9-49a1-9785-dfba2bd44e62/transcoded-123.png",
  });
  const result = await safeSubstackImageFetch(
    "https://substack-video.s3.amazonaws.com/video_upload/post/123/4778846d-d0c9-49a1-9785-dfba2bd44e62/transcoded-123.png",
  );
  expect(result.mime).toBe("image/avif");
  expect(result.bytes).toEqual(bytes);
});

describe("Substack URL identity", () => {
  it("accepts a verified custom publication host", () => {
    expect(
      identifySubstackUrl("https://www.thebulwark.com/p/join-me-on-notes"),
    ).toEqual({
      canonicalUrl: "https://www.thebulwark.com/p/join-me-on-notes",
    });
  });
  it("accepts a public publication article without tracking parameters", () => {
    expect(
      identifySubstackUrl(
        "https://example.substack.com/p/hello-world?utm_source=share",
      ),
    ).toEqual({ canonicalUrl: "https://example.substack.com/p/hello-world" });
  });
  it.each([
    ["https://substack.com/@adrianmacovei/p-224564562", "224564562"],
    ["https://substack.com/@adrianmacovei/p-224559706", "224559706"],
    ["https://substack.com/home/post/p-224221477", "224221477"],
    ["https://substack.com/home/post/p-219474705", "219474705"],
  ])("accepts a public article alias %s", (input, id) => {
    expect(identifySubstackUrl(input).canonicalUrl).toBe(input);
    expect(id).toMatch(/^[0-9]+$/);
  });
  it("accepts Lenny's verified canonical host but rejects suffix lookalikes", () => {
    expect(
      identifySubstackUrl("https://www.lennysnewsletter.com/p/public-post")
        .canonicalUrl,
    ).toBe("https://www.lennysnewsletter.com/p/public-post");
    expect(() =>
      identifySubstackUrl(
        "https://www.lennysnewsletter.com.evil.test/p/public-post",
      ),
    ).toThrow();
  });
  it("binds a redirected article alias to the exact post ID", async () => {
    const alias = "https://substack.com/@adrianmacovei/p-224564562";
    const canonical =
      "https://macovei.substack.com/p/why-exactly-did-palantir-ceo-alex";
    const page = (id: number) =>
      `<script id="preloads-json">${JSON.stringify({
        post: {
          id,
          title: "Public article",
          body_html: "<p>Text</p>",
          canonical_url: canonical,
          audience: "everyone",
          is_published: true,
        },
      })}</script>`;
    vi.mocked(fetchBounded).mockResolvedValueOnce({
      bytes: Buffer.from(page(224564562)),
      mime: "text/html",
      url: canonical,
    });
    await expect(extractSubstack({ url: alias })).resolves.toMatchObject({
      objectId: "224564562",
      canonicalUrl: canonical,
    });
    vi.mocked(fetchBounded).mockResolvedValueOnce({
      bytes: Buffer.from(page(999)),
      mime: "text/html",
      url: canonical,
    });
    await expect(extractSubstack({ url: alias })).rejects.toThrow(/identity/i);
  });
  it.each([
    "http://example.substack.com/p/post",
    "https://user:pass@example.substack.com/p/post",
    "https://example.substack.com.evil.test/p/post",
    "https://127.0.0.1/p/post",
    "https://example.substack.com:444/p/post",
    "https://example.substack.com/private",
  ])("rejects unsafe or unsupported input %s", (url) => {
    expect(() => identifySubstackUrl(url)).toThrow();
  });
});

describe("derived media URL policy", () => {
  it("accepts only a signed, identity-bound public VTT CDN path", () => {
    const url =
      "https://substackcdn.com/video_upload/post/224564562/f0c8b3d4-a644-47e4-a258-cc94d5c8ed84/1794465928/en.vtt?Expires=1794470000&Key-Pair-Id=K1&Signature=abc";
    expect(
      validateSubstackCaptionUrl(
        url,
        "224564562",
        "f0c8b3d4-a644-47e4-a258-cc94d5c8ed84",
      ).href,
    ).toBe(url);
    for (const bad of [
      url.replace("224564562", "999"),
      url.replace("substackcdn.com", "substackcdn.com.evil.test"),
      url.replace("en.vtt", "../private.vtt"),
      url + "&next=https://evil.example",
    ])
      expect(() =>
        validateSubstackCaptionUrl(
          bad,
          "224564562",
          "f0c8b3d4-a644-47e4-a258-cc94d5c8ed84",
        ),
      ).toThrow();
  });
  it("attaches timed source captions only to the matching audio and derived video", async () => {
    const audioId = "f0c8b3d4-a644-47e4-a258-cc94d5c8ed84";
    const videoId = "0a4a2154-16c9-47e5-9c64-10464632242e";
    const canonical = "https://example.substack.com/p/captioned";
    const captionUrl = `https://substackcdn.com/video_upload/post/123/${audioId}/1794465928/en.vtt?Expires=1794470000&Key-Pair-Id=K1&Signature=abc`;
    const post = {
      id: 123,
      title: "Captioned",
      body_html: "<p>Body</p>",
      canonical_url: canonical,
      audience: "everyone",
      is_published: true,
      podcast_url: `https://api.substack.com/api/v1/audio/upload/${audioId}/src`,
      podcastUpload: {
        id: audioId,
        post_id: 123,
        src_media_upload_id: videoId,
        transcription: {
          status: "transcribed",
          media_upload_id: audioId,
          language: "en",
          signed_captions: [
            { language: "en", original: true, url: captionUrl },
          ],
        },
      },
      videoUpload: {
        id: videoId,
        post_id: 123,
        media_type: "video",
        state: "transcoded",
      },
    };
    const html = `<script id="preloads-json">${JSON.stringify({ post })}</script>`;
    vi.mocked(fetchBounded).mockResolvedValueOnce({
      bytes: Buffer.from(html),
      mime: "text/html",
      url: canonical,
    });
    vi.mocked(fetchBounded).mockResolvedValueOnce({
      bytes: Buffer.from(
        "WEBVTT\n\n00:00:00.100 --> 00:00:01.200\nOwned words.\n",
      ),
      mime: "binary/octet-stream",
      url: captionUrl,
    });
    const result = await extractSubstack({ url: canonical });
    expect(
      result.assets.filter((a) => a.kind === "audio" || a.kind === "video"),
    ).toHaveLength(2);
    for (const asset of result.assets.filter(
      (a) => a.kind === "audio" || a.kind === "video",
    ))
      expect(asset.captions).toMatchObject({
        state: "available",
        text: "Owned words.",
        segments: [{ start: 0.1, duration: 1.1, text: "Owned words." }],
      });
  });
  it("rejects a quality that Substack source cannot promise", async () => {
    await expect(
      downloadSubstackVideo({
        url: "https://example.substack.com/p/video",
        asset: {
          id: "v",
          kind: "video",
          source: {
            id: "video:1:0a4a2154-16c9-47e5-9c64-10464632242e",
            owner: "root",
          },
          url: "https://api.substack.com/api/v1/video/upload/0a4a2154-16c9-47e5-9c64-10464632242e/src",
          width: null,
          height: null,
          alt: null,
          mime: null,
          actions: ["download"],
        },
        outputDir: ".task-evidence",
        quality: "1080p",
      }),
    ).rejects.toThrow(/quality/i);
  });
  it.each([
    "http://api.substack.com/api/v1/audio/upload/4778846d-d0c9-49a1-9785-dfba2bd44e62/src",
    "https://api.substack.com.evil.test/api/v1/audio/upload/4778846d-d0c9-49a1-9785-dfba2bd44e62/src",
    "https://127.0.0.1/private",
    "https://user:pass@api.substack.com/api/v1/audio/upload/4778846d-d0c9-49a1-9785-dfba2bd44e62/src",
  ])("rejects unsafe audio %s", (url) =>
    expect(() => validateSubstackAudioUrl(url)).toThrow(),
  );
  it("rejects arbitrary Mux redirects and private images", () => {
    expect(() =>
      validateSubstackVideoUrl("https://stream.mux.com/abc/medium.mp4"),
    ).toThrow();
    expect(() =>
      validateSubstackVideoUrl(
        "https://stream.mux.com.evil.test/abc/medium.mp4?token=x",
      ),
    ).toThrow();
    expect(() =>
      validateSubstackImageUrl(
        "https://substackcdn.com.evil.test/image/fetch/x",
      ),
    ).toThrow();
    expect(() =>
      validateSubstackImageUrl(
        "https://substackcdn.com/image/fetch/w_500/https%3A%2F%2F127.0.0.1%2Fsecret.png",
      ),
    ).toThrow();
  });
  it("rejects an attacker origin before an allowed embedded image URL", () => {
    expect(() =>
      validateSubstackImageUrl(
        "https://substackcdn.com/image/fetch/w_500/https://evil.example/https://substack-post-media.s3.amazonaws.com/public/images/photo.png",
      ),
    ).toThrow();
  });
  it("rejects a nested encoded origin in a transformed image path", () => {
    expect(() =>
      validateSubstackImageUrl(
        "https://substackcdn.com/image/fetch/w_500/https://substack-post-media.s3.amazonaws.com/public/images/photo.png%2Fhttps%253A%252F%252Fevil.example%252Fsecret",
      ),
    ).toThrow();
  });
  it.each([
    "http://evil.example/https://substack-post-media.s3.amazonaws.com/public/images/photo.png",
    "HTTP://evil.example/https://substack-post-media.s3.amazonaws.com/public/images/photo.png",
    "http%3A%2F%2Fevil.example%2Fhttps%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2Fphoto.png",
    "https://substack-post-media.s3.amazonaws.com/public/images/photo.png%3Fnext%3Dhttps%3A%2F%2Fevil.example%2Fx",
  ])("rejects ambiguous transformed image source %s", (source) => {
    vi.mocked(fetchBounded).mockClear();
    expect(() =>
      validateSubstackImageUrl(
        `https://substackcdn.com/image/fetch/w_500/${source}`,
      ),
    ).toThrow();
    expect(fetchBounded).not.toHaveBeenCalled();
  });
  it("accepts one public transformed image source", () => {
    expect(() =>
      validateSubstackImageUrl(
        "https://substackcdn.com/image/fetch/w_500/https://substack-post-media.s3.amazonaws.com/public/images/photo.png",
      ),
    ).not.toThrow();
  });
  it("accepts the observed dollar and bang CDN transform with one public embedded origin", () => {
    const valid =
      "https://substackcdn.com/image/fetch/$s_!YX53!,f_auto,q_auto:good,fl_progressive:steep/https://substack-post-media.s3.amazonaws.com/public/images/photo.png";
    expect(validateSubstackImageUrl(valid).href).toBe(valid);
    for (const source of [
      "http://evil.example/https://substack-post-media.s3.amazonaws.com/public/images/photo.png",
      "https://evil.example/https://substack-post-media.s3.amazonaws.com/public/images/photo.png",
      "https://substack-post-media.s3.amazonaws.com/public/images/photo.png/https://evil.example/x",
    ])
      expect(() =>
        validateSubstackImageUrl(
          `https://substackcdn.com/image/fetch/$s_!YX53!,f_auto,q_auto:good,fl_progressive:steep/${source}`,
        ),
      ).toThrow();
  });
  it("accepts only public podcast upload thumbnails on the observed S3 host", () => {
    const base =
      "https://substack-video.s3.amazonaws.com/video_upload/post/224564562/f0c8b3d4-a644-47e4-a258-cc94d5c8ed84/transcoded-1794465928.png";
    expect(validateSubstackImageUrl(base).href).toBe(base);
    for (const value of [
      base.replace("/video_upload/", "/private/"),
      base + "?redirect=https://evil.example",
      base.replace(
        "substack-video.s3.amazonaws.com",
        "substack-video.s3.amazonaws.com.evil.test",
      ),
    ])
      expect(() => validateSubstackImageUrl(value)).toThrow();
  });
});

describe("verified media bytes", () => {
  let dir: string;
  const upload = "4778846d-d0c9-49a1-9785-dfba2bd44e62";
  const asset = (kind: "audio" | "video") => ({
    id: kind,
    kind,
    source: { id: `${kind}:1:${upload}`, owner: "root" as const },
    url: `https://api.substack.com/api/v1/${kind}/upload/${upload}/src`,
    width: null,
    height: null,
    alt: null,
    mime: null,
    actions: ["download" as const],
  });
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "substack-media-test-"));
    writeFileSync(
      join(dir, "local.m3u8"),
      `#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:1\n#EXT-X-MEDIA-SEQUENCE:0\n#EXTINF:1,\nfile://${join(dir, "valid.mp3")}\n#EXT-X-ENDLIST\n`,
    );
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=1",
      "-c:a",
      "libmp3lame",
      join(dir, "valid.mp3"),
    ]);
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=1",
      "-c:a",
      "aac",
      join(dir, "audio.m4a"),
    ]);
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=size=32x32:duration=1",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=1",
      "-c:v",
      "mpeg4",
      "-c:a",
      "aac",
      "-shortest",
      join(dir, "video.mp4"),
    ]);
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=size=32x32:duration=1",
      "-c:v",
      "mpeg4",
      join(dir, "silent.mp4"),
    ]);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  function respond(file: string, mime: string) {
    vi.mocked(fetchBounded).mockResolvedValueOnce({
      bytes: readFileSync(join(dir, file)),
      mime,
    } as Awaited<ReturnType<typeof fetchBounded>>);
  }
  it("labels actual MP3 and MPEG-4 audio from their verified containers", async () => {
    respond("valid.mp3", "audio/mpeg");
    const mp3 = await downloadSubstackAudio({
      url: "https://example.substack.com/p/post",
      asset: asset("audio"),
      outputDir: join(dir, "out-mp3"),
    });
    expect(mp3.mime).toBe("audio/mpeg");
    expect(mp3.path).toMatch(/\.mp3$/);
    respond("audio.m4a", "audio/mp4");
    const m4a = await downloadSubstackAudio({
      url: "https://example.substack.com/p/post",
      asset: asset("audio"),
      outputDir: join(dir, "out-m4a"),
    });
    expect(m4a.mime).toBe("audio/mp4");
    expect(m4a.path).toMatch(/\.m4a$/);
  });
  it("rejects audio-only MPEG-4 as video and accepts real video", async () => {
    respond("audio.m4a", "video/mp4");
    await expect(
      downloadSubstackVideo({
        url: "https://example.substack.com/p/post",
        asset: asset("video"),
        outputDir: join(dir, "out-bad"),
      }),
    ).rejects.toThrow();
    respond("video.mp4", "video/mp4");
    await expect(
      downloadSubstackVideo({
        url: "https://example.substack.com/p/post",
        asset: asset("video"),
        outputDir: join(dir, "out-good"),
      }),
    ).resolves.toMatchObject({ mime: "video/mp4" });
  });
  it("acquires a root Note video only from its selected upload identity", async () => {
    const noteAsset = {
      ...asset("video"),
      source: { id: `video:note:385269895:${upload}`, owner: "root" as const },
    };
    respond("video.mp4", "video/mp4");
    await expect(
      downloadSubstackVideo({
        url: "https://substack.com/@theblueprintai/note/c-385269895",
        asset: noteAsset,
        outputDir: join(dir, "out-note-video"),
      }),
    ).resolves.toMatchObject({ mime: "video/mp4" });
    vi.mocked(fetchBounded).mockClear();
    await expect(
      downloadSubstackVideo({
        url: "https://substack.com/@theblueprintai/note/c-999",
        asset: noteAsset,
        outputDir: join(dir, "out-wrong-note"),
      }),
    ).rejects.toThrow(/identity/i);
    expect(fetchBounded).not.toHaveBeenCalled();
  });
  it("rejects a video stream mislabeled as an audio attachment", async () => {
    respond("video.mp4", "audio/mp4");
    await expect(
      downloadSubstackAudio({
        url: "https://example.substack.com/p/post",
        asset: asset("audio"),
        outputDir: join(dir, "out-mislabeled"),
      }),
    ).rejects.toThrow();
  });
  it("keeps a valid silent MP4 downloadable while reporting no audio", async () => {
    respond("silent.mp4", "video/mp4");
    await expect(
      downloadSubstackVideo({
        url: "https://example.substack.com/p/post",
        asset: asset("video"),
        outputDir: join(dir, "out-silent"),
      }),
    ).resolves.toMatchObject({ mime: "video/mp4" });
  });
  it("rejects a real HLS playlist with a local-file child", async () => {
    respond("local.m3u8", "application/octet-stream");
    await expect(
      downloadSubstackAudio({
        url: "https://example.substack.com/p/post",
        asset: asset("audio"),
        outputDir: join(dir, "out-playlist"),
      }),
    ).rejects.toThrow(/signature or MIME/i);
  });
});

describe("provider identity binding", () => {
  const article = (canonical_url: string) =>
    `<script id="preloads-json">${JSON.stringify({ post: { id: 123, title: "A", body_html: "<p>Body</p>", canonical_url, audience: "everyone", is_published: true } })}</script>`;
  it("accepts the requested article", () => {
    expect(
      parseSubstackPage(
        article("https://example.substack.com/p/expected"),
        "https://example.substack.com/p/expected",
      ),
    ).toMatchObject({ objectId: "123", platform: "substack" });
  });
  it("rejects a different article on the same publication", () => {
    expect(() =>
      parseSubstackPage(
        article("https://example.substack.com/p/other"),
        "https://example.substack.com/p/expected",
      ),
    ).toThrow();
  });
  it("rejects a different publication", () => {
    expect(() =>
      parseSubstackPage(
        article("https://other.substack.com/p/expected"),
        "https://example.substack.com/p/expected",
      ),
    ).toThrow();
  });
});

describe("public Note and podcast assets", () => {
  it("retains only a root Note video attachment bound to its comment and upload", () => {
    const uploadId = "3d098aa4-a4d7-4356-a598-abf6f40945e2";
    const note = "https://substack.com/@theblueprintai/note/c-385269895";
    const comment = {
      id: 385269895,
      handle: "theblueprintai",
      user_id: 549755926,
      body: "A public video Note",
      ancestor_path: "",
      attachments: [
        {
          id: "cfb4a284-bb28-4efa-b9f6-97ef0d0bddff",
          comment_id: 385269895,
          type: "video",
          media_upload_id: uploadId,
          mediaUpload: {
            id: uploadId,
            user_id: 549755926,
            post_id: null,
            media_type: "video",
            state: "transcoded",
            duration: 29.6,
            width: 720,
            height: 1280,
          },
        },
      ],
    };
    const html = (value: unknown) =>
      `<script id="preloads-json">${JSON.stringify({ feedData: { feedItem: { type: "comment", comment: value } } })}</script>`;
    expect(parseSubstackPage(html(comment), note).assets).toContainEqual(
      expect.objectContaining({
        kind: "video",
        source: { id: `video:note:385269895:${uploadId}`, owner: "root" },
        actions: ["download"],
      }),
    );
    expect(
      parseSubstackPage(
        html({
          ...comment,
          attachments: [{ ...comment.attachments[0], comment_id: 999 }],
        }),
        note,
      ).assets,
    ).toHaveLength(0);
  });
  it("retains only the exact Note root and public image attachment", () => {
    const comment = {
      id: 42,
      handle: "writer",
      body: "A short note",
      name: "Writer",
      date: "2026-11-11T00:00:00Z",
      ancestor_path: "",
      children_count: 3,
      attachments: [
        {
          id: "img-1",
          type: "image",
          imageUrl:
            "https://substack-post-media.s3.amazonaws.com/public/images/photo.png",
          imageWidth: 640,
          imageHeight: 480,
        },
      ],
    };
    const html = `<script id="preloads-json">${JSON.stringify({ feedData: { feedItem: { type: "comment", comment } } })}</script>`;
    const result = parseSubstackPage(
      html,
      "https://substack.com/@writer/note/c-42",
    );
    expect(result).toMatchObject({
      objectId: "42",
      description: "A short note",
      counts: { comments: 3 },
      assets: [{ kind: "image", source: { id: "img-1", owner: "root" } }],
    });
    expect(() =>
      parseSubstackPage(html, "https://substack.com/@other/note/c-42"),
    ).toThrow();
  });
  it("exposes a podcast only when upload and post identities agree", () => {
    const id = "4778846d-d0c9-49a1-9785-dfba2bd44e62";
    const post = {
      id: 123,
      title: "Podcast",
      body_html: "<p>Episode notes</p>",
      canonical_url: "https://example.substack.com/p/episode",
      audience: "everyone",
      is_published: true,
      podcastUpload: { id, post_id: 123, duration: 12 },
      podcast_url: `https://api.substack.com/api/v1/audio/upload/${id}/src`,
    };
    const html = (value: unknown) =>
      `<script id="preloads-json">${JSON.stringify({ post: value })}</script>`;
    expect(
      parseSubstackPage(html(post), post.canonical_url).assets,
    ).toContainEqual(
      expect.objectContaining({
        kind: "audio",
        mime: null,
        source: { id: `audio:123:${id}`, owner: "root" },
        actions: ["download"],
      }),
    );
    expect(
      parseSubstackPage(
        html({
          ...post,
          podcastUpload: { ...post.podcastUpload, post_id: 999 },
        }),
        post.canonical_url,
      ).assets,
    ).toHaveLength(0);
  });
  it("offers only a post-bound, explicitly public paid preview audio", async () => {
    const id = "225045e8-2db5-4add-9e42-b2ab091bc740";
    const canonical = "https://www.lennysnewsletter.com/p/preview-episode";
    const post = {
      id: 219474705,
      title: "Preview episode",
      canonical_url: canonical,
      audience: "only_paid",
      is_published: true,
      body_html: "<p>Restricted body must not appear</p>",
      truncated_body_text: "Public teaser",
      podcast_url: `https://api.substack.com/api/v1/audio/upload/${id}/src`,
      podcastUpload: {
        id,
        post_id: 219474705,
        is_free_preview: true,
        transcription: {
          status: "transcribed",
          media_upload_id: "6fdecf10-1868-4637-82bf-70d2bb7a20b3",
        },
      },
      videoUpload: {
        id: "0a4a2154-16c9-47e5-9c64-10464632242e",
        post_id: 219474705,
        media_type: "video",
        state: "transcoded",
      },
    };
    const html = (value: unknown) =>
      `<script id="preloads-json">${JSON.stringify({ post: value, pub: { custom_domain: "www.lennysnewsletter.com", subdomain: "lenny" } })}</script>`;
    const result = parseSubstackPage(html(post), canonical);
    expect(result.description).toBe("Public teaser");
    expect(JSON.stringify(result)).not.toContain(
      "Restricted body must not appear",
    );
    expect(result.assets.filter((asset) => asset.kind !== "image")).toEqual([
      expect.objectContaining({
        kind: "audio",
        source: { id: `audio:219474705:${id}`, owner: "root" },
        alt: "Public podcast preview audio",
        actions: ["download"],
      }),
    ]);
    for (const changed of [
      { podcastUpload: { ...post.podcastUpload, is_free_preview: false } },
      { podcastUpload: { ...post.podcastUpload, is_free_preview: undefined } },
      { podcastUpload: { ...post.podcastUpload, post_id: 999 } },
      {
        podcast_url: `https://api.substack.com/api/v1/audio/upload/0a4a2154-16c9-47e5-9c64-10464632242e/src`,
      },
    ]) {
      expect(
        parseSubstackPage(
          html({ ...post, ...changed }),
          canonical,
        ).assets.filter((asset) => asset.kind !== "image"),
      ).toEqual([]);
    }
    vi.mocked(fetchBounded).mockResolvedValueOnce({
      bytes: Buffer.from(html(post)),
      mime: "text/html",
      url: canonical,
    });
    const extracted = await extractSubstack({ url: canonical });
    expect(
      extracted.assets.find((asset) => asset.kind === "audio")?.captions,
    ).toBeUndefined();
    expect(fetchBounded).toHaveBeenCalledTimes(1);
  });
  it("exposes a selected public native video from its upload identity", () => {
    const id = "0a4a2154-16c9-47e5-9c64-10464632242e";
    const post = {
      id: 123,
      title: "Video",
      body_html: "<p>Video notes</p>",
      canonical_url: "https://example.substack.com/p/video",
      audience: "everyone",
      is_published: true,
      videoUpload: {
        id,
        post_id: 123,
        duration: 30,
        media_type: "video",
        state: "transcoded",
      },
    };
    const html = `<script id="preloads-json">${JSON.stringify({ post })}</script>`;
    expect(parseSubstackPage(html, post.canonical_url).assets).toContainEqual(
      expect.objectContaining({
        kind: "video",
        source: { id: `video:123:${id}`, owner: "root" },
      }),
    );
  });
  it("keeps a YouTube iframe as a link alongside the native video asset", () => {
    const uploadId = "0a4a2154-16c9-47e5-9c64-10464632242e";
    const canonical = "https://www.lennysnewsletter.com/p/public-video";
    const post = {
      id: 123,
      title: "Video",
      body_html:
        '<p>Text</p><iframe src="https://www.youtube-nocookie.com/embed/wdyOjcCj2hw?rel=0"></iframe>',
      canonical_url: canonical,
      audience: "everyone",
      is_published: true,
      videoUpload: {
        id: uploadId,
        post_id: 123,
        media_type: "video",
        state: "transcoded",
      },
    };
    const html = `<script id="preloads-json">${JSON.stringify({ pub: { custom_domain: "www.lennysnewsletter.com", subdomain: "lenny" }, post })}</script>`;
    const result = parseSubstackPage(html, canonical);
    expect(
      result.assets.filter((asset) => asset.kind === "video"),
    ).toHaveLength(1);
    expect(result.links).toContainEqual(
      expect.objectContaining({
        url: "https://www.youtube-nocookie.com/embed/wdyOjcCj2hw?rel=0",
      }),
    );
  });
});

describe("public article preload", () => {
  const page = (post: Record<string, unknown>) =>
    `<script type="application/json" id="preloads-json">${JSON.stringify({ post })}</script>`;
  const post = {
    id: 123,
    title: "A public post",
    body_html: "<p>Public body</p>",
    canonical_url: "https://example.substack.com/p/hello-world",
    audience: "everyone",
    is_published: true,
    publishedBylines: [{ name: "Writer" }],
    comment_count: 2,
  };
  it("retains article text and metadata", () => {
    expect(parsePublicArticle(page(post))).toMatchObject({
      id: "123",
      title: "A public post",
      bodyHtml: "<p>Public body</p>",
      author: "Writer",
      commentCount: 2,
    });
  });
  it.each([
    { audience: "only_paid" },
    { is_published: false },
    { free_unlock_required: true },
    { canonical_url: "http://127.0.0.1/private" },
  ])("rejects inaccessible or unsafe data %j", (change) => {
    expect(() => parsePublicArticle(page({ ...post, ...change }))).toThrow();
  });
  it.each(["only_subscribers", "only_paid"])(
    "keeps public %s preview metadata without exposing restricted body or media",
    (audience) => {
      const restricted = {
        ...post,
        audience,
        free_unlock_required: audience === "only_subscribers",
        title: "Restricted preview",
        body_html: "<p>FULL RESTRICTED BODY MUST NOT APPEAR</p>",
        truncated_body_text: "Public preview excerpt.",
        cover_image:
          "https://substack-post-media.s3.amazonaws.com/public/images/cover.png",
        podcastUpload: {
          id: "4778846d-d0c9-49a1-9785-dfba2bd44e62",
          post_id: 123,
          media_type: "audio",
          state: "transcoded",
        },
        podcast_url:
          "https://api.substack.com/api/v1/audio/upload/4778846d-d0c9-49a1-9785-dfba2bd44e62/src",
      };
      const result = parseSubstackPage(page(restricted), post.canonical_url);
      expect(result).toMatchObject({
        title: "Restricted preview",
        description: "Public preview excerpt.",
        author: { name: "Writer" },
      });
      expect(result.description).not.toContain("FULL RESTRICTED BODY");
      expect(result.assets.map((a) => a.kind)).toEqual(["image"]);
      expect(result.diagnostics.warnings.join(" ")).toMatch(
        /restricted|preview|subscriber|paid/i,
      );
    },
  );
});
