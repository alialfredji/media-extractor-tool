import { describe, expect, it, vi } from "vitest";
import { identifyXUrl, extractX, imageX, videoX, audioX } from "./index";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fetchBounded } from "@extractor/transport";
vi.mock("@extractor/transport", () => ({ fetchBounded: vi.fn() }));

describe("X URL identification", () => {
  it("canonicalizes a public status and rejects credentials and unrelated paths", () => {
    expect(
      identifyXUrl(
        "https://twitter.com/NASA/status/836215311909150720?ref=foo",
      ),
    ).toEqual({
      objectId: "836215311909150720",
      canonicalUrl: "https://x.com/i/status/836215311909150720",
    });
    for (const url of [
      "http://x.com/NASA/status/836215311909150720",
      "https://user:pass@x.com/NASA/status/836215311909150720",
      "https://x.com.evil.test/NASA/status/836215311909150720",
      "https://x.com/NASA/home",
    ])
      expect(() => identifyXUrl(url)).toThrow();
  });
});

describe("X normalization", () => {
  it("retains media supplied on an embedded parent post", async () => {
    vi.mocked(fetchBounded)
      .mockReset()
      .mockResolvedValueOnce({
        bytes: Buffer.from("{}"),
        mime: "application/json",
        url: "https://cdn.syndication.twimg.com/tweet-result?id=123456789012345678&lang=en&token=0",
      })
      .mockResolvedValueOnce({
        bytes: Buffer.from(
          JSON.stringify({
            code: 200,
            tweet: {
              id: "123456789012345678",
              media: { all: [] },
              replying_to_status: {
                id: "987654321012345678",
                text: "Parent",
                media: {
                  all: [
                    {
                      id: "parentpic",
                      type: "photo",
                      url: "https://pbs.twimg.com/media/parent.jpg",
                    },
                  ],
                },
              },
            },
          }),
        ),
        mime: "application/json",
        url: "https://api.fxtwitter.com/i/status/123456789012345678",
      });
    const x = await extractX({
      url: "https://x.com/i/status/123456789012345678",
    });
    expect(
      x.postContext?.find((item) => item.role === "parent")?.assetSourceIds,
    ).toEqual(["related:987654321012345678:parentpic:0"]);
    expect(
      x.assets.some(
        (asset) =>
          asset.source?.id === "related:987654321012345678:parentpic:0",
      ),
    ).toBe(true);
  });
  it("reports unavailable provider tombstones without inventing media", async () => {
    vi.mocked(fetchBounded).mockReset();
    vi.mocked(fetchBounded).mockResolvedValueOnce({
      bytes: Buffer.from("{}"),
      mime: "application/json",
      url: "https://cdn.syndication.twimg.com/tweet-result?id=123456789012345678&lang=en&token=0",
    });
    vi.mocked(fetchBounded).mockResolvedValueOnce({
      bytes: Buffer.from(
        JSON.stringify({
          code: 404,
          message: "NOT_FOUND",
          tweet: { type: "tombstone" },
        }),
      ),
      mime: "application/json",
      url: "https://api.fxtwitter.com/i/status/123456789012345678",
    });
    await expect(
      extractX({ url: "https://x.com/i/status/123456789012345678" }),
    ).rejects.toMatchObject({ code: "content_unavailable" });
  });
  it("retains full public article body from bounded FxTwitter enrichment", async () => {
    vi.mocked(fetchBounded).mockReset();
    vi.mocked(fetchBounded).mockResolvedValueOnce({
      bytes: Buffer.from(
        JSON.stringify({
          id_str: "123456789012345678",
          text: "Article link",
          user: { name: "Writer" },
          article: {
            id: "987654321012345678",
            title: "Article title",
            preview_text: "Preview",
          },
        }),
      ),
      mime: "application/json",
      url: "https://cdn.syndication.twimg.com/tweet-result?id=123456789012345678&lang=en&token=0",
    });
    vi.mocked(fetchBounded).mockResolvedValueOnce({
      bytes: Buffer.from(
        JSON.stringify({
          code: 200,
          tweet: {
            id: "123456789012345678",
            article: {
              id: "987654321012345678",
              title: "Article title",
              preview_text: "Preview",
              cover_media: {
                media_info: {
                  original_img_url: "https://pbs.twimg.com/media/cover.jpg",
                  original_img_width: 400,
                  original_img_height: 200,
                },
              },
              content: {
                blocks: [{ type: "unstyled", text: "Full article paragraph." }],
              },
            },
          },
        }),
      ),
      mime: "application/json",
      url: "https://api.fxtwitter.com/i/status/123456789012345678",
    });
    const x = await extractX({
      url: "https://x.com/i/status/123456789012345678",
    });
    expect(x.article).toMatchObject({
      id: "987654321012345678",
      title: "Article title",
      text: "Full article paragraph.",
    });
    expect(x.assets).toMatchObject([
      { kind: "image", url: "https://pbs.twimg.com/media/cover.jpg" },
    ]);
    expect(x.diagnostics.sources).toContain("FxTwitter article enrichment");
  });
  it("uses X syndication media and records primary provenance", async () => {
    vi.mocked(fetchBounded).mockReset();
    vi.mocked(fetchBounded).mockResolvedValueOnce({
      bytes: Buffer.from(
        JSON.stringify({
          id_str: "123456789012345678",
          text: "Syndicated",
          favorite_count: 3,
          user: { name: "Author", screen_name: "author" },
          mediaDetails: [
            {
              type: "photo",
              media_url_https: "https://pbs.twimg.com/media/photo.jpg",
              original_info: { width: 8, height: 4 },
            },
          ],
        }),
      ),
      mime: "application/json",
      url: "https://cdn.syndication.twimg.com/tweet-result?id=123456789012345678&lang=en&token=0",
    });
    const x = await extractX({
      url: "https://x.com/i/status/123456789012345678",
    });
    expect(x.providerData?.source).toBe("X syndication");
    expect(x.assets).toHaveLength(1);
    expect(x.assets[0].source?.owner).toBe("root");
    expect(fetchBounded).toHaveBeenCalledTimes(1);
  });
  it("keeps root and quoted media identities separate", async () => {
    vi.mocked(fetchBounded).mockReset();
    vi.mocked(fetchBounded).mockResolvedValueOnce({
      bytes: Buffer.from("{}"),
      mime: "application/json",
      url: "https://cdn.syndication.twimg.com/tweet-result?id=123456789012345678&lang=en&token=0",
    });
    vi.mocked(fetchBounded).mockResolvedValueOnce({
      bytes: Buffer.from(
        JSON.stringify({
          code: 200,
          tweet: {
            id: "123456789012345678",
            text: "Root",
            likes: 2,
            author: { name: "Author", screen_name: "author" },
            media: {
              all: [
                {
                  type: "photo",
                  id: "rootpic",
                  url: "https://pbs.twimg.com/media/root.jpg",
                  width: 1,
                  height: 1,
                  altText: "Root image",
                },
              ],
            },
            quote: {
              id: "987654321012345678",
              text: "Quote",
              media: {
                all: [
                  {
                    type: "photo",
                    id: "quotepic",
                    url: "https://pbs.twimg.com/media/quote.jpg",
                    width: 1,
                    height: 1,
                  },
                ],
              },
            },
          },
        }),
      ),
      mime: "application/json",
      url: "https://api.fxtwitter.com/i/status/123456789012345678",
    });
    const result = await extractX({
      url: "https://x.com/author/status/123456789012345678",
    });
    expect(result.assets.map((a) => a.source)).toEqual([
      { id: "root:123456789012345678:rootpic:0", owner: "root" },
      { id: "related:987654321012345678:quotepic:0", owner: "related" },
    ]);
    expect(result.assets[0].alt).toBe("Root image");
    expect(result.providerData?.quote).toMatchObject({
      id: "987654321012345678",
    });
  });
});

