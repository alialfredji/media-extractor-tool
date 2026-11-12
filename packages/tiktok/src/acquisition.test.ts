import { afterEach, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fetchBounded } from "@extractor/transport";
import {
  acquireTikTokAudio,
  downloadTikTokVideo,
  extractTikTok,
} from "./index";

vi.mock("@extractor/transport", async (original) => ({
  ...(await original<typeof import("@extractor/transport")>()),
  fetchBounded: vi.fn(),
}));
const root = mkdtempSync(join(tmpdir(), "tiktok-acquisition-test-"));
afterEach(() => vi.mocked(fetchBounded).mockReset());
const url = "https://www.tiktok.com/@maker/video/6718335390845095173";
const asset = {
  id: "remapped-public-id",
  kind: "video" as const,
  source: { id: "6718335390845095173", owner: "root" as const },
  url: "https://v16-webapp-prime.tiktok.com/video/a",
  width: null,
  height: null,
  alt: null,
  mime: "video/mp4",
  actions: ["download" as const],
};

it("downloads and fully decodes the exact selected source, then acquires its audio", async () => {
  const sample = join(root, "sample.mp4");
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=c=black:s=16x16:r=5:d=1",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:duration=1",
    "-c:v",
    "mpeg4",
    "-c:a",
    "aac",
    "-shortest",
    "-y",
    sample,
  ]);
  const bytes = readFileSync(sample);
  vi.mocked(fetchBounded).mockResolvedValue({
    bytes,
    mime: "video/mp4",
    url: asset.url!,
  });
  const outputDir = join(root, "output");
  const downloaded = await downloadTikTokVideo({
    url,
    asset,
    outputDir,
    maxBytes: 1_000_000,
    quality: "best",
  });
  expect(downloaded.size).toBe(bytes.length);
  expect(downloaded.mime).toBe("video/mp4");
  expect(readFileSync(downloaded.path).subarray(4, 8).toString()).toBe("ftyp");
  const audio = await acquireTikTokAudio({
    url,
    asset,
    assetId: asset.id,
    outputDir,
    signal: new AbortController().signal,
    maxBytes: 1_000_000,
    maxDuration: 5,
  });
  expect(audio.hasAudio).toBe(true);
  expect(audio.duration).toBeGreaterThan(0);
  await expect(
    downloadTikTokVideo({
      url,
      asset: { ...asset, source: { id: "different", owner: "root" } },
      outputDir,
    }),
  ).rejects.toThrow("does not belong");
  rmSync(root, { recursive: true, force: true });
});

