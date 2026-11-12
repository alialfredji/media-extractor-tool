import { describe, expect, it } from "vitest";
import {
  identifyLinkedInUrl,
  parseLinkedInPage,
  validateLinkedInMediaUrl,
  validateLinkedInVideoUrl,
  parseDocumentConfig,
} from "./index";

const post =
  "https://www.linkedin.com/posts/example_activity-1234567890123456789-AbCd";

describe("LinkedIn public pages", () => {
  it("accepts only public post and article URL shapes", () => {
    expect(identifyLinkedInUrl(post).canonicalUrl).toBe(post);
    expect(
      identifyLinkedInUrl("https://www.linkedin.com/pulse/example-author-abc12")
        .canonicalUrl,
    ).toBe("https://www.linkedin.com/pulse/example-author-abc12");
    for (const url of [
      "http://www.linkedin.com/posts/x",
      "https://evil.com/posts/x",
      "https://www.linkedin.com@evil.com/posts/x",
      "https://www.linkedin.com/feed/",
      "https://www.linkedin.com/posts/x?redirect=https://evil.com",
      "https://www.linkedin.com/posts/x#frag",
    ])
      expect(() => identifyLinkedInUrl(url)).toThrow();
  });

  it("extracts bounded public JSON-LD metadata and reports sampled comments", () => {
    const data = {
      "@type": "SocialMediaPosting",
      "@id": post,
      headline: "A public post",
      articleBody: "Body",
      datePublished: "2026-01-01T00:00:00Z",
      author: { name: "Author", url: "https://www.linkedin.com/in/author" },
      commentCount: 12,
      comment: [{ text: "sample" }],
      interactionStatistic: [
        {
          interactionType: "https://schema.org/LikeAction",
          userInteractionCount: 3,
        },
      ],
      image: {
        url: "https://media.licdn.com/dms/image/example",
        caption: "Image",
      },
    };
    const html = `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
    const result = parseLinkedInPage(html, post);
    expect(result.description).toBe("Body");
    expect(result.author.name).toBe("Author");
    expect(result.counts).toMatchObject({ likes: 3, comments: 12 });
    expect(result.diagnostics.warnings).toContain(
      "Only 1 of 12 comments appears in public JSON-LD.",
    );
    expect(result.assets[0].url).toBe(data.image.url);
    expect(result.providerData?.comments).toEqual({
      reportedCount: 12,
      capturedCount: 1,
      items: [{ text: "sample", author: null }],
    });
  });
  it("reports only retained comment samples", () => {
    const html = `<script type="application/ld+json">${JSON.stringify({ "@type": "SocialMediaPosting", "@id": post, commentCount: 100, comment: Array.from({ length: 80 }, (_, i) => ({ text: String(i) })) })}</script>`;
    const result = parseLinkedInPage(html, post);
    expect(result.providerData?.comments).toMatchObject({
      capturedCount: 50,
      reportedCount: 100,
    });
    expect(result.diagnostics.warnings).toContain(
      "Only 50 of 100 comments appears in public JSON-LD.",
    );
  });
  it("retains identified public metadata from an incomplete page", () => {
    const html = `<link rel="canonical" href="${post}"><meta property="og:title" content="Public title"><meta property="og:description" content="Public excerpt">`;
    const result = parseLinkedInPage(html, post);
    expect(result.title).toBe("Public title");
    expect(result.description).toBe("Public excerpt");
    expect(result.diagnostics.partialFailures.length).toBeGreaterThan(0);
    expect(() =>
      parseLinkedInPage(
        html,
        post.replace("1234567890123456789", "9999999999999999999"),
      ),
    ).toThrow();
  });

  it("rejects unsafe derived media destinations", () => {
    expect(
      validateLinkedInMediaUrl("https://media.licdn.com/dms/image/example")
        .hostname,
    ).toBe("media.licdn.com");
    for (const url of [
      "http://media.licdn.com/dms/image/x",
      "https://media.licdn.com.evil.test/dms/image/x",
      "https://media.licdn.com@evil.test/dms/image/x",
      "https://127.0.0.1/dms/image/x",
      "https://media.licdn.com/other/x",
    ])
      expect(() => validateLinkedInMediaUrl(url)).toThrow();
  });
  it("keeps an exposed video source and caption on its exact root asset", () => {
    const source =
      "https://dms.licdn.com/playlist/vid/v2/id/mp4-720p/file/0/1?e=1";
    const data = {
      "@type": "VideoObject",
      "@id": post,
      name: "Video",
      contentUrl: source,
      transcript: "spoken words",
      duration: "PT1M",
      thumbnailUrl: "https://media.licdn.com/dms/image/cover",
    };
    const result = parseLinkedInPage(
      `<script type="application/ld+json">${JSON.stringify(data)}</script>`,
      post,
    );
    expect(
      result.assets.find((asset) => asset.kind === "video")?.source,
    ).toEqual({ id: source, owner: "root" });
    expect(
      result.assets.find((asset) => asset.kind === "video")?.captions?.text,
    ).toBe("spoken words");
    expect(validateLinkedInVideoUrl(source).hostname).toBe("dms.licdn.com");
    expect(() =>
      validateLinkedInVideoUrl(
        "https://dms.licdn.com.evil.test/playlist/vid/x",
      ),
    ).toThrow();
  });

  it("bounds document config with ordered cover pages", () => {
    const config = {
      doc: {
        totalPageCount: 3,
        manifestUrl:
          "https://media.licdn.com/dms/document/pl/v2/id/feedshare-document-master-manifest/file/0/1",
        coverPages: [
          { config: { src: "https://media.licdn.com/dms/image/one" } },
        ],
      },
    };
    expect(parseDocumentConfig(JSON.stringify(config))?.totalPages).toBe(3);
    expect(
      parseDocumentConfig(JSON.stringify(config))?.coverImages,
    ).toHaveLength(1);
    expect(
      parseDocumentConfig(
        JSON.stringify({ doc: { ...config.doc, totalPageCount: 100000 } }),
      ),
    ).toBeNull();
  });
});
