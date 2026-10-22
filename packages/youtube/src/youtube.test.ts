import { describe, expect, it, vi, beforeEach } from "vitest";
import { extractionSchema } from "@extractor/contracts";
import {
  parseCaptions,
  inlineJson,
  chapters,
  sanitizeProvider,
} from "./parsers";
import { identifyYouTubeUrl, extractYoutube } from "./index";
import { downloadArgs } from "./video";
import { isPublicAddress, validateHost, safeFetch } from "./network";

vi.mock("./network", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./network")>()),
  safeFetch: vi.fn(),
}));
const fetchMock = vi.mocked(safeFetch);
const id = "jNQXAC9IVRw";
const url = `https://www.youtube.com/watch?v=${id}`;
const player = {
  videoDetails: {
    videoId: id,
    title: "Useful video",
    author: "Example creator",
    channelId: "UCexample",
    shortDescription: "0:00 Start\n1:20 Useful part",
    lengthSeconds: "123",
    viewCount: "4567",
    thumbnail: {
      thumbnails: [
        {
          url: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
          width: 480,
          height: 360,
        },
      ],
    },
  },
  microformat: {
    playerMicroformatRenderer: { publishDate: "2026-09-01", likeCount: "0" },
  },
  captions: {
    playerCaptionsTracklistRenderer: {
      captionTracks: [
        {
          baseUrl: `https://www.youtube.com/api/timedtext?v=${id}`,
          languageCode: "en",
          name: { simpleText: "English" },
        },
      ],
    },
  },
};
const response = (data: unknown) => ({
  bytes: Buffer.from(typeof data === "string" ? data : JSON.stringify(data)),
  mime: "text/html",
  url,
});
beforeEach(() => {
  fetchMock.mockReset();
});