it("decodes an ordinary large MP4 whose moov box follows the media", async () => {
  const directory = mkdtempSync(join(tmpdir(), "tiktok-late-moov-"));
  try {
    const sample = join(directory, "source.mp4");
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=s=640x360:r=30:d=4",
      "-c:v",
      "mpeg4",
      "-q:v",
      "2",
      "-y",
      sample,
    ]);
    const bytes = readFileSync(sample);
    expect(bytes.length).toBeGreaterThan(400_000);
    expect(bytes.indexOf(Buffer.from("moov"))).toBeGreaterThan(
      bytes.indexOf(Buffer.from("mdat")),
    );
    vi.mocked(fetchBounded).mockResolvedValue({
      bytes,
      mime: "video/mp4",
      url: asset.url!,
    });
    const result = await downloadTikTokVideo({
      url,
      asset,
      outputDir: directory,
    });
    expect(readFileSync(result.path)).toEqual(bytes);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it("accepts bounded extended and zero-to-EOF MP4 box sizes", async () => {
  const directory = mkdtempSync(join(tmpdir(), "tiktok-box-sizes-"));
  try {
    const sample = join(directory, "source.mp4");
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=c=black:s=16x16:r=5:d=1",
      "-c:v",
      "mpeg4",
      "-movflags",
      "+faststart",
      "-y",
      sample,
    ]);
    const original = readFileSync(sample);
    const extraBox = Buffer.alloc(24);
    extraBox.writeUInt32BE(1, 0);
    extraBox.write("free", 4);
    extraBox.writeBigUInt64BE(24n, 8);
    const extended = Buffer.concat([original, extraBox]);
    const mdat = original.indexOf(Buffer.from("mdat")) - 4;
    expect(mdat).toBeGreaterThan(original.readUInt32BE(0));
    const toEof = Buffer.from(original);
    toEof.writeUInt32BE(0, mdat);
    for (const bytes of [extended, toEof]) {
      vi.mocked(fetchBounded).mockResolvedValue({
        bytes,
        mime: "video/mp4",
        url: asset.url!,
      });
      const result = await downloadTikTokVideo({
        url,
        asset,
        outputDir: directory,
      });
      expect(readFileSync(result.path)).toEqual(bytes);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it("rejects truncated, overflowing and non-media MP4 box layouts", async () => {
  const directory = mkdtempSync(join(tmpdir(), "tiktok-bad-boxes-"));
  try {
    const sample = join(directory, "source.mp4");
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=c=black:s=16x16:r=5:d=1",
      "-c:v",
      "mpeg4",
      "-y",
      sample,
    ]);
    const original = readFileSync(sample);
    const overflow = Buffer.from(original);
    overflow.writeUInt32BE(1, 0);
    overflow.writeBigUInt64BE(2n ** 64n - 1n, 8);
    const ftypOnly = original.subarray(0, original.readUInt32BE(0));
    const many = Buffer.concat([
      original,
      ...Array.from({ length: 10_001 }, () => {
        const box = Buffer.alloc(8);
        box.writeUInt32BE(8, 0);
        box.write("free", 4);
        return box;
      }),
    ]);
    for (const bytes of [overflow, original.subarray(0, -1), ftypOnly, many]) {
      vi.mocked(fetchBounded).mockResolvedValue({
        bytes,
        mime: "video/mp4",
        url: asset.url!,
      });
      await expect(
        downloadTikTokVideo({ url, asset, outputDir: directory }),
      ).rejects.toThrow();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it("reports no audio and rejects cancelled acquisition without retaining output", async () => {
  const directory = mkdtempSync(join(tmpdir(), "tiktok-no-audio-"));
  try {
    const sample = join(directory, "silent.mp4");
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=c=black:s=16x16:r=5:d=1",
      "-c:v",
      "mpeg4",
      "-y",
      sample,
    ]);
    vi.mocked(fetchBounded).mockResolvedValue({
      bytes: readFileSync(sample),
      mime: "video/mp4",
      url: asset.url!,
    });
    const result = await acquireTikTokAudio({
      url,
      asset,
      assetId: asset.id,
      outputDir: directory,
      signal: new AbortController().signal,
      maxBytes: 1_000_000,
      maxDuration: 5,
    });
    expect(result).toMatchObject({ path: null, hasAudio: false });
    const controller = new AbortController();
    controller.abort();
    await expect(
      acquireTikTokAudio({
        url,
        asset,
        assetId: asset.id,
        outputDir: directory,
        signal: controller.signal,
        maxBytes: 1_000_000,
        maxDuration: 5,
      }),
    ).rejects.toThrow();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it("rejects a MIME-disguised playlist before a child can read nested resources", async () => {
  const directory = mkdtempSync(join(tmpdir(), "tiktok-playlist-"));
  try {
    const secret = join(directory, "not-media.txt");
    const marker = "FOREIGN_LOCAL_CONTENT";
    const { writeFileSync, readdirSync } = await import("node:fs");
    writeFileSync(secret, marker);
    const playlist = `#EXTM3U\n#EXT-X-VERSION:3\n#EXTINF:1,\nfile://${secret}\n#EXTINF:1,\nhttps://outside.example/private.ts\n#EXT-X-ENDLIST\n`;
    vi.mocked(fetchBounded).mockResolvedValue({
      bytes: Buffer.from(playlist),
      mime: "video/mp4",
      url: asset.url!,
    });
    await expect(
      downloadTikTokVideo({ url, asset, outputDir: directory }),
    ).rejects.toThrow("signature");
    expect(vi.mocked(fetchBounded)).toHaveBeenCalledTimes(1);
    expect(readdirSync(directory).sort()).toEqual(["not-media.txt"]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it("does not attach a foreign embedded subtitle to a matching oEmbed post", async () => {
  const requested = "6718335390845095173";
  const foreign = "6718335390845095174";
  const subtitleUrl = "https://p16-common-sign.tiktokcdn-eu.com/foreign.vtt";
  const item = {
    id: foreign,
    video: { subtitleInfos: [{ LanguageCodeName: "en", Url: subtitleUrl }] },
  };
  const html = `<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({ __DEFAULT_SCOPE__: { "webapp.video-detail": { statusCode: 0, itemInfo: { itemStruct: item } } } })}</script>`;
  vi.mocked(fetchBounded)
    .mockResolvedValueOnce({ bytes: Buffer.from(html), mime: "text/html", url })
    .mockResolvedValueOnce({
      bytes: Buffer.from(
        JSON.stringify({
          embed_product_id: requested,
          title: "Own post",
          author_name: "Maker",
        }),
      ),
      mime: "application/json",
      url: "https://www.tiktok.com/oembed",
    })
    .mockResolvedValueOnce({
      bytes: Buffer.from(
        "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nFOREIGN CAPTION",
      ),
      mime: "text/vtt",
      url: subtitleUrl,
    });
  const result = await extractTikTok({ url });
  expect(result.transcript.state).toBe("unavailable");
  expect(JSON.stringify(result)).not.toContain("FOREIGN CAPTION");
  expect(vi.mocked(fetchBounded)).toHaveBeenCalledTimes(2);
});

it.each([
  ["video/webm", "webm", "libvpx", "webm"],
  ["video/quicktime", "mov", "mpeg4", "mov"],
] as const)(
  "returns verified %s bytes with a matching %s file",
  async (mime, ext, codec, expectedExt) => {
    const directory = mkdtempSync(join(tmpdir(), "tiktok-format-"));
    try {
      const sample = join(directory, `source.${ext}`);
      execFileSync("ffmpeg", [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "color=c=black:s=16x16:r=5:d=1",
        "-c:v",
        codec,
        "-y",
        sample,
      ]);
      const bytes = readFileSync(sample);
      vi.mocked(fetchBounded).mockResolvedValue({
        bytes,
        mime,
        url: asset.url!,
      });
      const result = await downloadTikTokVideo({
        url,
        asset,
        outputDir: directory,
      });
      expect(result.mime).toBe(mime);
      expect(result.path.endsWith(`.${expectedExt}`)).toBe(true);
      expect(readFileSync(result.path)).toEqual(bytes);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  },
);
