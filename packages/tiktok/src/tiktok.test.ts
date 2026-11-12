import { describe, expect, it } from "vitest";
import {
  identifyTikTokUrl,
  parseTikTokOEmbed,
  parseTikTokPage,
  parseTimedCaptions,
  validateTikTokHost,
} from "./index";

describe("TikTok URL boundary", () => {
  it("identifies a public video and removes tracking", () => {
    expect(
      identifyTikTokUrl(
        "https://www.tiktok.com/@maker/video/6718335390845095173?utm_source=share",
      ),
    ).toEqual({
      objectId: "6718335390845095173",
      kind: "video",
      canonicalUrl: "https://www.tiktok.com/@maker/video/6718335390845095173",
    });
  });
  it("rejects credentials, non-HTTPS, unexpected paths and hosts", () => {
    for (const value of [
      "http://www.tiktok.com/@maker/video/6718335390845095173",
      "https://user:pass@www.tiktok.com/@maker/video/6718335390845095173",
      "https://tiktok.com.evil.test/@maker/video/6718335390845095173",
      "https://www.tiktok.com/@maker/live/6718335390845095173",
      "https://www.tiktok.com/@maker/video/6718335390845095173/extra",
    ])
      expect(() => identifyTikTokUrl(value)).toThrow();
  });
  it("rejects private or unexpected derived destinations", () => {
    for (const value of [
      "https://127.0.0.1/a",
      "https://evil.test/a",
      "http://p16-sign.tiktokcdn.com/a",
    ])
      expect(() => validateTikTokHost(value, "media")).toThrow();
  });
  it("never treats a TikTok page as media", () => {
    expect(() =>
      validateTikTokHost(
        "https://www.tiktok.com/@maker/video/6718335390845095173",
        "media",
      ),
    ).toThrow();
  });
  it("bounds page and media paths independently of permitted hosts", () => {
    expect(() =>
      validateTikTokHost("https://www.tiktok.com/live", "page"),
    ).toThrow();
    expect(() =>
      validateTikTokHost("https://www.tiktok.com/oembed/other", "page"),
    ).toThrow();
    expect(() =>
      validateTikTokHost("https://p16-common-sign.tiktokcdn-eu.com/", "media"),
    ).toThrow();
    expect(
      validateTikTokHost("https://www.tiktok.com/oembed?url=post", "page")
        .pathname,
    ).toBe("/oembed");
  });
  it("allows the observed signed TikTok media host", () => {
    expect(
      validateTikTokHost(
        "https://v16-webapp-prime.tiktok.com/video/example",
        "media",
      ).hostname,
    ).toBe("v16-webapp-prime.tiktok.com");
  });
  it("accepts only an exact supported shortlink shape", () => {
    expect(
      identifyTikTokUrl("https://vm.tiktok.com/ZMexample1/").canonicalUrl,
    ).toBe("https://vm.tiktok.com/ZMexample1/");
    expect(() =>
      identifyTikTokUrl("https://vm.tiktok.com/evil/path"),
    ).toThrow();
  });
});

it("normalizes public embedded video with source identity and honest missing captions", () => {
  const item = {
    id: "6718335390845095173",
    desc: "Example",
    createTime: "1700000000",
    author: { nickname: "Maker", uniqueId: "maker" },
    stats: { playCount: 20, diggCount: 0 },
    video: {
      duration: 10,
      width: 480,
      height: 800,
      playAddr: "https://v16-webapp-prime.tiktok.com/video/a",
      cover: "https://p16-common-sign.tiktokcdn-eu.com/a.jpg",
      subtitleInfos: [],
    },
  };
  const html = `<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({ __DEFAULT_SCOPE__: { "webapp.video-detail": { statusCode: 0, itemInfo: { itemStruct: item } } } })}</script>`;
  const result = parseTikTokPage(
    html,
    "https://www.tiktok.com/@maker/video/6718335390845095173",
  );
  expect(result.platform).toBe("tiktok");
  expect(result.counts).toMatchObject({ views: 20, likes: 0, comments: null });
  expect(result.assets.map((a) => [a.kind, a.source?.id])).toEqual([
    ["video", item.id],
    ["thumbnail", item.id],
  ]);
  expect(result.assets[0].captions?.state).toBe("unavailable");
  expect(result.assets[0].mime).toBeNull();
  expect(() =>
    parseTikTokPage(
      html,
      "https://www.tiktok.com/@maker/video/6718335390845095174",
    ),
  ).toThrow();
});

it.each([null, "", " ", undefined, "invalid", -1, "999999999999999999999999"])(
  "does not turn invalid provider createTime %s into a publication date",
  (createTime) => {
    const id = "6718335390845095173";
    const item = { id, desc: "Example", createTime, video: { duration: 2 } };
    const html = `<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({ __DEFAULT_SCOPE__: { "webapp.video-detail": { statusCode: 0, itemInfo: { itemStruct: item } } } })}</script>`;
    expect(
      parseTikTokPage(html, `https://www.tiktok.com/@maker/video/${id}`)
        .publishedAt,
    ).toBeNull();
  },
);

it("keeps genuine subtitle cue times", () => {
  expect(
    parseTimedCaptions(
      "WEBVTT\n\n00:00:01.250 --> 00:00:02.500\nHello\n\n00:00:03.000 --> 00:00:04.000\nWorld",
      "text/vtt",
    ),
  ).toEqual([
    { start: 1.25, duration: 1.25, text: "Hello" },
    { start: 3, duration: 1, text: "World" },
  ]);
});

it("keeps photo originals and thumbnails in source order", () => {
  const id = "7479037796326362385";
  const image = (n: number) => ({
    imageURL: {
      urlList: [`https://p16-common-sign.tiktokcdn-eu.com/original-${n}.jpg`],
    },
    displayImage: {
      urlList: [`https://p16-common-sign.tiktokcdn-eu.com/thumb-${n}.jpg`],
    },
    width: 800,
    height: 1200,
  });
  const item = {
    id,
    desc: "Two photos",
    author: { uniqueId: "maker" },
    imagePost: { images: [image(1), image(2)] },
  };
  const html = `<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({ __DEFAULT_SCOPE__: { "webapp.video-detail": { statusCode: 0, itemInfo: { itemStruct: item } } } })}</script>`;
  const result = parseTikTokPage(
    html,
    `https://www.tiktok.com/@maker/photo/${id}`,
  );
  expect(result.assets.map((x) => [x.kind, x.source?.id])).toEqual([
    ["image", `${id}:0`],
    ["thumbnail", `${id}:0`],
    ["image", `${id}:1`],
    ["thumbnail", `${id}:1`],
  ]);
  expect(result.assets[0].url).toContain("original-1");
  expect(result.assets[1].url).toContain("thumb-1");
});

it("uses a matching oEmbed record only as partial metadata", () => {
  const url = "https://www.tiktok.com/@maker/video/6718335390845095173";
  const data = {
    embed_product_id: "6718335390845095173",
    title: "Example",
    author_name: "Maker",
    thumbnail_url: "https://p16-common-sign.tiktokcdn-eu.com/cover.jpg",
  };
  const result = parseTikTokOEmbed(data, url);
  expect(result.assets.map((x) => x.kind)).toEqual(["thumbnail"]);
  expect(result.diagnostics.partialFailures).toContain(
    "Public embedded post state unavailable; oEmbed supplies limited metadata only.",
  );
  expect(() =>
    parseTikTokOEmbed(
      { ...data, embed_product_id: "6718335390845095174" },
      url,
    ),
  ).toThrow();
});
