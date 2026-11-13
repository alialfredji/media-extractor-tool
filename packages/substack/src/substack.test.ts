import { describe, it, expect } from "vitest";
import { identifySubstackUrl, normalize, plain, validateUrl } from "./index";
const url = "https://substack.com/@example/note/c-123";
describe("Substack identity and normalization", () => {
  it("preserves linked-page selections and reserves article media slots when images hit their cap", () => {
    const note = normalize(
      {
        item: {
          comment: {
            id: 123,
            body: "Link",
            attachments: [
              {
                type: "link",
                link: {
                  url: "https://example.com/read",
                  title: "Read",
                  description: "Selection",
                },
              },
            ],
          },
        },
      },
      { url },
      identifySubstackUrl(url),
    );
    expect(note.links?.[0]).toMatchObject({
      url: "https://example.com/read",
      title: "Read",
      description: "Selection",
      kind: "link",
    });
    const article = "https://a.substack.com/p/long";
    const r = normalize(
      {
        id: 1,
        slug: "long",
        audience: "everyone",
        body_html: Array.from(
          { length: 60 },
          (_, i) => `<img src="https://substackcdn.com/${i}.png">`,
        ).join(""),
        podcastUpload: { id: "audio" },
        videoUpload: { id: "video" },
      },
      { url: article },
      identifySubstackUrl(article),
    );
    expect(r.assets.filter((a) => a.kind === "image")).toHaveLength(48);
    expect(r.assets.slice(-2).map((a) => a.kind)).toEqual(["audio", "video"]);
    expect(r.features?.media.state).toBe("partial");
  });
  it("retains historical nested attachment metadata and numeric strings without inventing null counts", () => {
    const r = normalize(
      {
        item: {
          comment: {
            id: 123,
            body: "Note",
            reaction_count: "0",
            attachments: [
              {
                type: "image",
                id: "nested",
                image: {
                  url: "https://substackcdn.com/a.png",
                  width: "200",
                  height: 100,
                  alt_text: "Nested alt",
                },
              },
              {
                type: "video",
                id: "metadata-only",
                video: {
                  width: 640,
                  height: 480,
                  duration_seconds: 12,
                  alt: "Video alt",
                },
              },
            ],
          },
        },
      },
      { url },
      identifySubstackUrl(url),
    );
    expect(r.counts).toMatchObject({ likes: 0, comments: null });
    expect(r.assets[0]).toMatchObject({
      width: 200,
      height: 100,
      alt: "Nested alt",
    });
    expect(r.assets[1]).toMatchObject({
      kind: "video",
      width: 640,
      height: 480,
      duration: 12,
      alt: "Video alt",
      actions: [],
    });
  });
  it.each([
    "http://substack.com/@a/note/c-1",
    "https://substack.com.evil.test/@a/note/c-1",
    "https://user@substack.com/@a/note/c-1",
    "https://127.0.0.1/p/a",
    "https://substack.com:444/@a/note/c-1",
  ])("rejects unsafe or unsupported %s", (value) =>
    expect(() => identifySubstackUrl(value)).toThrow(),
  );
  it.each([
    "https://substack.com/@a/note/c-1",
    "https://substack.com/profile/1-a/note/c-1",
    "https://substack.com/@a/note/p-1",
    "https://substack.com/home/post/p-1",
    "https://open.substack.com/pub/a/p/slug",
    "https://a.substack.com/p/slug",
    "https://substack.com/chat/123/post/abcd-1234",
    "https://substack.com/chat/group/abcd/post/1234",
  ])("recognizes %s", (value) =>
    expect(identifySubstackUrl(value).canonicalUrl).toMatch(/^https:/),
  );
  it("preserves target before removing tracking", () =>
    expect(
      identifySubstackUrl(url + "?utm_source=test#comment-456"),
    ).toMatchObject({ id: "123", target: "456", canonicalUrl: url }));
  it("keeps ordered media, provider identity, explicit zeros and citations", () => {
    const result = normalize(
      {
        item: {
          comment: {
            id: 123,
            body: "<p>Hello &amp; world</p>",
            name: "Author",
            user_id: 1,
            handle: "author",
            reaction_count: 0,
            restacks: 0,
            children_count: 0,
            attachments: [
              {
                type: "image",
                id: "a",
                imageUrl: "https://substackcdn.com/a.png",
              },
              {
                type: "image",
                id: "b",
                imageUrl: "https://substackcdn.com/b.png",
              },
              { type: "video", mediaUpload: { id: "v", duration: 5 } },
              {
                type: "post",
                post: {
                  canonical_url: "https://example.com/p/post",
                  title: "Citation",
                },
              },
            ],
          },
        },
      },
      { url },
      identifySubstackUrl(url),
    );
    expect(result.body).toBe("Hello & world");
    expect(result.counts).toMatchObject({ likes: 0, comments: 0, reposts: 0 });
    expect(result.assets.map((a) => a.source?.id)).toEqual(["a", "b", "v"]);
    expect(result.assets.map((a) => a.position)).toEqual([0, 1, 2]);
    expect(result.assets[2].url).toBeNull();
    expect(result.links?.[0].kind).toBe("citation");
  });
  it("rejects changed identity", () =>
    expect(() =>
      normalize(
        { item: { comment: { id: 456 } } },
        { url },
        identifySubstackUrl(url),
      ),
    ).toThrow(/identity/));
  it("labels paid preview and retains audio as audio", () => {
    const u = "https://a.substack.com/p/slug";
    const r = normalize(
      {
        id: 1,
        slug: "slug",
        audience: "only_paid",
        body_html: "private",
        truncated_body_text: "preview",
        podcastUpload: { id: "audio", duration: 42 },
      },
      { url: u },
      identifySubstackUrl(u),
    );
    expect(r.body).toBe("preview");
    expect(r.features?.text.state).toBe("partial");
    expect(r.assets[0].kind).toBe("audio");
  });
  it("reports truncation, ignores unsafe images and strips active markup", () => {
    const r = normalize(
      {
        item: {
          comment: {
            id: 123,
            body: "x".repeat(100001),
            attachments: [{ type: "image", imageUrl: "http://127.0.0.1/a" }],
          },
        },
      },
      { url },
      identifySubstackUrl(url),
    );
    expect(r.body?.length).toBe(100000);
    expect(r.transcript.state).toBe("not_applicable");
    expect(r.features?.text.state).toBe("partial");
    expect(r.assets).toEqual([]);
    expect(plain("<script>attack</script><p>Text</p>")).toBe("Text");
  });
  it("constrains derived hosts", () => {
    expect(() =>
      validateUrl("https://stream.mux.com/id/high.mp4", true),
    ).not.toThrow();
    expect(() =>
      validateUrl("https://stream.mux.com.evil.test/id", true),
    ).toThrow();
    expect(() => validateUrl("https://stream.mux.com/id")).toThrow();
  });
});
