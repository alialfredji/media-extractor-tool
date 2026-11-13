import { describe, expect, it, vi } from "vitest";
import {
  downloadThreadsVideo,
  acquireThreadsAudio,
  validateThreadsUrl,
} from "./index";
import type { Asset } from "@extractor/contracts";
import { fetchBounded } from "@extractor/transport";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

vi.mock("@extractor/transport", async (original) => ({
  ...(await original<typeof import("@extractor/transport")>()),
  fetchBounded: vi.fn(),
}));
const mockedFetch = vi.mocked(fetchBounded);

function mp4(withAudio: boolean) {
  return execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=c=red:s=64x64:r=2:d=1",
      ...(withAudio
        ? ["-f", "lavfi", "-i", "sine=frequency=440:duration=1"]
        : []),
      "-c:v",
      "mpeg4",
      ...(withAudio ? ["-c:a", "aac", "-shortest"] : []),
      "-movflags",
      "+frag_keyframe+empty_moov",
      "-f",
      "mp4",
      "pipe:1",
    ],
    { maxBuffer: 2 * 1024 * 1024 },
  );
}

function respond(bytes: Buffer) {
  mockedFetch.mockResolvedValue({ bytes, mime: "video/mp4" } as Awaited<
    ReturnType<typeof fetchBounded>
  >);
}

const asset: Asset = {
  id: "public-id",
  kind: "video",
  source: { id: "ABC123:1", owner: "root" },
  url: "https://instagram.fbcdn.net/o1/v/t16/source.mp4",
  width: null,
  height: null,
  alt: null,
  mime: null,
  actions: ["download"],
};

