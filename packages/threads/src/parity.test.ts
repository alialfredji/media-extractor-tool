import { readFileSync } from "node:fs";
import { describe, it, expect, vi, afterEach } from "vitest";
import { fetchBounded } from "@extractor/transport";
import { extractThreads, parseThreadsPage, threadsExtraction } from "./index";
vi.mock("@extractor/transport", async (original) => ({
  ...(await original<typeof import("@extractor/transport")>()),
  fetchBounded: vi.fn(),
}));
const fetched = vi.mocked(fetchBounded);
const url = "https://www.threads.com/@builder/post/ROOT123";
const root = {
  code: "ROOT123",
  id: "123_456",
  pk: "123",
  user: { username: "builder", full_name: "Builder", pk: "456" },
  caption: { text: "Root complete body https://example.com/article" },
  taken_at: 1700000000,
  like_count: 0,
  text_post_app_info: {
    direct_reply_count: 3,
    link_preview_attachment: {
      url: "https://example.com/article",
      title: "Article",
      summary: "Article preview",
    },
  },
};
const reply = {
  ...root,
  code: "REPLY123",
  id: "789_111",
  pk: "789",
  user: { username: "reader", full_name: "Reader", pk: "111" },
  caption: { text: "Public reply" },
  like_count: 0,
  text_post_app_info: {
    is_reply: true,
    direct_reply_count: 0,
    reply_to_author: { username: "builder" },
  },
  image_versions2: {
    candidates: [{ url: "https://scontent.cdninstagram.com/v/reply.jpg" }],
  },
};
const html = (...data: unknown[]) =>
  data
    .map(
      (d) =>
        '<script type="application/json">' + JSON.stringify(d) + "</script>",
    )
    .join("");
const parse = (source: string) =>
  threadsExtraction(parseThreadsPage(source, url), url);