describe("identity and destination boundaries", () => {
  it("canonicalizes tracking and preserves Shorts kind", () => {
    expect(identifyYouTubeUrl(`https://youtu.be/${id}?si=tracking`)).toEqual({
      objectId: id,
      kind: "video",
      canonicalUrl: url,
    });
    expect(identifyYouTubeUrl(`https://www.youtube.com/shorts/${id}`)).toEqual({
      objectId: id,
      kind: "short",
      canonicalUrl: `https://www.youtube.com/shorts/${id}`,
    });
  });
  it.each([
    "http://youtube.com/watch?v=jNQXAC9IVRw",
    "https://youtube.com@127.0.0.1/watch?v=jNQXAC9IVRw",
    "https://www.youtube.com:123/watch?v=jNQXAC9IVRw",
    "https://evil.youtube.com/watch?v=jNQXAC9IVRw",
    "https://youtube.com/watch?v=../../etc",
    "https://youtube.com/playlist?list=123",
    "https://youtube.com/watch?v=short",
  ])("rejects unsafe or unsupported input %s", (value) =>
    expect(() => identifyYouTubeUrl(value)).toThrow(),
  );
  it("blocks media host lookalikes, private and transition addresses", () => {
    expect(() =>
      validateHost("https://yt3.ggpht.com.evil.test/one", "image"),
    ).toThrow();
    expect(() =>
      validateHost("https://www.youtube.com/api/timedtext", "image"),
    ).toThrow();
    for (const ip of [
      "127.0.0.1",
      "10.0.0.1",
      "169.254.169.254",
      "192.168.1.1",
      "100.64.0.1",
      "::1",
      "::ffff:127.0.0.1",
      "fc00::1",
      "2001:db8::1",
      "2002:7f00:1::",
    ])
      expect(isPublicAddress(ip), ip).toBe(false);
    expect(isPublicAddress("8.8.8.8")).toBe(true);
    expect(isPublicAddress("2606:4700:4700::1111")).toBe(true);
  });
});
describe("provider parsers", () => {
  it("normalizes encoded caption punctuation, controls and spacing without losing Unicode", () => {
    const segments = parseCaptions(
      '<transcript><text start="0" dur="2">François &amp;#39;你好&amp;#39; &amp;amp; déjà\n vu</text></transcript>',
    );
    expect(segments[0].text).toBe("François '你好' & déjà vu");
    expect(
      parseCaptions(
        JSON.stringify({
          events: [
            {
              tStartMs: 0,
              dDurationMs: 1000,
              segs: [
                {
                  utf8: "It&#39;s\u0000  café &quot;today&quot; &amp; tomorrow",
                },
              ],
            },
          ],
        }),
      )[0].text,
    ).toBe('It\'s café "today" & tomorrow');
    expect(
      parseCaptions(
        '<timedtext><body><p t="0" d="1000"><s>Hello </s><s> world</s></p></body></timedtext>',
      )[0].text,
    ).toBe("Hello world");
  });
  it("removes overlapping rolling automatic prefixes but preserves separate repeated speech", () => {
    const data = JSON.stringify({
      events: [
        { tStartMs: 0, dDurationMs: 2000, segs: [{ utf8: "Hello everyone" }] },
        {
          tStartMs: 1000,
          dDurationMs: 2000,
          segs: [{ utf8: "Hello everyone welcome" }],
        },
        {
          tStartMs: 4000,
          dDurationMs: 1000,
          segs: [{ utf8: "Hello everyone" }],
        },
      ],
    });
    expect(parseCaptions(data, { deduplicateRolling: true })).toEqual([
      { start: 0, duration: 2, text: "Hello everyone" },
      { start: 1, duration: 2, text: "welcome" },
      { start: 4, duration: 1, text: "Hello everyone" },
    ]);
    expect(parseCaptions(data)[1].text).toBe("Hello everyone welcome");
  });
  it("reads nested inline JSON with braces in strings and encoded assignment", () => {
    expect(
      inlineJson(
        '<script>var ytInitialData = {"x":"} escaped \\\"", "child":{"v":1}};</script>',
        "ytInitialData",
      )?.child.v,
    ).toBe(1);
    expect(
      inlineJson(
        "var ytInitialData = '{\\x22postId\\x22:\\x22post12345\\x22}';",
        "ytInitialData",
      )?.postId,
    ).toBe("post12345");
  });
  it("verifies XML, json3 and srv3 captions and rejects empty/unsupported data", () => {
    expect(
      parseCaptions(
        '<transcript><text start="0" dur="2">Hello &amp; welcome.</text><text start="2">More context.</text></transcript>',
      ),
    ).toEqual([
      { start: 0, duration: 2, text: "Hello & welcome." },
      { start: 2, duration: 0, text: "More context." },
    ]);
    expect(
      parseCaptions(
        '{"events":[{"tStartMs":1200,"dDurationMs":2300,"segs":[{"utf8":"Hello "},{"utf8":"world"}]}]}',
      ),
    ).toEqual([{ start: 1.2, duration: 2.3, text: "Hello world" }]);
    expect(
      parseCaptions(
        '<timedtext><body><p t="1000" d="2000"><s>Hello</s><s> world</s></p></body></timedtext>',
      )[0].start,
    ).toBe(1);
    for (const invalid of [
      "<html>Blocked</html>",
      "<transcript/>",
      '{"events":[]}',
      '<transcript><text start="NaN">bad</text></transcript>',
      "<!DOCTYPE transcript><transcript/>",
    ])
      expect(() => parseCaptions(invalid)).toThrow();
  });
  it("parses chapters and removes signed URLs and tracking from debug data", () => {
    expect(chapters("0:00 Start\n1:20 Detail\nNot a chapter")).toEqual([
      { title: "Start", start: 0 },
      { title: "Detail", start: 80 },
    ]);
    expect(
      sanitizeProvider({
        title: "Test",
        baseUrl: "signed",
        trackingParams: "secret",
        nested: { visitorData: "secret", count: 3 },
      }),
    ).toEqual({ title: "Test", nested: { count: 3 } });
  });
});
describe("complete and partial extraction", () => {
  it("extracts metadata, chapters and timestamped captions with stable schema", async () => {
    fetchMock.mockImplementation(async (target) =>
      target.includes("/api/timedtext")
        ? response(
            '<transcript><text start="0" dur="2">Hello &amp; welcome.</text></transcript>',
          )
        : response(
            `<script>var ytInitialPlayerResponse = ${JSON.stringify(player)};</script>`,
          ),
    );
    const result = await extractYoutube({ url, debug: true });
    expect(extractionSchema.safeParse(result).success).toBe(true);
    expect(result.counts).toMatchObject({
      views: 4567,
      likes: 0,
      comments: null,
    });
    expect(result.transcript.state).toBe("available");
    expect(result.transcript.text).toBe("Hello & welcome.");
    expect(result.chapters[1].start).toBe(80);
    expect(result.assets.map((a) => a.kind)).toEqual(["thumbnail", "video"]);
    expect(result.assets[0].id).toMatch(/^[\da-f-]{36}$/);
  });
  it("retains successful metadata when captions fail validation", async () => {
    fetchMock.mockImplementation(async (target) =>
      target.includes("/api/timedtext")
        ? response("<html>Blocked</html>")
        : response(`var ytInitialPlayerResponse = ${JSON.stringify(player)};`),
    );
    const result = await extractYoutube({ url });
    expect(result.title).toBe("Useful video");
    expect(result.transcript.state).toBe("failed");
    expect(result.diagnostics.partialFailures).toHaveLength(1);
  });
  it("refreshes exposed page caption tracks and prefers the fresh signed track", async () => {
    const fresh = {
      ...player,
      captions: {
        playerCaptionsTracklistRenderer: {
          captionTracks: [
            {
              baseUrl: `https://www.youtube.com/api/timedtext?v=${id}&fresh=1`,
              languageCode: "en",
            },
          ],
        },
      },
    };
    fetchMock.mockImplementation(async (target) => {
      if (target.includes("/youtubei/")) return response(fresh);
      if (target.includes("/api/timedtext"))
        return target.includes("fresh=1")
          ? response(
              '<transcript><text start="0">Fresh captions</text></transcript>',
            )
          : response("<html>Expired page track</html>");
      return response(
        `var ytInitialPlayerResponse = ${JSON.stringify(player)};`,
      );
    });
    const result = await extractYoutube({ url });
    expect(result.transcript.state).toBe("available");
    expect(result.transcript.text).toBe("Fresh captions");
    expect(result.diagnostics.sources).toContain("innertube");
    expect(
      fetchMock.mock.calls.some(
        ([target]) =>
          target.includes("/api/timedtext") && !target.includes("fresh=1"),
      ),
    ).toBe(false);
  });
  it("uses InnerTube and oEmbed fallback without inventing counts", async () => {
    fetchMock.mockImplementation(async (target) =>
      target.includes("/oembed")
        ? response({ title: "Fallback title", author_name: "Creator" })
        : target.includes("/youtubei/")
          ? response({ videoDetails: { videoId: id } })
          : response("<html>No player</html>"),
    );
    const result = await extractYoutube({ url });
    expect(result.title).toBe("Fallback title");
    expect(result.transcript.state).toBe("unavailable");
    expect(result.counts.views).toBe(null);
    expect(result.diagnostics.sources).toContain("innertube");
  });
  it.each([1, 3])(
    "preserves %i ordered Community images and linked video",
    async (images) => {
      const post = {
        postId: "UgkxFixturePost",
        authorText: { runs: [{ text: "Example channel" }] },
        publishedTimeText: { simpleText: "2 days ago" },
        contentText: { runs: [{ text: "A useful post" }] },
        voteCount: { simpleText: "1.2K" },
        backstageAttachment: {
          postMultiImageRenderer: {
            images: Array.from({ length: images }, (_, i) => ({
              backstageImageRenderer: {
                image: {
                  thumbnails: [
                    { url: `https://yt3.ggpht.com/${i}-small`, width: 100 },
                    { url: `https://yt3.ggpht.com/${i}-large`, width: 1000 },
                  ],
                },
              },
            })),
          },
        },
        linked: { watchEndpoint: { videoId: id } },
      };
      fetchMock.mockResolvedValue(
        response(
          `var ytInitialData = ${JSON.stringify({ backstagePostRenderer: post })};`,
        ),
      );
      const result = await extractYoutube({
        url: "https://youtube.com/post/UgkxFixturePost",
      });
      expect(result.assets).toHaveLength(images);
      expect(result.assets[0].url).toBe("https://yt3.ggpht.com/0-large");
      expect(result.counts).toMatchObject({ likes: 1200, approximate: true });
      expect(result.publishedAt).toBeNull();
      expect(result.publishedText).toBe("2 days ago");
      expect(result.transcript.state).toBe("not_applicable");
      expect(result.titleOrigin).toBe("derived");
      expect(result.relations[0].url).toBe(url);
    },
  );
  it("does not convert cancellation into a partial successful extraction", async () => {
    const controller = new AbortController();
    controller.abort();
    fetchMock.mockRejectedValue(new Error("aborted"));
    await expect(
      extractYoutube({ url }, { signal: controller.signal }),
    ).rejects.toThrow();
  });
});
it("uses fixed download arguments, ignored user configuration and native HTTPS only", () => {
  const args = downloadArgs(
    url,
    "/safe/video.%(ext)s",
    "http://127.0.0.1:1234",
    1000,
  );
  expect(args).toContain("--ignore-config");
  expect(args).toContain("--no-plugin-dirs");
  expect(args).toContain("native");
  expect(args[args.indexOf("--format") + 1]).toContain("[protocol=https]");
  expect(args.slice(-2)).toEqual(["--", url]);
  expect(args).not.toContain("--cookies");
});
