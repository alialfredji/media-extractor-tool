import { describe, expect, it } from "vitest";
import { identifyInstagramUrl, parseInstagramPage } from "./index";
import { validateHost } from "./network";

export const samplePost = {
  shortcode: "Example123",
  id: "root",
  caption: { text: "Written caption https://example.org/article" },
  owner: { username: "example", full_name: "Example", id: "author" },
  like_count: 0,
  comment_count: 12,
  edge_sidecar_to_children: {
    edges: [
      {
        node: {
          id: "image-a",
          display_url: "https://scontent.cdninstagram.com/a.jpg",
          dimensions: { width: 100, height: 200 },
          accessibility_caption: "Original image",
        },
      },
      {
        node: {
          id: "video-a",
          is_video: true,
          video_url: "https://video.cdninstagram.com/a.mp4",
          video_duration: 3,
        },
      },
      { node: { id: "missing", is_video: true } },
      {
        node: {
          id: "video-b",
          is_video: true,
          video_url: "https://video.cdninstagram.com/b.mp4",
          video_duration: 5,
        },
      },
    ],
  },
};
export const page = (post: unknown = samplePost, extra: unknown = {}) =>
  `<script type="application/json">${JSON.stringify({ post, extra })}</script>`;
describe("Instagram anonymous adapter", () => {
  it("reads only an owned GraphImage embed and selects its largest safe rendition", () => {
    const html = `<div data-permalink="https://instagram.com/p/Example123/" data-media-type="GraphImage" data-media-id="12345" data-owner-id="6789">
      <a class="Username" href="https://instagram.com/recommendation/">Other author</a>
      <a class="EmbeddedMedia" href="https://instagram.com/p/Example123/"><img class="EmbeddedMediaImage" src="https://image.cdninstagram.com/small.jpg" srcset="https://image.cdninstagram.com/small.jpg 320w, https://image.cdninstagram.com/original.jpg?sig=private&amp;x=1 1440w" alt="Public image"></a>
      <div class="Caption"><a class="CaptionUsername" href="https://instagram.com/author/">author</a><br />Caption &amp; public text<div class="CaptionComments">Never collect these comments</div></div></div>`;
    const result = parseInstagramPage(
      html,
      "https://instagram.com/p/Example123/",
    );
    expect(result.assets).toMatchObject([
      {
        kind: "image",
        source: { id: "12345" },
        width: 1440,
        url: "https://image.cdninstagram.com/original.jpg?sig=private&x=1",
      },
    ]);
    expect(result.author.handle).toBe("author");
    expect(result.description).toBe("Caption & public text");
    expect(result.transcript.state).toBe("not_applicable");
    expect(JSON.stringify(result.providerData)).not.toContain("private");
    expect(() =>
      parseInstagramPage(
        html.replaceAll("Example123", "Different123"),
        "https://instagram.com/p/Example123/",
      ),
    ).toThrow();
    expect(() =>
      parseInstagramPage(
        html.replace("GraphImage", "GraphSidecar"),
        "https://instagram.com/p/Example123/",
      ),
    ).toThrow();
    expect(() =>
      parseInstagramPage(
        html.replaceAll("image.cdninstagram.com", "127.0.0.1"),
        "https://instagram.com/p/Example123/",
      ),
    ).toThrow();
  });
  it("reads identity-owned ServerJS context JSON without executing scripts", () => {
    const contextJSON = JSON.stringify({
      context: { type: "GraphVideo", shortcode: "Example123" },
      graphql: { shortcode_media: samplePost },
    });
    const payload = JSON.stringify({
      require: [["InstagramEmbed", null, null, [{ contextJSON }]]],
    });
    const html = `<script>requireLazy(["ServerJS"],function(ServerJS){var s=new ServerJS();s.handle(${payload});throw new Error("must never execute");});</script>`;
    const result = parseInstagramPage(
      html,
      "https://instagram.com/p/Example123/",
    );
    expect(
      result.assets.find((a) => a.source?.id === "video-b")?.position,
    ).toBe(4);
    expect(result.description).toContain("Written caption");
    expect(() =>
      parseInstagramPage(
        html.replaceAll("Example123", "Unrelated123"),
        "https://instagram.com/p/Example123/",
      ),
    ).toThrow();
    expect(() =>
      parseInstagramPage(
        '<script>s.handle({value: fetch("https://evil.test")});</script>',
        "https://instagram.com/p/Example123/",
      ),
    ).toThrow();
  });
  it.each([
    "https://instagram.com/p/Example123/?igsh=secret&img_index=4",
    "https://m.instagram.com/user/p/Example123/?img_index=4",
  ])("canonicalizes %s", (url) => {
    expect(identifyInstagramUrl(url)).toMatchObject({
      canonicalUrl: "https://www.instagram.com/p/Example123/?img_index=4",
      selectedIndex: 4,
      objectId: "Example123",
    });
  });
  it.each([
    "http://instagram.com/p/Example123/",
    "https://user:pass@instagram.com/p/Example123/",
    "https://instagram.com.evil.test/p/Example123/",
    "https://instagram.com:444/p/Example123/",
    "https://instagram.com/stories/name/1/",
    "https://instagram.com/reels/audio/123/",
    "https://instagram.com/accounts/login/",
  ])("rejects %s", (url) => expect(() => identifyInstagramUrl(url)).toThrow());
  it("preserves mixed carousel identity and missing positions, ignores recommendations", () => {
    const result = parseInstagramPage(
      page(samplePost, {
        shortcode: "Other123",
        display_url: "https://scontent.cdninstagram.com/unrelated.jpg",
      }),
      "https://instagram.com/p/Example123/",
    );
    expect(
      result.assets.map((a) => [a.source?.id, a.position, a.kind]),
    ).toEqual([
      ["image-a", 1, "image"],
      ["video-a", 2, "video"],
      ["missing", 3, "video"],
      ["video-b", 4, "video"],
    ]);
    expect(result.counts).toMatchObject({
      likes: 0,
      comments: 12,
      views: null,
    });
    expect(result.description).toContain("Written caption");
    expect(result.author.channelId).toBeNull();
    expect(result.relations[0].kind).toBe("linked_page");
    expect(result.diagnostics.warnings[0]).toContain("Slide 3");
  });
  it("binds public transcripts by content URL, without assigning ambiguous text", () => {
    const result = parseInstagramPage(
      page(samplePost, [
        {
          "@type": "VideoObject",
          contentUrl: "https://video.cdninstagram.com/b.mp4",
          transcript: "Spoken B",
        },
        { "@type": "VideoObject", transcript: "Unowned" },
      ]),
      "https://instagram.com/p/Example123/",
    );
    expect(
      result.assets.find((a) => a.source?.id === "video-a")?.captions,
    ).toBeUndefined();
    expect(
      result.assets.find((a) => a.source?.id === "video-b")?.captions,
    ).toMatchObject({ text: "Spoken B", segments: [] });
    expect(result.transcript.text).toBeNull();
  });
  it("retains profile facts without inventing media", () => {
    const result = parseInstagramPage(
      page(null, {
        username: "zuck",
        full_name: "Mark",
        biography: "Public biography",
        follower_count: 0,
        external_url: "https://example.org/",
      }),
      "https://instagram.com/_u/zuck/",
    );
    expect(result).toMatchObject({
      kind: "profile",
      description: "Public biography",
      author: { handle: "zuck", followers: 0 },
      assets: [],
    });
  });
  it("rejects generic shells and unrelated post data", () => {
    expect(() =>
      parseInstagramPage(
        '<meta property="og:title" content="Instagram">',
        "https://instagram.com/p/Example123/",
      ),
    ).toThrow(/public content unavailable/);
    expect(() =>
      parseInstagramPage(
        page({ ...samplePost, shortcode: "Other123" }),
        "https://instagram.com/p/Example123/",
      ),
    ).toThrow();
  });
  it("redacts provider credentials, signed queries and bounds evidence", () => {
    const result = parseInstagramPage(
      page({
        ...samplePost,
        session_token: "secret",
        display_url: "https://scontent.cdninstagram.com/a.jpg?secret=1",
        unknown: "x".repeat(5000),
      }),
      "https://instagram.com/p/Example123/",
    );
    expect(JSON.stringify(result.providerData)).not.toContain("secret");
    expect(result.providerData?.truncated).toBe(true);
  });
  it.each([
    "https://127.0.0.1/a",
    "https://cdninstagram.com.evil.test/a",
    "https://user@video.cdninstagram.com/a",
    "https://video.cdninstagram.com:444/a",
    "http://video.cdninstagram.com/a",
  ])("rejects unsafe media %s", (url) =>
    expect(() => validateHost(url, "media")).toThrow(),
  );
});
