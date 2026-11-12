import { describe, expect, it } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  downloadInstagramVideo,
  parseEmbed,
  resolveSelectedVideo,
  resolveSelectedImage,
  probeInstagramVideo,
  validateInstagramDestination,
} from "./adapter";

const root = {
  id: "100",
  shortcode: "Post123",
  __typename: "GraphSidecar",
  owner: { username: "example" },
  edge_media_to_caption: { edges: [{ node: { text: "A caption" } }] },
  edge_media_to_comment: { count: 4 },
  edge_liked_by: { count: 8 },
  edge_sidecar_to_children: {
    edges: [
      {
        node: {
          id: "101",
          is_video: false,
          display_url: "https://scontent.cdninstagram.com/v/first.jpg",
          accessibility_caption: "First",
        },
      },
      {
        node: {
          id: "102",
          is_video: true,
          display_url: "https://scontent.cdninstagram.com/v/second.jpg",
          video_url: "https://scontent.cdninstagram.com/v/second.mp4",
        },
      },
      {
        node: {
          id: "103",
          is_video: true,
          display_url: "https://scontent.cdninstagram.com/v/third.jpg",
          video_url: "https://scontent.cdninstagram.com/v/third.mp4",
        },
      },
    ],
  },
};
const embed = (node: unknown) =>
  `<script>"contextJSON":${JSON.stringify(JSON.stringify({ gql_data: { shortcode_media: node } }))}</script>`;

describe("public embed normalization", () => {
  it("accepts a real MP4 with audio and rejects a playlist that references another file", async () => {
    const valid = await probeInstagramVideo(
      resolve("packages/instagram/testdata/video-audio.mp4"),
    );
    expect(valid.hasAudio).toBe(true);
    expect(valid.duration).toBeGreaterThan(1);
    const dir = await mkdtemp(join(tmpdir(), "instagram-probe-"));
    try {
      const path = join(dir, "fake.mp4");
      await writeFile(
        path,
        "0000ftyp\n#EXTM3U\n#EXTINF:1,\nfile:///etc/passwd\n",
      );
      await expect(probeInstagramVideo(path)).rejects.toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it("allows the observed signed video path shape", () => {
    expect(
      validateInstagramDestination(
        "https://scontent.cdninstagram.com/o1/v/t16/clip.mp4?oh=signed",
        "media",
      ).pathname,
    ).toBe("/o1/v/t16/clip.mp4");
  });
  it("keeps carousel order and distinct source identity", () => {
    const value = parseEmbed(
      embed(root),
      "https://www.instagram.com/p/Post123/",
    );
    expect(
      value.assets.map((asset) => [asset.kind, asset.source?.id, asset.alt]),
    ).toEqual([
      ["image", "101", "First"],
      ["video", "102", null],
      ["thumbnail", "102", null],
      ["video", "103", null],
      ["thumbnail", "103", null],
    ]);
    expect(value.description).toBe("A caption");
    expect(value.counts.likes).toBe(8);
    expect(value.assets[1].url).toBeNull();
  });
  it("resolves only the selected stored video source", () => {
    expect(
      resolveSelectedVideo(
        embed(root),
        "https://www.instagram.com/p/Post123/",
        { id: "103", owner: "root" },
      ),
    ).toBe("https://scontent.cdninstagram.com/v/third.mp4");
    expect(() =>
      resolveSelectedVideo(
        embed(root),
        "https://www.instagram.com/p/Post123/",
        { id: "103", owner: "related" },
      ),
    ).toThrow();
    expect(() =>
      resolveSelectedVideo(
        embed(root),
        "https://www.instagram.com/p/Post123/",
        { id: "999", owner: "root" },
      ),
    ).toThrow();
  });
  it("refreshes only the selected image and fails when it disappears", () => {
    expect(
      resolveSelectedImage(
        embed(root),
        "https://www.instagram.com/p/Post123/",
        { id: "101", owner: "root" },
      ),
    ).toBe("https://scontent.cdninstagram.com/v/first.jpg");
    expect(() =>
      resolveSelectedImage(
        embed(root),
        "https://www.instagram.com/p/Post123/",
        { id: "999", owner: "root" },
      ),
    ).toThrow(/unavailable/i);
  });
  it("does not advertise an image action for a child with only video_url", () => {
    const node = {
      ...root,
      edge_sidecar_to_children: {
        edges: [
          {
            node: {
              id: "104",
              is_video: false,
              video_url: "https://scontent.cdninstagram.com/v/only.mp4",
            },
          },
        ],
      },
    };
    const asset = parseEmbed(
      embed(node),
      "https://www.instagram.com/p/Post123/",
    ).assets[0];
    expect(asset.actions).toEqual([]);
    expect(asset.url).toBeNull();
  });
  it("rejects an unavailable quality before acquisition", async () => {
    const asset = parseEmbed(
      embed(root),
      "https://www.instagram.com/p/Post123/",
    ).assets[1];
    await expect(
      downloadInstagramVideo({
        url: "https://www.instagram.com/p/Post123/",
        asset,
        outputDir: "/unused",
        quality: "480p",
      }),
    ).rejects.toThrow(/quality/i);
  });
  it("retains exposed duration for one video", () => {
    const single = {
      id: "102",
      shortcode: "Post123",
      is_video: true,
      display_url: "https://scontent.cdninstagram.com/v/cover.jpg",
      video_url: "https://scontent.cdninstagram.com/o1/v/clip.mp4",
      video_duration: 12.5,
    };
    expect(
      parseEmbed(embed(single), "https://www.instagram.com/p/Post123/")
        .duration,
    ).toBe(12.5);
  });

  it("rejects mismatched identity and missing media", () => {
    expect(() =>
      parseEmbed(
        embed({ ...root, shortcode: "Other" }),
        "https://www.instagram.com/p/Post123/",
      ),
    ).toThrow();
    expect(() =>
      parseEmbed(
        embed({ ...root, edge_sidecar_to_children: { edges: [] } }),
        "https://www.instagram.com/p/Post123/",
      ),
    ).toThrow();
  });

  it.each([
    "https://127.0.0.1/a",
    "https://scontent.cdninstagram.com.evil.test/a",
    "http://scontent.cdninstagram.com/a",
    "https://scontent.cdninstagram.com:444/a",
    "https://user@scontent.cdninstagram.com/a",
    "https://www.instagram.com/private",
  ])("rejects unsafe derived URL %s", (url) => {
    expect(() => validateInstagramDestination(url, "media")).toThrow();
  });
});
