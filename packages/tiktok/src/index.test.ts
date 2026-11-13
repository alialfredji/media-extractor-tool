import { describe, it, expect, vi, beforeEach } from "vitest";
import { fetchBounded } from "@extractor/transport";
import { extractTikTok, identifyTikTokUrl, itemAssets } from "./index";
import { validateHost } from "./network";
import { findItem, parseVtt, providerExport } from "./parsers";

vi.mock("@extractor/transport", () => ({ fetchBounded: vi.fn() }));
const id = "7672082875675675926";
const url = `https://www.tiktok.com/@creator/video/${id}`;
beforeEach(() => vi.resetAllMocks());
describe("TikTok trust boundaries and normalization", () => {
  it("accepts exact post/embed/share/player/short routes and strips tracking", () => {
    for (const path of [
      `/@creator/video/${id}`,
      `/@creator/photo/${id}`,
      `/share/photo/${id}`,
      `/embed/v2/${id}`,
      `/player/v1/${id}`,
    ])
      expect(
        identifyTikTokUrl(`https://www.tiktok.com${path}?token=private`)
          .objectId,
      ).toBe(id);
    expect(identifyTikTokUrl("https://vm.tiktok.com/ABC/").short).toBe(true);
    expect(identifyTikTokUrl(url + "?tracking=secret").canonicalUrl).toBe(url);
  });
  it("rejects unsafe identities and derived destinations", () => {
    for (const s of [
      url.replace("https:", "http:"),
      url.replace("www.tiktok.com", "www.tiktok.com.evil.test"),
      url.replace("https://", "https://u:p@"),
      url + "/sibling",
      "https://127.0.0.1/@a/video/" + id,
      "https://www.tiktok.com:444/@a/video/" + id,
    ])
      expect(() => identifyTikTokUrl(s)).toThrow();
    for (const s of [
      "https://localhost/image",
      "https://tiktokcdn.com.evil.test/a",
      "http://p.tiktokcdn.com/a",
    ])
      expect(() => validateHost(s, "media")).toThrow();
  });
  it("keeps ordered photo identities stable when slides move and separates covers", () => {
    const a = {
      imageURL: { urlList: ["https://p.tiktokcdn.com/a?sig=1"] },
      imageWidth: 100,
      imageHeight: 200,
    };
    const b = { imageURL: { urlList: ["https://p.tiktokcdn.com/b?sig=1"] } };
    const assets = itemAssets(
      {
        imagePost: { images: [a, b] },
        video: {
          cover: "https://p.tiktokcdn.com/cover",
          playAddr: "https://p.tiktokcdn.com/video",
        },
      },
      id,
    );
    const reversed = itemAssets({ imagePost: { images: [b, a] } }, id);
    expect(assets.map((a) => a.kind)).toEqual(["image", "image", "thumbnail"]);
    expect(assets[0].source?.id).toBe(reversed[1].source?.id);
    expect(assets[0].source?.id).not.toBe(assets[1].source?.id);
  });
  it("preserves counts including zero without inventing absent values", async () => {
    const item = {
      id,
      desc: "caption",
      author: { uniqueId: "creator", id: "123", verified: true },
      video: { id, playAddr: "https://v.tiktokcdn.com/video", duration: 10 },
      stats: { diggCount: 0, playCount: "10", collectCount: "3" },
    };
    vi.mocked(fetchBounded).mockResolvedValue({
      url,
      bytes: Buffer.from(
        `<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__">${JSON.stringify({ item })}</script>`,
      ),
      mime: "text/html",
    });
    const r = await extractTikTok({ url });
    expect(vi.mocked(fetchBounded).mock.calls[0][0]).toBe(
      `https://www.tiktok.com/@i/video/${id}`,
    );
    expect(r.counts).toEqual({
      likes: 0,
      views: 10,
      comments: null,
      shares: null,
      saves: 3,
      approximate: false,
    });
    expect(r.author.handle).toBe("creator");
    expect(r.comments?.fetched).toBe(0);
    expect(r.comments?.state).toBe("unavailable");
  });
  it("does not pick another post when selected identity is absent", () => {
    expect(
      findItem(
        `<script id="SIGI_STATE">${JSON.stringify({ id: "123", video: {}, desc: "other" })}</script>`,
        id,
      ),
    ).toBeNull();
  });
  it("retains real timing and rejects invalid caption intervals", () => {
    expect(parseVtt("WEBVTT\n\n00:01.000 --> 00:03.500\nHello\n\n")).toEqual([
      { start: 1, duration: 2.5, text: "Hello" },
    ]);
    expect(() => parseVtt("00:03.000 --> 00:01.000\nBad")).toThrow();
    expect(() => parseVtt("untimed text")).toThrow();
  });
  it("removes credentials and signed URLs even in arbitrary string fields", () => {
    const out = providerExport({
      secUid: "private",
      playAddr: "https://example.test/?secret=abc",
      caption: "hello https://example.test/?token=xyz",
      array: Array(101).fill("x"),
    });
    expect(JSON.stringify(out)).not.toMatch(/private|secret=abc|token=xyz/);
    expect(out.omissions).toBe(true);
  });
  it("propagates cancellation instead of trying fallbacks", async () => {
    const controller = new AbortController();
    controller.abort();
    vi.mocked(fetchBounded).mockRejectedValue(new Error("aborted"));
    await expect(
      extractTikTok({ url }, { signal: controller.signal }),
    ).rejects.toThrow();
    expect(fetchBounded).toHaveBeenCalledTimes(1);
  });
});
