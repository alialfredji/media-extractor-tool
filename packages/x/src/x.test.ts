import { describe, it, expect } from "vitest";
import { identifyXUrl } from "./identify";
import { normalizeX, detail } from "./parse";
import { validateXUrl } from "./network";
import { selectedVariant } from "./media";
import { parseVtt } from "./captions";
const url = "https://x.com/test/status/123";
const payload = {
  tweet: {
    id: "123",
    text: "Full post",
    author: { id: "456", name: "Author", screen_name: "test" },
    replies: 15,
    media: {
      all: [
        {
          id: "a",
          type: "photo",
          url: "https://pbs.twimg.com/media/a.jpg",
          width: 100,
          height: 200,
        },
        {
          id: "b",
          type: "video",
          url: "https://video.twimg.com/ext_tw_video/b/vid/720x1280/b.mp4",
          variants: [
            {
              url: "https://video.twimg.com/ext_tw_video/b/vid/320x480/b.mp4",
              bitrate: 1,
            },
            {
              url: "https://video.twimg.com/ext_tw_video/b/vid/720x1280/b.mp4",
              bitrate: 2,
            },
          ],
        },
      ],
    },
    quote: {
      id: "789",
      text: "Quote",
      media: {
        all: [
          {
            id: "c",
            type: "gif",
            url: "https://video.twimg.com/tweet_video/c.mp4",
          },
        ],
      },
    },
  },
};
describe("X public boundary", () => {
  it("accepts source cards represented by a string", () => {
    const r = normalizeX(
      url,
      {
        tweet: { id: "123", text: "Text", twitter_card: "summary_large_image" },
      },
      "fixture",
    );
    expect(r.rich?.card).toEqual({ value: "summary_large_image" });
  });
  it("parses genuine caption times and rejects text without cues", () => {
    expect(parseVtt("WEBVTT\n\n00:01.000 --> 00:03.500\nHello\n\n")).toEqual([
      { start: 1, duration: 2.5, text: "Hello" },
    ]);
    expect(() => parseVtt("Post text is not captions")).toThrow();
  });
  it.each([
    "https://twitter.com/test/statuses/123",
    "https://mobile.twitter.com/test/status/123",
    "https://fixupx.com/test/status/123",
    "https://x.com/i/web/status/123",
  ])("normalizes %s", (u) => expect(identifyXUrl(u).objectId).toBe("123"));
  it.each([
    "https://x.com.evil.test/a",
    "https://user:pass@x.com/test/status/123",
    "https://x.com:8443/test/status/123",
    "file:///test",
    "https://127.0.0.1/test",
  ])("rejects %s", (u) => expect(() => identifyXUrl(u)).toThrow());
  it("recognizes unsupported paths without fetching", () => {
    expect(identifyXUrl("https://x.com/i/article/123").family).toBe(
      "unsupported",
    );
    expect(identifyXUrl(url + "/evil").family).toBe("unsupported");
  });
  it("keeps snowflakes as strings and selection separately", () => {
    const i = identifyXUrl(
      "https://x.com/test/status/2097758520313544818/video/2?s=20",
    );
    expect(i.objectId).toBe("2097758520313544818");
    expect(i.selection).toEqual({ kind: "video", position: 2 });
  });
  it("keeps mixed order, originals, quote ownership and variants", () => {
    const r = normalizeX(url, payload, "fixture");
    expect(r.assets.map((a) => a.kind)).toEqual(["image", "video", "video"]);
    expect(r.assets[0].url).toContain("name=orig");
    expect(r.assets[2].source).toEqual({
      id: "c",
      owner: "related",
      objectId: "789",
    });
    expect(r.assets[2].subtype).toBe("animated_gif");
    expect(r.replies?.captured).toBe(0);
    expect(r.replies?.reported).toBe(15);
    expect(r.author.channelId).toBeNull();
    expect(selectedVariant(r.assets[1], "480p").width).toBe(320);
    expect(selectedVariant(r.assets[1], "best").width).toBe(720);
  });
  it("rejects mismatched identity and unsafe derived media", () => {
    expect(() => normalizeX(url, { tweet: { id: "999" } }, "fixture")).toThrow(
      /identity/,
    );
    const p = structuredClone(payload);
    p.tweet.media.all[0].url = "https://127.0.0.1/a.jpg";
    expect(normalizeX(url, p, "fixture").assets[0].url).toBeNull();
    expect(() =>
      validateXUrl("https://video.twimg.com.evil.test/a", "video"),
    ).toThrow();
  });
  it("does not assign an unidentified quote to root", () => {
    const r = normalizeX(
      url,
      {
        tweet: {
          id: "123",
          text: "Root",
          quote: { text: "Private", media: payload.tweet.media },
        },
      },
      "fixture",
    );
    expect(r.assets).toHaveLength(0);
    expect(r.relatedItems?.[0].state).toBe("unavailable");
  });
  it("preserves article blocks and original owned cover bytes", () => {
    const r = normalizeX(
      url,
      {
        tweet: {
          id: "123",
          article: {
            id: "789",
            title: "Article",
            content: { blocks: [{ text: "Paragraph" }] },
            cover_media: {
              media_id: "cover",
              media_info: {
                original_img_url: "https://pbs.twimg.com/media/cover.jpg",
              },
            },
          },
        },
      },
      "fixture",
    );
    expect(r.relatedItems?.[0].text).toBe("Paragraph");
    expect(r.assets[0].source?.objectId).toBe("789");
  });
  it("redacts and bounds source evidence", () => {
    expect(
      detail({
        token: "secret",
        url: "https://a.test/x?token=secret",
        nested: { password: "secret" },
      }),
    ).toEqual({ url: "https://a.test/x", nested: {} });
    expect(
      JSON.stringify(detail({ text: "a".repeat(10000) })).length,
    ).toBeLessThan(4100);
  });
  it.each([
    { text: "a".repeat(100001) },
    {
      content: {
        blocks: Array.from({ length: 1001 }, () => ({ text: "Block" })),
      },
    },
  ])("labels bounded article text as partial", (article) => {
    const r = normalizeX(
      url,
      { tweet: { id: "123", article: { id: "789", ...article } } },
      "fixture",
    );
    expect(r.relatedItems?.[0].state).toBe("partial");
    expect(r.relatedItems?.[0].reason).toMatch(/truncated/);
    expect(r.relatedItems?.[0].text!.length).toBeLessThanOrEqual(100000);
  });
});