describe("Threads selected source acquisition boundary", () => {
  it("describes a refused quality as an available public rendition", async () => {
    await expect(
      downloadThreadsVideo({
        url: "https://www.threads.com/@alice/post/ABC123",
        asset,
        outputDir: "/tmp",
        quality: "720p",
      }),
    ).rejects.toThrow(/public Threads embed rendition/);
  });
  it("rejects an MP4 external data reference and a disguised playlist before probing", async () => {
    const dir = await mkdtemp(join(tmpdir(), "threads-malformed-"));
    try {
      const original = mp4(true);
      const external = Buffer.from(original);
      const urlAtom = external.indexOf(Buffer.from("url "));
      expect(urlAtom).toBeGreaterThan(0);
      external[urlAtom + 7] = 0; // data-reference flags: no longer self-contained
      for (const bytes of [
        external,
        Buffer.concat([
          original.subarray(0, 24),
          Buffer.from("#EXTM3U\nfile:///etc/passwd\n"),
        ]),
      ]) {
        respond(bytes);
        await expect(
          downloadThreadsVideo({
            url: "https://www.threads.com/@alice/post/ABC123",
            asset,
            outputDir: dir,
            maxBytes: 2_000_000,
          }),
        ).rejects.toThrow();
        expect(await readdir(dir)).toEqual([]);
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it("rejects an audio-only MP4 labelled as video and a mismatched MIME label", async () => {
    const dir = await mkdtemp(join(tmpdir(), "threads-mismatch-"));
    try {
      const audioOnly = execFileSync("ffmpeg", [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=1",
        "-c:a",
        "aac",
        "-movflags",
        "+frag_keyframe+empty_moov",
        "-f",
        "mp4",
        "pipe:1",
      ]);
      respond(audioOnly);
      await expect(
        downloadThreadsVideo({
          url: "https://www.threads.com/@alice/post/ABC123",
          asset,
          outputDir: dir,
          maxBytes: 2_000_000,
        }),
      ).rejects.toThrow();
      mockedFetch.mockResolvedValue({
        bytes: mp4(true),
        mime: "audio/mp4",
      } as Awaited<ReturnType<typeof fetchBounded>>);
      await expect(
        downloadThreadsVideo({
          url: "https://www.threads.com/@alice/post/ABC123",
          asset,
          outputDir: dir,
          maxBytes: 2_000_000,
        }),
      ).rejects.toThrow();
      expect(await readdir(dir)).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it("acquires only the selected MP4 audio and reports video without audio", async () => {
    const dir = await mkdtemp(join(tmpdir(), "threads-audio-"));
    try {
      const signal = new AbortController().signal;
      respond(mp4(true));
      const audio = await acquireThreadsAudio({
        url: "https://www.threads.com/@alice/post/ABC123",
        asset,
        assetId: asset.id,
        outputDir: dir,
        signal,
        maxBytes: 2_000_000,
        maxDuration: 10,
      });
      expect(audio.hasAudio).toBe(true);
      expect(audio.duration).toBeGreaterThan(0);
      expect((await readFile(audio.path!)).length).toBeGreaterThan(100);
      respond(mp4(false));
      const silent = await acquireThreadsAudio({
        url: "https://www.threads.com/@alice/post/ABC123",
        asset,
        assetId: asset.id,
        outputDir: dir,
        signal,
        maxBytes: 2_000_000,
        maxDuration: 10,
      });
      expect(silent).toMatchObject({ hasAudio: false, path: null });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it("rejects media URLs outside the video CDN path", () => {
    expect(() =>
      validateThreadsUrl("https://instagram.fbcdn.net/ajax/private", "video"),
    ).toThrow();
    expect(() =>
      validateThreadsUrl("http://instagram.fbcdn.net/o1/v/t16/a.mp4", "video"),
    ).toThrow();
  });
  it("rejects related or mismatched selected media before fetching", async () => {
    const input = {
      url: "https://www.threads.com/@alice/post/ABC123",
      outputDir: "/tmp",
      maxBytes: 1024,
      quality: "best" as const,
    };
    await expect(
      downloadThreadsVideo({
        ...input,
        asset: { ...asset, source: { id: "DIFFERENT:1", owner: "root" } },
      }),
    ).rejects.toThrow();
    await expect(
      downloadThreadsVideo({
        ...input,
        asset: { ...asset, source: { id: "ABC123:1", owner: "related" } },
      }),
    ).rejects.toThrow();
    await expect(
      downloadThreadsVideo({
        ...input,
        asset: { ...asset, url: "https://evil.test/o1/v/t16/a.mp4" },
      }),
    ).rejects.toThrow();
    await expect(
      downloadThreadsVideo({ ...input, asset: { ...asset, url: null } }),
    ).rejects.toThrow();
  });
  it("downloads an explicitly selected audio-only MP4 with audio MIME", async () => {
    const dir = await mkdtemp(join(tmpdir(), "threads-audio-only-"));
    try {
      const bytes = execFileSync("ffmpeg", [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=500:duration=0.2",
        "-c:a",
        "aac",
        "-f",
        "mp4",
        "-movflags",
        "frag_keyframe+empty_moov",
        "pipe:1",
      ]);
      mockedFetch.mockResolvedValue({
        bytes,
        mime: "audio/mp4",
        url: asset.url!,
      });
      const result = await downloadThreadsVideo({
        url: "https://www.threads.com/@alice/post/ABC123",
        asset: { ...asset, kind: "audio" },
        outputDir: dir,
        maxBytes: 2000000,
      });
      expect(result.mime).toBe("audio/mp4");
      expect(result.width).toBeNull();
      expect(result.size).toBe(bytes.length);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

it.each([
  ["mp3", "libmp3lame", "audio/mpeg"],
  ["ogg", "libvorbis", "audio/ogg"],
  ["wav", "pcm_s16le", "audio/wav"],
])("retrieves and decodes selected %s audio", async (format, codec, mime) => {
  const directory = await mkdtemp(join(tmpdir(), "threads-audio-format-"));
  try {
    const bytes = execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=500:duration=0.5",
      "-c:a",
      codec,
      "-f",
      format,
      "pipe:1",
    ]);
    mockedFetch.mockResolvedValue({ bytes, mime, url: asset.url! });
    const selected = { ...asset, kind: "audio" as const };
    const downloaded = await downloadThreadsVideo({
      url: "https://www.threads.com/@alice/post/ABC123",
      asset: selected,
      outputDir: directory,
      maxBytes: 2000000,
    });
    expect(downloaded.mime).toBe(mime);
    expect(downloaded.size).toBe(bytes.length);
    const audio = await acquireThreadsAudio({
      url: "https://www.threads.com/@alice/post/ABC123",
      asset: selected,
      assetId: selected.id,
      outputDir: directory,
      signal: new AbortController().signal,
      maxBytes: 2000000,
      maxDuration: 10,
    });
    expect(audio.hasAudio).toBe(true);
    expect(audio.duration).toBeGreaterThan(0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
