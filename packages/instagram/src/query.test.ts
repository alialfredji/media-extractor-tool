import { describe, expect, it, vi, beforeEach } from "vitest";
import { extractInstagram, parseInstagramQuery } from "./index";
import { safeFetch } from "./network";
vi.mock("./network", async (original) => ({
  ...(await original<typeof import("./network")>()),
  safeFetch: vi.fn(),
}));
const url = "https://www.instagram.com/reel/DepcKnMpI7O/";
const post = {
  code: "DepcKnMpI7O",
  pk: "4010860817735257806",
  media_type: 2,
  caption: { text: "Caption </script> intact" },
  user: {
    username: "author",
    polaris_ordered_timeline_connection: {
      edges: [
        {
          node: {
            code: "DepcKnMpI7O",
            display_url: "https://video.cdninstagram.com/wrong.jpg",
          },
        },
      ],
    },
  },
  video_versions: [{ url: "https://video.cdninstagram.com/owned.mp4" }],
  original_width: 720,
  original_height: 1280,
};
const query = (p: unknown = post) => ({
  data: {
    xig_polaris_media: {
      code: post.code,
      pk: post.pk,
      if_not_gated_logged_out: p,
    },
  },
});
const response = (value: unknown) => ({
  bytes: Buffer.from(JSON.stringify(value)),
  mime: "application/json",
  url: "https://www.instagram.com/api/graphql",
});
describe("Instagram logged-out fallback", () => {
  beforeEach(() => vi.resetAllMocks());
  it("selects only the owned ungated media and preserves caption text", () => {
    const result = parseInstagramQuery(query(), url);
    expect(result.description).toBe(post.caption.text);
    expect(result.author.handle).toBe("author");
    expect(result.assets).toMatchObject([
      {
        source: { id: post.pk, owner: "root" },
        kind: "video",
        width: 720,
        height: 1280,
        url: post.video_versions[0].url,
      },
    ]);
    expect(result.assets).toHaveLength(1);
    expect(JSON.stringify(result.providerData)).not.toContain("wrong.jpg");
  });
  it("rejects gated, mismatched and unsafe media without using recommendations", () => {
    for (const p of [
      null,
      { ...post, code: "Other123" },
      { ...post, pk: "999" },
      { ...post, video_versions: [{ url: "https://127.0.0.1/video.mp4" }] },
    ])
      expect(() => parseInstagramQuery(query(p), url)).toThrow();
  });
  it("queries the exact numeric media identity after page and embed fail", async () => {
    vi.mocked(safeFetch)
      .mockRejectedValueOnce(new Error("page unavailable"))
      .mockRejectedValueOnce(new Error("embed unavailable"))
      .mockResolvedValueOnce(response(query()));
    const result = await extractInstagram({
      url: url + "?utm_source=ig_web_copy_link",
    });
    expect(result.diagnostics.sources).toEqual(["public_logged_out_query"]);
    const [endpoint, options] = vi.mocked(safeFetch).mock.calls[2];
    expect(endpoint).toBe("https://www.instagram.com/api/graphql");
    expect(options?.method).toBe("POST");
    expect(new URLSearchParams(options?.body).get("variables")).toBe(
      JSON.stringify({ media_id: post.pk }),
    );
  });
  it("keeps an existing successful embed without an extra query", async () => {
    vi.mocked(safeFetch)
      .mockRejectedValueOnce(new Error("page unavailable"))
      .mockResolvedValueOnce({
        bytes: Buffer.from(
          "<script>" +
            JSON.stringify({
              ...post,
              caption: { text: "Working embed" },
              id: post.pk,
              display_url: "https://image.cdninstagram.com/poster.jpg",
            }) +
            "</script>",
        ),
        mime: "text/html",
        url: url + "embed/captioned/",
      });
    const result = await extractInstagram({ url });
    expect(result.diagnostics.sources).toEqual(["public_embed"]);
    expect(vi.mocked(safeFetch)).toHaveBeenCalledTimes(2);
  });
  it("retains the unavailable error and propagates cancellation", async () => {
    vi.mocked(safeFetch).mockRejectedValue(new Error("unavailable"));
    await expect(extractInstagram({ url })).rejects.toThrow(
      "public content unavailable",
    );
    const controller = new AbortController();
    controller.abort(new Error("cancelled"));
    await expect(
      extractInstagram({ url }, { signal: controller.signal }),
    ).rejects.toThrow("cancelled");
    expect(vi.mocked(safeFetch)).toHaveBeenCalledTimes(4);
  });
});
