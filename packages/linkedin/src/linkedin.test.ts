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
  it("resolves an attributed UGC post to its verified root activity", () => {
    const ugc =
      "https://www.linkedin.com/posts/example_ugcPost-2222222222222222222-AbCd";
    const html = `<link rel="canonical" href="${post}"><article class="main-feed-activity-card" data-activity-urn="urn:li:activity:1234567890123456789" data-attributed-urn="urn:li:ugcPost:2222222222222222222"></article><script type="application/ld+json">${JSON.stringify({ "@type": "VideoObject", "@id": post, headline: "Coffee", contentUrl: "https://dms.licdn.com/playlist/vid/v2/coffee" })}</script>`;
    const result = parseLinkedInPage(html, ugc);
    expect(result.canonicalUrl).toBe(post);
    expect(result.title).toBe("Coffee");
    expect(
      parseLinkedInPage(
        html +
          '<article class="main-feed-activity-card related-posts__crosslink" data-activity-urn="urn:li:activity:9999999999999999999" data-attributed-urn="urn:li:share:8888888888888888888"></article>',
        ugc,
      ).title,
    ).toBe("Coffee");
    expect(
      result.assets.find((asset) => asset.kind === "video")?.source?.owner,
    ).toBe("root");
    for (const invalid of [
      html.replace(
        "ugcPost:2222222222222222222",
        "ugcPost:3333333333333333333",
      ),
      html.replace('class="main-feed-activity-card"', 'class="related-post"'),
      html.replace("data-activity-urn=", "data-unverified-urn="),
      html.replace(
        "</article>",
        '</article><article class="main-feed-activity-card"></article>',
      ),
      html.replace(`href="${post}"`, 'href="https://evil.com/posts/example"'),
    ])
      expect(() => parseLinkedInPage(invalid, ugc)).toThrow();
  });

  it("matches post variants by both URN namespace and numeric ID", () => {
    const data = {
      "@type": "SocialMediaPosting",
      "@id": post,
      headline: "Root",
    };
    const html = `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
    expect(
      parseLinkedInPage(
        html,
        "https://www.linkedin.com/feed/update/urn:li:activity:1234567890123456789",
      ).title,
    ).toBe("Root");
    expect(() =>
      parseLinkedInPage(
        html,
        "https://www.linkedin.com/feed/update/urn:li:ugcPost:1234567890123456789",
      ),
    ).toThrow();
    const ugc = post.replace("activity-", "ugcPost-");
    expect(
      parseLinkedInPage(
        html.replaceAll(post, ugc),
        "https://www.linkedin.com/feed/update/urn:li:ugcPost:1234567890123456789",
      ).title,
    ).toBe("Root");
  });

  it("matches renamed job slugs only when their numeric job IDs agree", () => {
    const original = "https://www.linkedin.com/jobs/view/old-title-4435107488";
    const updated = "https://www.linkedin.com/jobs/view/new-title-4435107488";
    const html = `<script type="application/ld+json">${JSON.stringify({ "@type": "JobPosting", url: updated, title: "New title", description: "Public job" })}</script>`;
    expect(parseLinkedInPage(html, original).description).toBe("Public job");
    const metadataOnly = `<link rel="canonical" href="${updated}"><meta property="og:title" content="Public job"><meta property="og:description" content="Public excerpt">`;
    expect(parseLinkedInPage(metadataOnly, original)).toMatchObject({
      canonicalUrl: updated,
      objectType: "job",
      description: "Public excerpt",
    });
    expect(() =>
      parseLinkedInPage(html, original.replace("4435107488", "4435107489")),
    ).toThrow();
  });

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
    ])
      expect(() => identifyLinkedInUrl(url)).toThrow();
  });
  it("normalizes public historical URL variants and strips only recognized tracking", () => {
    expect(identifyLinkedInUrl("https://lnkd.in/example").canonicalUrl).toBe(
      "https://lnkd.in/example",
    );
    expect(
      identifyLinkedInUrl(
        "https://se.linkedin.com/posts/example?trk=public&utm_source=share#comments",
      ).canonicalUrl,
    ).toBe("https://www.linkedin.com/posts/example");
    expect(
      identifyLinkedInUrl(
        "https://linkedin.com/feed/update/urn:li:activity:1234567890123456789/",
      ).canonicalUrl,
    ).toBe(
      "https://www.linkedin.com/feed/update/urn:li:activity:1234567890123456789",
    );
    expect(
      identifyLinkedInUrl("https://www.linkedin.com/in/example").canonicalUrl,
    ).toContain("/in/example");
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
      items: [
        {
          id: null,
          text: "sample",
          author: null,
          publishedAt: null,
          likes: null,
        },
      ],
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
  it("keeps allowlisted metadata alongside a sparse verified root and redacts debug secrets", () => {
    const html = `<meta content="Metadata title" property="og:title"><meta name="author" content="Writer"><meta property="og:image" content="https://media.licdn.com/dms/image/meta"><script type="application/ld+json">${JSON.stringify({ "@type": "Article", "@id": post, secret: "sensitive", resource: "https://example.com/file?token=sensitive" })}</script>`;
    const result = parseLinkedInPage(html, post, true);
    expect(result.title).toBe("Metadata title");
    expect(result.author.name).toBe("Writer");
    expect(result.assets[0].kind).toBe("thumbnail");
    expect(JSON.stringify(result.providerData?.raw)).not.toContain("sensitive");
    expect(parseLinkedInPage(html, post).providerData?.raw).toBeUndefined();
  });
  it("retains graph-root image order, nested video ownership and exposed metadata", () => {
    const images = ["one", "two"].map(
      (id) => `https://media.licdn.com/dms/image/${id}`,
    );
    const videos = ["one", "two"].map((id) => ({
      contentUrl: `https://dms.licdn.com/playlist/vid/v2/${id}`,
      transcript: id,
    }));
    const data = {
      "@graph": [
        {
          "@type": "Article",
          "@id": post.replace("1234567890123456789", "9999999999999999999"),
          text: "Wrong object",
        },
        {
          "@type": ["Article", "BlogPosting"],
          "@id": post,
          text: "Body",
          author: [
            {
              name: "Writer",
              interactionStatistic: {
                interactionType: "https://schema.org/FollowAction",
                userInteractionCount: 9,
              },
            },
          ],
          image: images,
          video: videos,
          dateModified: "2026-01-02",
          keywords: ["one"],
          interactionStatistic: {
            interactionType: "https://schema.org/CommentAction",
            userInteractionCount: 12,
          },
          comment: [
            {
              text: "Comment",
              datePublished: "2026-01-01",
              interactionStatistic: {
                interactionType: "https://schema.org/LikeAction",
                userInteractionCount: 2,
              },
            },
          ],
        },
      ],
    };
    const result = parseLinkedInPage(
      `<script type="application/ld+json">${JSON.stringify(data)}</script>`,
      post,
    );
    expect(result.description).toBe("Body");
    expect(result.author.name).toBe("Writer");
    expect(result.assets.slice(0, 2).map((asset) => asset.url)).toEqual(images);
    expect(
      result.assets
        .filter((asset) => asset.kind === "video")
        .map((asset) => [asset.source?.id, asset.captions?.text]),
    ).toEqual(videos.map((video) => [video.contentUrl, video.transcript]));
    expect(result.providerData).toMatchObject({
      followers: 9,
      modifiedAt: "2026-01-02",
      keywords: ["one"],
      comments: {
        reportedCount: 12,
        items: [{ likes: 2, publishedAt: "2026-01-01" }],
      },
    });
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
  it("prefers the complete public article body over its short description", () => {
    const article = "https://www.linkedin.com/pulse/example";
    const html = `<script type="application/ld+json">${JSON.stringify({ "@type": "Article", "@id": article, description: "Excerpt" })}</script><article><div data-test-id="article-content-blocks"><p>First paragraph</p><p>Last paragraph</p></div></article>`;
    const result = parseLinkedInPage(html, article);
    expect(result.description).toContain("First paragraph");
    expect(result.description).toContain("Last paragraph");
    expect(result.description).not.toBe("Excerpt");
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