const response = (source: string, at = url) => ({
  bytes: Buffer.from(source),
  url: at,
  mime: "text/html",
});
afterEach(() => vi.resetAllMocks());
describe("Save for Later parity and current public Threads", () => {
  it("reads structured-only pages, modern nested thread views, and full reply fields", () => {
    const e = parse(
      html(root, {
        id: "123_456",
        text_post_app_info: {
          direct_replies: {
            edges: [
              {
                node: {
                  posts: {
                    edges: [{ node: reply }],
                    page_info: { has_next_page: false },
                  },
                },
              },
            ],
            page_info: { has_next_page: true },
          },
        },
      }),
    );
    expect(e.conversation).toMatchObject({
      state: "partial",
      capturedCount: 1,
      reportedReplyCount: 3,
      truncated: true,
    });
    expect(e.conversation?.items[0]).toMatchObject({
      id: "REPLY123",
      providerId: "789",
      author: "reader",
      authorName: "Reader",
      authorId: "111",
      likes: 0,
      replyToAuthor: "builder",
      parentId: "ROOT123",
      threadIndex: 0,
      positionInThread: 0,
      publishedAt: "2023-11-14T22:13:20.000Z",
    });
    expect(e.conversation?.items[0].assetIds).toEqual([e.assets[0].id]);
    expect(e.context?.[0]).toMatchObject({
      kind: "linked_page",
      description: "Article preview",
    });
  });
  it("keeps author continuations, pinned context, and recommendation isolation across scripts", () => {
    const continuation = { ...reply, code: "CONT123", user: root.user };
    const e = parse(
      html(
        {
          id: "123_456",
          text_post_app_info: {
            self_thread: { posts: { edges: [{ node: continuation }] } },
            pinned_replies: {
              edges: [{ node: { posts: { edges: [{ node: reply }] } } }],
            },
          },
        },
        {
          relatedPosts: {
            threads: [
              { thread_items: [{ post: { ...reply, code: "OTHER123" } }] },
            ],
          },
        },
        root,
      ),
    );
    expect(e.conversation?.items.map((i) => i.kind)).toEqual([
      "continuation",
      "pinned",
    ]);
    expect(JSON.stringify(e.conversation)).not.toContain("OTHER123");
  });
  it("preserves legacy root-connected thread order and observed parents", () => {
    const e = parse(
      html(root, {
        edges: [
          { node: { thread_items: [{ post: root }, { post: reply }] } },
          { node: { thread_items: [{ post: reply }] } },
        ],
        page_info: { has_next_page: false },
      }),
    );
    expect(e.conversation?.capturedCount).toBe(1);
    expect(e.conversation?.items[0]).toMatchObject({
      parentId: "ROOT123",
      positionInThread: 1,
    });
  });
  it("keeps a saved reply's containing parent/context separate from direct replies", () => {
    const parent = { ...root, code: "PARENT123", id: "999" };
    const e = parse(
      html(root, parent, {
        id: "123_456",
        text_post_app_info: {
          containing_thread: {
            posts: {
              edges: [{ node: { id: "999" } }, { node: { id: "123_456" } }],
            },
          },
        },
      }),
    );
    expect(e.conversation?.items[0]).toMatchObject({
      id: "PARENT123",
      kind: "parent",
    });
  });
  it("registers a reply quote's media and keeps preview-only thumbnails tied to their video", () => {
    const quote = {
      ...reply,
      code: "QUOTE123",
      carousel_media: [
        {
          pk: "media",
          video_versions: [
            { url: "https://video.cdninstagram.com/o1/v/movie.mp4" },
          ],
          image_versions2: {
            candidates: [
              { url: "https://scontent.cdninstagram.com/v/preview.jpg" },
            ],
          },
        },
      ],
    };
    const e = parse(
      html(root, {
        id: "123_456",
        text_post_app_info: {
          direct_replies: {
            edges: [
              {
                node: {
                  ...reply,
                  text_post_app_info: { share_info: { quoted_post: quote } },
                },
              },
            ],
          },
        },
      }),
    );
    expect(e.conversation?.items[0].contextIds).toEqual(["QUOTE123"]);
    const v = e.assets.find((a) => a.kind === "video")!;
    expect(e.assets.find((a) => a.id === v.thumbnailId)?.kind).toBe(
      "thumbnail",
    );
    expect(v.source).toMatchObject({
      owner: "related",
      postId: "QUOTE123",
      mediaId: "media",
    });
  });
  it("retains text-only source transcripts and unassigned SEO without inventing timing/ownership", () => {
    const e = parse(
      html({
        ...root,
        transcription_data: {
          segments: [{ text: "No time" }, { text: "Also no time" }],
        },
        seo_transcript_for_related_post: "Unassigned words",
      }),
    );
    expect(e.postTranscript).toMatchObject({
      text: "No time Also no time",
      segments: [],
    });
    expect(e.unassignedTranscript?.text).toBe("Unassigned words");
    expect(e.transcript.state).not.toBe("available");
  });
  it("uses identity-checked JSON-LD text, date and transcript fallback", () => {
    const e = parse(
      html({
        "@type": "SocialMediaPosting",
        url,
        headline: "Structured",
        articleBody: "A & B",
        datePublished: "2023-11-14",
        author: { name: "Builder" },
        transcript: "Spoken text",
      }),
    );
    expect(e.description).toBe("A & B");
    expect(e.author.name).toBe("Builder");
    expect(e.postTranscript?.segments).toEqual([]);
    expect(() =>
      parse(
        html({
          "@type": "Article",
          url: "https://www.threads.com/@other/post/OTHER123",
          articleBody: "Wrong",
        }),
      ),
    ).toThrow();
  });
  it("retries known missing replies once using anonymous HTML negotiation", async () => {
    fetched.mockResolvedValueOnce(response(html(root))).mockResolvedValueOnce(
      response(
        html(root, {
          id: "123_456",
          text_post_app_info: {
            direct_replies: {
              edges: [{ node: reply }],
              page_info: { has_next_page: false },
            },
          },
        }),
      ),
    );
    const e = await extractThreads({ url });
    expect(e.conversation?.capturedCount).toBe(1);
    expect(fetched).toHaveBeenCalledTimes(2);
    expect(fetched.mock.calls[0][1].headers).toMatchObject({});
  });
  it("falls back after primary failure and parses structured embed data without OG", async () => {
    fetched.mockRejectedValueOnce(new Error("Provider returned HTTP 429"));
    fetched.mockResolvedValueOnce(response(html(root), url + "/embed"));
    const e = await extractThreads({ url });
    expect(fetched.mock.calls[1][0]).toBe(url + "/embed");
    expect(e.description).toBe(root.caption.text);
    expect(e.diagnostics.warnings).toContain(
      "Initial page did not expose usable public data within the configured limits.",
    );
  });
  it("keeps an explicitly submitted embed path and parses complete visible embed text", async () => {
    const source =
      '<a href="' +
      url +
      '"></a><div class="AuthorIdentity"><a href="https://www.threads.com/@builder">builder</a></div><div class="BodyContainerNoThreadLine"><span class="BodyTextContainer">A <b>complete</b> post<br>second line</span></div>';
    fetched.mockRejectedValueOnce(new Error("Primary failed"));
    fetched.mockResolvedValue(response(source, url + "/embed"));
    const e = await extractThreads({ url: url + "/embed?xmt=tracking" });
    expect(fetched.mock.calls[1][0]).toBe(url + "/embed");
    expect(e.description).toBe("A complete post\nsecond line");
    expect(e.submittedUrl).toContain("xmt=tracking");
  });
  it("does not retry after cancellation", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      extractThreads({ url }, { signal: controller.signal }),
    ).rejects.toThrow();
    expect(fetched).not.toHaveBeenCalled();
  });
  it("preserves a share's exact observed post for fallback after a login redirect", async () => {
    fetched.mockImplementationOnce(async (_url, options) => {
      options.validateUrl(url);
      throw new Error("Login shell");
    });
    fetched.mockResolvedValueOnce(response(html(root), url + "/embed"));
    const e = await extractThreads({
      url: "https://www.threads.com/share/abc123/",
    });
    expect(e.objectId).toBe("ROOT123");
    expect(fetched.mock.calls[1][0]).toBe(url + "/embed");
  });
  it("replays a sanitized real current reply connection", () => {
    const fixture = JSON.parse(
      readFileSync(
        new URL("./fixtures/public-reply-connection.json", import.meta.url),
        "utf8",
      ),
    );
    const actualUrl = "https://www.threads.com/@jpbuilds.dev/post/DdDd_qmDChI";
    const e = threadsExtraction(
      parseThreadsPage(html(fixture), actualUrl),
      actualUrl,
    );
    expect(e.conversation?.capturedCount).toBe(2);
    expect(e.conversation?.items[0].text).toBe(
      "What is the prompt because i can’t",
    );
    expect(e.conversation?.truncated).toBe(true);
    expect(e.providerData).toEqual({
      capture: expect.objectContaining({ structuredRoot: true }),
    });
  });
  it("reserves fallback bytes after a primary failure and bounds retry bytes", async () => {
    fetched.mockRejectedValueOnce(new Error("Network"));
    fetched.mockResolvedValueOnce(response(html(root), url + "/embed"));
    await extractThreads({ url });
    expect(fetched.mock.calls[0][1].maxBytes).toBe(4 * 1024 * 1024);
    expect(fetched.mock.calls[1][1].maxBytes).toBe(1024 * 1024);
  });
  it("propagates in-flight cancellation without attempting fallback", async () => {
    const c = new AbortController();
    fetched.mockImplementationOnce(async () => {
      c.abort();
      return response(html(root));
    });
    await expect(
      extractThreads({ url }, { signal: c.signal }),
    ).rejects.toThrow();
    expect(fetched).toHaveBeenCalledTimes(1);
  });
  it("keeps independent context unavailable rather than fabricating a complete conversation", () => {
    const e = parse(
      html({ ...root, text_post_app_info: { direct_reply_count: 5 } }),
    );
    expect(e.conversation).toMatchObject({
      state: "unavailable",
      capturedCount: 0,
      reportedReplyCount: 5,
    });
  });
  it("retains safe link previews while rejecting credential/local display links", () => {
    const e = parse(
      html({
        ...root,
        caption: {
          text: "http://127.0.0.1/admin https://router.local/admin https://user:pass@example.com/secret https://safe.example/path",
        },
        session_token: "source-secret-must-not-leak",
      }),
    );
    expect(e.context?.map((c) => c.url)).toEqual([
      "https://example.com/article",
      "https://safe.example/path",
    ]);
    expect(JSON.stringify(e.providerData)).not.toContain(
      "source-secret-must-not-leak",
    );
  });
  it("does not take a parent's embed body or media as the selected root", async () => {
    const source =
      '<a href="' +
      url +
      '"></a><div class="ParentPostContainer"><div class="BodyContainerNoThreadLine"><span class="BodyTextContainer">Parent text</span><div class="SoloMediaContainer"><img src="https://scontent.cdninstagram.com/v/parent.jpg"></div></div></div><div class="AuthorIdentity"><a href="https://www.threads.com/@builder">builder</a></div><div class="BodyContainerNoThreadLine"><span class="BodyTextContainer">Selected root text</span></div>';
    fetched.mockRejectedValueOnce(new Error("Primary unavailable"));
    fetched.mockResolvedValue(response(source, url + "/embed"));
    const e = await extractThreads({ url });
    expect(e.description).toBe("Selected root text");
    expect(e.assets).toEqual([]);
  });
  it("normalizes genuine numeric-string caption timing and zero counts", () => {
    const e = parse(
      html({
        ...root,
        like_count: "0",
        video_versions: [
          { url: "https://video.cdninstagram.com/o1/v/source.mp4" },
        ],
        transcription_data: {
          segments: [
            { text: "Spoken words", start_time: "0.5", end_time: "2" },
          ],
        },
      }),
    );
    expect(e.counts.likes).toBe(0);
    expect(e.assets[0].captions?.segments).toEqual([
      { text: "Spoken words", start: 0.5, duration: 1.5 },
    ]);
  });
});