describe("selected acquisition", () => {
  it("rejects a real MP4 whose probed height exceeds its advertised 480p variant", async () => {
    const dir = await mkdtemp(join(tmpdir(), "x-height-"));
    const mediaUrl =
      "https://video.twimg.com/ext_tw_video/1/vid/320x180/mislabeled.mp4";
    const asset = {
      id: "a",
      source: { id: "root:123456789012345678:s0:0", owner: "root" as const },
      kind: "video" as const,
      videoVariants: [{ url: mediaUrl, height: 180, bitrate: 1 }],
      url: null,
      width: 320,
      height: 180,
      alt: null,
      mime: "video/mp4",
      actions: ["download" as const],
    };
    const bytes = await readFile(
      new URL("./fixtures/sample-720p.mp4", import.meta.url),
    );
    vi.mocked(fetchBounded)
      .mockReset()
      .mockResolvedValueOnce({ bytes, mime: "video/mp4", url: mediaUrl });
    try {
      await expect(
        videoX({
          url: "https://x.com/i/status/123456789012345678",
          asset,
          outputDir: dir,
          quality: "480p",
        }),
      ).rejects.toThrow(/resolution/i);
      expect(await readdir(dir)).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it("accepts real MP4 video with audio and rejects a local-file playlist labelled MP4", async () => {
    const dir = await mkdtemp(join(tmpdir(), "x-format-"));
    const mediaUrl =
      "https://video.twimg.com/ext_tw_video/1/vid/32x32/sample.mp4";
    const asset = {
      id: "a",
      source: { id: "root:123456789012345678:s0:0", owner: "root" as const },
      kind: "video" as const,
      videoVariants: [{ url: mediaUrl, height: 32, bitrate: 1 }],
      url: null,
      width: 32,
      height: 32,
      alt: null,
      mime: "video/mp4",
      actions: ["download" as const],
    };
    const bytes = await readFile(
      new URL("./fixtures/sample-av.mp4", import.meta.url),
    );
    vi.mocked(fetchBounded)
      .mockReset()
      .mockResolvedValueOnce({ bytes, mime: "video/mp4", url: mediaUrl });
    try {
      const file = await videoX({
        url: "https://x.com/i/status/123456789012345678",
        asset,
        outputDir: dir,
      });
      expect(file.width).toBe(32);
      expect(file.height).toBe(32);
      expect(await readFile(file.path)).toEqual(bytes);
      await rm(file.path);
      vi.mocked(fetchBounded).mockResolvedValueOnce({
        bytes,
        mime: "video/mp4",
        url: mediaUrl,
      });
      const audio = await audioX({
        url: "https://x.com/i/status/123456789012345678",
        asset,
        assetId: asset.id,
        outputDir: dir,
        signal: new AbortController().signal,
        maxBytes: 1_000_000,
        maxDuration: 10,
      });
      expect(audio.hasAudio).toBe(true);
      expect(audio.duration).toBeGreaterThan(0);
      await rm(audio.path!);
      const playlist = Buffer.from(
        '#EXTM3U\n#EXT-X-MAP:URI="file:///etc/passwd"\n#EXTINF:1,\nfile:///etc/passwd\n',
      );
      vi.mocked(fetchBounded).mockResolvedValueOnce({
        bytes: playlist,
        mime: "video/mp4",
        url: mediaUrl,
      });
      await expect(
        videoX({
          url: "https://x.com/i/status/123456789012345678",
          asset,
          outputDir: dir,
        }),
      ).rejects.toThrow("Invalid X MP4 content");
      expect(await readdir(dir)).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it("rejects a custom port on a media host before fetching", async () => {
    vi.mocked(fetchBounded).mockReset();
    vi.mocked(fetchBounded).mockImplementation(async (url, options) => {
      options.validateUrl(url);
      throw new Error("unexpected fetch");
    });
    await expect(
      imageX("https://pbs.twimg.com:8443/media/p.jpg"),
    ).rejects.toThrow("Unsafe X media destination");
    expect(fetchBounded).toHaveBeenCalledTimes(1);
  });
  it("does not exceed a requested resolution when every variant is larger", async () => {
    vi.mocked(fetchBounded).mockReset();
    vi.mocked(fetchBounded).mockResolvedValueOnce({
      bytes: Buffer.from(
        JSON.stringify({
          id_str: "123456789012345678",
          mediaDetails: [
            {
              type: "video",
              video_info: {
                variants: [
                  {
                    content_type: "video/mp4",
                    url: "https://video.twimg.com/ext_tw_video/1/vid/1280x720/movie.mp4",
                  },
                ],
              },
            },
          ],
        }),
      ),
      mime: "application/json",
      url: "https://cdn.syndication.twimg.com/tweet-result?id=123456789012345678&lang=en&token=0",
    });
    const asset = {
      id: "a",
      source: { id: "root:123456789012345678:s0:0", owner: "root" as const },
      kind: "video" as const,
      url: null,
      width: null,
      height: null,
      alt: null,
      mime: "video/mp4",
      actions: ["download" as const],
    };
    await expect(
      videoX({
        url: "https://x.com/i/status/123456789012345678",
        asset,
        outputDir: tmpdir(),
        quality: "480p",
      }),
    ).rejects.toThrow(/resolution|variant/i);
    expect(fetchBounded).toHaveBeenCalledTimes(1);
  });
  it("keeps the selected syndication video when a later provider changes IDs and order", async () => {
    vi.mocked(fetchBounded).mockReset();
    const selected =
      "https://video.twimg.com/ext_tw_video/111/vid/320x180/selected.mp4";
    vi.mocked(fetchBounded).mockResolvedValueOnce({
      bytes: Buffer.from(
        JSON.stringify({
          id_str: "123456789012345678",
          mediaDetails: [
            {
              type: "video",
              video_info: {
                variants: [{ content_type: "video/mp4", url: selected }],
              },
            },
            {
              type: "video",
              video_info: {
                variants: [
                  {
                    content_type: "video/mp4",
                    url: "https://video.twimg.com/ext_tw_video/222/vid/320x180/sibling.mp4",
                  },
                ],
              },
            },
          ],
        }),
      ),
      mime: "application/json",
      url: "https://cdn.syndication.twimg.com/tweet-result?id=123456789012345678&lang=en&token=0",
    });
    const extracted = await extractX({
      url: "https://x.com/i/status/123456789012345678",
    });
    vi.mocked(fetchBounded).mockResolvedValueOnce({
      bytes: Buffer.from("{}"),
      mime: "application/json",
      url: "https://cdn.syndication.twimg.com/tweet-result?id=123456789012345678&lang=en&token=0",
    });
    vi.mocked(fetchBounded).mockResolvedValueOnce({
      bytes: Buffer.from(
        JSON.stringify({
          code: 200,
          tweet: {
            id: "123456789012345678",
            media: {
              all: [
                {
                  id: "different",
                  type: "video",
                  url: "https://video.twimg.com/ext_tw_video/222/vid/320x180/sibling.mp4",
                  formats: [
                    {
                      container: "mp4",
                      url: "https://video.twimg.com/ext_tw_video/222/vid/320x180/sibling.mp4",
                    },
                  ],
                },
              ],
            },
          },
        }),
      ),
      mime: "application/json",
      url: "https://api.fxtwitter.com/i/status/123456789012345678",
    });
    vi.mocked(fetchBounded).mockResolvedValueOnce({
      bytes: Buffer.from("bad-media"),
      mime: "video/mp4",
      url: selected,
    });
    const dir = await mkdtemp(join(tmpdir(), "x-identity-"));
    try {
      await expect(
        videoX({
          url: extracted.canonicalUrl,
          asset: extracted.assets[0],
          outputDir: dir,
        }),
      ).rejects.toThrow("Invalid X MP4 content");
      expect(vi.mocked(fetchBounded).mock.calls.at(-1)?.[0]).toBe(selected);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it("rejects malformed quality before downloading any media", async () => {
    vi.mocked(fetchBounded).mockReset();
    vi.mocked(fetchBounded).mockResolvedValueOnce({
      bytes: Buffer.from(
        JSON.stringify({
          id_str: "123456789012345678",
          mediaDetails: [
            {
              type: "video",
              video_info: {
                variants: [
                  {
                    content_type: "video/mp4",
                    url: "https://video.twimg.com/amplify_video/1/vid/320x180/movie.mp4",
                  },
                ],
              },
            },
          ],
        }),
      ),
      mime: "application/json",
      url: "https://cdn.syndication.twimg.com/tweet-result?id=123456789012345678&lang=en&token=0",
    });
    const asset = {
      id: "public",
      source: { id: "root:123456789012345678:s0:0", owner: "root" as const },
      kind: "video" as const,
      url: null,
      width: null,
      height: null,
      alt: null,
      mime: "video/mp4",
      actions: ["download" as const],
    };
    await expect(
      videoX({
        url: "https://x.com/i/status/123456789012345678",
        asset,
        outputDir: tmpdir(),
        quality: "480px",
      }),
    ).rejects.toThrow("Invalid X video quality");
    expect(fetchBounded).not.toHaveBeenCalled();
  });
  it("rejects unsafe image and redirected media destinations", async () => {
    vi.mocked(fetchBounded).mockReset();
    vi.mocked(fetchBounded).mockImplementation(async (url, options) => {
      options.validateUrl(url);
      options.validateUrl("https://127.0.0.1/media/private.jpg");
      throw new Error("blocked");
    });
    await expect(
      imageX("https://pbs.twimg.com/media/photo.jpg"),
    ).rejects.toThrow("Unsafe X media destination");
    await expect(
      imageX("https://pbs.twimg.com.evil.test/media/photo.jpg"),
    ).rejects.toThrow("Unsafe X media destination");
  });
  it("honors pre-cancellation before network acquisition", async () => {
    vi.mocked(fetchBounded).mockReset();
    const controller = new AbortController();
    controller.abort();
    await expect(
      videoX({
        url: "https://x.com/i/status/123456789012345678",
        asset: {
          id: "public",
          source: { id: "root:123456789012345678:s0:0", owner: "root" },
          kind: "video",
          url: null,
          width: null,
          height: null,
          alt: null,
          mime: "video/mp4",
          actions: ["download"],
        },
        outputDir: tmpdir(),
        signal: controller.signal,
      }),
    ).rejects.toThrow();
    expect(fetchBounded).not.toHaveBeenCalled();
  });
  it("uses stored source identity after the service remaps public asset ID", async () => {
    const dir = await mkdtemp(join(tmpdir(), "x-red-"));
    try {
      vi.mocked(fetchBounded).mockReset();
      vi.mocked(fetchBounded).mockResolvedValueOnce({
        bytes: Buffer.from("{}"),
        mime: "application/json",
        url: "https://cdn.syndication.twimg.com/tweet-result?id=123456789012345678&lang=en&token=0",
      });
      vi.mocked(fetchBounded).mockResolvedValueOnce({
        bytes: Buffer.from(
          JSON.stringify({
            code: 200,
            tweet: {
              id: "123456789012345678",
              media: {
                all: [
                  {
                    type: "video",
                    id: "movie",
                    url: "https://video.twimg.com/amplify_video/1/vid/avc1/320x180/movie.mp4",
                    formats: [
                      {
                        container: "mp4",
                        bitrate: 1,
                        url: "https://video.twimg.com/amplify_video/1/vid/avc1/320x180/movie.mp4",
                      },
                      {
                        container: "mp4",
                        bitrate: 100,
                        url: "https://video.twimg.com/amplify_video/1/vid/avc1/1920x1080/movie.mp4",
                      },
                    ],
                  },
                ],
              },
            },
          }),
        ),
        mime: "application/json",
        url: "https://api.fxtwitter.com/i/status/123456789012345678",
      });
      vi.mocked(fetchBounded).mockResolvedValueOnce({
        bytes: Buffer.from("bad-media"),
        mime: "video/mp4",
        url: "https://video.twimg.com/amplify_video/1/vid/avc1/320x180/movie.mp4",
      });
      await expect(
        videoX({
          url: "https://x.com/i/status/123456789012345678",
          outputDir: dir,
          quality: "480p",
          asset: {
            id: "service-uuid",
            source: { id: "root:123456789012345678:movie:0", owner: "root" },
            kind: "video",
            url: null,
            width: null,
            height: null,
            alt: null,
            mime: "video/mp4",
            actions: ["download"],
          },
        }),
      ).rejects.toThrow("Invalid X MP4 content");
      expect(fetchBounded).toHaveBeenCalledTimes(3);
      expect(vi.mocked(fetchBounded).mock.calls[2][0]).toContain("320x180");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it("removes an invalid probed MP4 from its contained output directory", async () => {
    const dir = await mkdtemp(join(tmpdir(), "x-probe-"));
    try {
      vi.mocked(fetchBounded).mockReset();
      vi.mocked(fetchBounded).mockResolvedValueOnce({
        bytes: Buffer.from(
          JSON.stringify({
            id_str: "123456789012345678",
            mediaDetails: [
              {
                type: "video",
                video_info: {
                  variants: [
                    {
                      content_type: "video/mp4",
                      url: "https://video.twimg.com/amplify_video/1/vid/320x180/movie.mp4",
                    },
                  ],
                },
              },
            ],
          }),
        ),
        mime: "application/json",
        url: "https://cdn.syndication.twimg.com/tweet-result?id=123456789012345678&lang=en&token=0",
      });
      vi.mocked(fetchBounded).mockResolvedValueOnce({
        bytes: Buffer.from("0000ftypinvalid"),
        mime: "video/mp4",
        url: "https://video.twimg.com/amplify_video/1/vid/320x180/movie.mp4",
      });
      await expect(
        videoX({
          url: "https://x.com/i/status/123456789012345678",
          asset: {
            id: "public",
            source: { id: "root:123456789012345678:s0:0", owner: "root" },
            kind: "video",
            url: null,
            width: null,
            height: null,
            alt: null,
            mime: "video/mp4",
            actions: ["download"],
          },
          outputDir: dir,
        }),
      ).rejects.toThrow(
        /Invalid or timed-out X media|X media probe unavailable/,
      );
      expect(await readdir(dir)).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
