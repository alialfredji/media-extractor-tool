import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fetchBounded } from "@extractor/transport";
import {
  identifySubstackUrl,
  parsePublicArticle,
  parseSubstackPage,
  validateSubstackAudioUrl,
  validateSubstackVideoUrl,
  validateSubstackImageUrl,
  downloadSubstackVideo,
  downloadSubstackAudio,
} from "./index";

vi.mock("@extractor/transport", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@extractor/transport")>()),
  fetchBounded: vi.fn(),
}));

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
});
