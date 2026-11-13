import { beforeEach, expect, it, vi } from "vitest";
const fetcher = vi.hoisted(() => vi.fn());
vi.mock("@extractor/transport", () => ({ fetchBounded: fetcher }));
import {
  extractSubstack,
  comments,
  normalize,
  identifySubstackUrl,
} from "./index";
beforeEach(() => {
  fetcher.mockReset();
});
it("retains quoted public chat metadata and avoids pretending gated replies are empty", async () => {
  const url = "https://substack.com/chat/123/post/abcd-1234";
  fetcher.mockResolvedValue({
    url,
    bytes: Buffer.from(
      `<meta property="og:url" content="${url}"><meta property="og:title" content="Alice in Public chat"><meta property="og:site_name" content="Public chat"><meta property="og:description" content="I'm public &amp; quoted"><meta property="og:published_time" content="2026-11-01T12:00:00Z">`,
    ),
  });
  const result = await extractSubstack({ url });
  expect(result).toMatchObject({
    kind: "chat",
    body: "I'm public & quoted",
    author: { name: "Alice" },
    publication: null,
    siteName: "Public chat",
    publishedAt: "2026-11-01T12:00:00.000Z",
  });
  const replies = await comments(result);
  expect(replies.state).toBe("unavailable");
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("excludes replies that explicitly belong to another object", async () => {
  const url = "https://substack.com/@writer/note/c-123";
  const result = normalize(
    { item: { comment: { id: 123, body: "Note" } } },
    { url },
    identifySubstackUrl(url),
  );
  fetcher.mockResolvedValue({
    bytes: Buffer.from(
      JSON.stringify({
        commentBranches: [
          { comment: { id: 1, body: "Correct", ancestor_path: "123" } },
          { comment: { id: 2, body: "Wrong object", ancestor_path: "999" } },
        ],
      }),
    ),
  });
  const page = await comments(result);
  expect(page.items.map((c) => c.id)).toEqual(["1"]);
  expect(page.reason).toContain("mismatched object");
});
it("verifies custom publication through authoritative public profile, never just canonical HTML", async () => {
  fetcher.mockImplementation(
    async (value: string, options: { validateUrl: (v: string) => URL }) => {
      options.validateUrl(value);
      const bytes = value.startsWith("https://writer.example/")
        ? '<a href="https://substack.com/@writer">Author</a>'
        : value.includes("public_profile")
          ? JSON.stringify({
              primaryPublication: {
                subdomain: "writer",
                custom_domain: "writer.example",
              },
            })
          : JSON.stringify({
              id: 7,
              slug: "story",
              body_html: "Public article",
              audience: "everyone",
            });
      return { bytes: Buffer.from(bytes), url: value, mime: "text/html" };
    },
  );
  const result = await extractSubstack({
    url: "https://writer.example/p/story",
  });
  expect(result).toMatchObject({
    objectId: "7",
    body: "Public article",
    submittedUrl: "https://writer.example/p/story",
    canonicalUrl: "https://writer.substack.com/p/story",
  });
  expect(fetcher.mock.calls[2][0]).toBe(
    "https://writer.substack.com/api/v1/posts/story",
  );
});
it("rejects a forged publication relationship", async () => {
  fetcher.mockImplementation(async (value: string) => ({
    bytes: Buffer.from(
      value.includes("public_profile")
        ? JSON.stringify({
            primaryPublication: {
              subdomain: "other",
              custom_domain: "other.example",
            },
          })
        : '<a href="https://substack.com/@writer">Author</a>',
    ),
    url: value,
  }));
  await expect(
    extractSubstack({ url: "https://writer.example/p/story" }),
  ).rejects.toThrow(/not verified/);
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it("does not allow custom-page redirects to select another host", async () => {
  fetcher.mockImplementation(
    async (_value: string, options: { validateUrl: (v: string) => URL }) => {
      options.validateUrl("https://127.0.0.1/p/story");
    },
  );
  await expect(
    extractSubstack({ url: "https://writer.example/p/story" }),
  ).rejects.toThrow(/redirect/);
});
it("classifies profile/directory pages without starting a crawl", async () => {
  const result = await extractSubstack({ url: "https://substack.com/@writer" });
  expect(result.kind).toBe("page");
  expect(result.features?.text.state).toBe("unavailable");
  expect(result.diagnostics.sources).toEqual([]);
  expect(fetcher).not.toHaveBeenCalled();
});
it("uses only identity-checked Note page metadata when the public API fails", async () => {
  fetcher.mockImplementation(async (value: string) => {
    if (value.includes("/api/")) throw new Error("Provider HTTP 403");
    return {
      url: value,
      bytes: Buffer.from(
        '<meta property="og:url" content="https://substack.com/@writer/note/c-123"><meta property="og:description" content="Public fallback">',
      ),
    };
  });
  const result = await extractSubstack({
    url: "https://substack.com/@writer/note/c-123",
  });
  expect(result.body).toBe("Public fallback");
  expect(result.features?.text.state).toBe("partial");
  expect(result.diagnostics.sources).toEqual(["public page metadata"]);
});
it("bounds upstream reply pages, deduplicates and keeps parent/target context", async () => {
  const url = "https://substack.com/@writer/note/c-123?commentId=2";
  const result = normalize(
    { item: { comment: { id: 123, body: "Note", children_count: 2 } } },
    { url },
    identifySubstackUrl(url),
  );
  fetcher.mockImplementation(async (value: string) => ({
    bytes: Buffer.from(
      JSON.stringify(
        value.includes("cursor=")
          ? {
              commentBranches: [
                {
                  comment: { id: 1, body: "Root" },
                  descendantComments: [
                    {
                      comment: { id: 2, body: "Child", ancestor_path: "123.1" },
                    },
                  ],
                },
              ],
            }
          : {
              commentBranches: [{ comment: { id: 1, body: "Root" } }],
              nextCursor: "page2",
            },
      ),
    ),
  }));
  const replies = await comments(result);
  expect(replies.items.map((c) => c.id)).toEqual(["1", "2"]);
  expect(replies.items[1].parentId).toBe("1");
  expect(replies.targetFound).toBe(true);
  expect(fetcher).toHaveBeenCalledTimes(2);
});
