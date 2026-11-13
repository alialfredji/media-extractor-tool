import { describe, expect, it } from "vitest";
import {
  identifyThreadsUrl,
  parseThreadsPage,
  parseThreadsEmbed,
  threadsExtraction,
  validateThreadsUrl,
} from "./index";

describe("Threads public post boundary", () => {
  it("canonicalizes only credential-free post URLs", () => {
    expect(
      identifyThreadsUrl(
        "https://threads.net/@zuck/post/DeZtp-TkQHh?xmt=tracking",
      ).canonicalUrl,
    ).toBe("https://www.threads.com/@zuck/post/DeZtp-TkQHh");
    for (const url of [
      "http://www.threads.com/@zuck/post/DeZtp-TkQHh",
      "https://user:pass@www.threads.com/@zuck/post/DeZtp-TkQHh",
      "https://threads.com.evil.test/@zuck/post/DeZtp-TkQHh",
      "https://www.threads.com/@zuck/post/DeZtp-TkQHh/extra",
      "https://www.threads.com:444/@zuck/post/DeZtp-TkQHh",
      "https://www.threads.com/ajax/private-endpoint",
    ])
      expect(() => identifyThreadsUrl(url)).toThrow();
  });

  it("rejects derived media and redirect destinations outside explicit hosts", () => {
    expect(() =>
      validateThreadsUrl(
        "https://www.threads.com/ajax/private-endpoint",
        "page",
      ),
    ).toThrow();
    expect(
      validateThreadsUrl("https://instagram.fbcdn.net/v/image.jpg", "image")
        .hostname,
    ).toBe("instagram.fbcdn.net");
    for (const url of [
      "https://instagram.fbcdn.net.evil.test/image.jpg",
      "http://instagram.fbcdn.net/image.jpg",
      "https://127.0.0.1/image.jpg",
      "https://user@instagram.fbcdn.net/image.jpg",
    ])
      expect(() => validateThreadsUrl(url, "image")).toThrow();
  });

  it("parses public metadata without inventing a video or context", () => {
    const html =
      '<meta property="og:title" content="Alice (&#064;alice) on Threads" />' +
      '<meta property="og:description" content="A &amp; B" />' +
      '<meta property="og:image" content="https://scontent.cdninstagram.com/v/photo.webp?x=1&amp;y=2" />';
    const result = parseThreadsPage(
      html,
      "https://www.threads.com/@alice/post/ABC123",
    );
    expect(result.text).toBe("A & B");
    expect(result.previewImageUrl).toBe(
      "https://scontent.cdninstagram.com/v/photo.webp?x=1&y=2",
    );
    expect(result.videoUrl).toBeNull();
    expect(result.context).toEqual([]);
  });

  it("rejects unavailable or generic login pages", () => {
    expect(() =>
      parseThreadsPage(
        "<title>Log in to Threads</title>",
        "https://www.threads.com/@alice/post/ABC123",
      ),
    ).toThrow();
  });

  it("does not attribute a redirected post to the submitted post", () => {
    const html =
      '<meta property="og:title" content="Bob on Threads" />' +
      '<meta property="og:description" content="Bob post" />' +
      '<meta property="og:url" content="https://www.threads.com/@bob/post/DIFFERENT" />';
    expect(() =>
      parseThreadsPage(html, "https://www.threads.com/@alice/post/ABC123"),
    ).toThrow(/different post/i);
  });

  it("uses the provider author for a shortcode-preserving redirect", () => {
    const html =
      '<meta property="og:title" content="Real Author (&#064;real) on Threads" />' +
      '<meta property="og:description" content="Public post" />' +
      '<meta property="og:url" content="https://www.threads.com/&#064;real/post/ABC123" />';
    const page = parseThreadsPage(
      html,
      "https://www.threads.com/@wrong/post/ABC123",
    );
    expect(page.canonicalUrl).toBe("https://www.threads.com/@real/post/ABC123");
    expect(page.handle).toBe("real");
    const result = threadsExtraction(
      page,
      "https://www.threads.com/@wrong/post/ABC123",
    );
    expect(result.author.url).toBe("https://www.threads.com/@real");
    expect(result.submittedUrl).toBe(
      "https://www.threads.com/@wrong/post/ABC123",
    );
    expect(result.assets).toEqual([]);
  });

  it("keeps ordered root image and video sources separate from quoted avatars", () => {
    const html =
      '<div class="BodyContainerNoThreadLine"><span class="TextContentContainer"><span class="BodyTextContainer">Root text</span></span>' +
      '<div class="MediaScrollContainer"><div class="MediaContainer">' +
      '<div class="MediaScrollImageContainer"><img src="https://scontent.cdninstagram.com/v/one.webp" /></div>' +
      '<div class="MediaScrollImageContainer"><video><source src="https://instagram.fbcdn.net/o1/v/t16/two.mp4" /></video></div>' +
      '<div class="MediaScrollImageContainer"><img src="https://scontent.cdninstagram.com/v/three.webp" /></div>' +
      '</div></div><div class="QuotePostContainer"><img src="https://scontent.cdninstagram.com/avatar.jpg" /></div>';
    const embed = parseThreadsEmbed(html);
    expect(embed.media).toEqual([
      {
        kind: "image",
        url: "https://scontent.cdninstagram.com/v/one.webp",
        position: 0,
      },
      {
        kind: "video",
        url: "https://instagram.fbcdn.net/o1/v/t16/two.mp4",
        position: 1,
      },
      {
        kind: "image",
        url: "https://scontent.cdninstagram.com/v/three.webp",
        position: 2,
      },
    ]);
    const page = parseThreadsPage(
      '<meta property="og:title" content="Alice (&#064;alice) on Threads" /><meta property="og:description" content="Root text" />',
      "https://www.threads.com/@alice/post/ABC123",
    );
    const result = threadsExtraction(page, page.canonicalUrl, embed);
    expect(
      result.assets.map((asset) => ({
        kind: asset.kind,
        source: asset.source,
        actions: asset.actions,
      })),
    ).toEqual([
      {
        kind: "image",
        source: { id: "ABC123:0", owner: "root" },
        actions: ["preview", "download"],
      },
      {
        kind: "video",
        source: { id: "ABC123:1", owner: "root" },
        actions: ["download"],
      },
      {
        kind: "image",
        source: { id: "ABC123:2", owner: "root" },
        actions: ["preview", "download"],
      },
    ]);
  });
  it("finds media in a root post with no text", () => {
    const html =
      '<div class="BodyContainerNoThreadLine"><div class="SoloMediaContainer"><div class="SingleInnerMediaContainer"><img src="https://scontent.cdninstagram.com/v/photo.webp" /></div></div><div class="PostDateContainer">Today</div></div>';
    expect(parseThreadsEmbed(html).media).toEqual([
      {
        kind: "image",
        url: "https://scontent.cdninstagram.com/v/photo.webp",
        position: 0,
      },
    ]);
  });
  it("retains visible date and approximate root counts without treating quote counts as root", () => {
    const html =
      '<div class="BodyContainerNoThreadLine"><span class="BodyTextContainer">Text</span><div class="PostDateContainer"><span class="Timestamp">9:56 AM · Oct 12, 2026</span></div><div class="ActionBarContainer"><span class="ActionBarCount">2.3K</span><span class="ActionBarCount">678</span></div><div class="QuotePostContainer"><span class="ActionBarCount">999</span></div></div>';
    const embed = parseThreadsEmbed(html);
    expect(embed.publishedText).toBe("9:56 AM · Oct 12, 2026");
    expect(embed.counts).toEqual({
      likes: 2300,
      reposts: null,
      quotes: null,
      comments: 678,
      approximate: true,
    });
  });
});
