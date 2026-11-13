import { expect, it, vi } from "vitest";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runMediaCommand } from "@extractor/youtube";
import { downloadVideo, acquireAudio, selectVideoSource } from "./media";
import { parseInstagramPage } from "./index";
import { safeFetch } from "./network";

vi.mock("./network", async (original) => ({
  ...(await original<typeof import("./network")>()),
  safeFetch: vi.fn(),
}));
it("acquires exact selected video bytes, local playback probe, no-audio and duration boundaries", async () => {
  const root = await mkdtemp(join(tmpdir(), "instagram-media-"));
  try {
    const paths = [join(root, "a.mp4"), join(root, "b.mp4")];
    for (const [i, path] of paths.entries())
      await runMediaCommand("ffmpeg", [
        "-nostdin",
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        `color=c=${i ? "blue" : "red"}:s=64x64:d=${i ? 2 : 1}`,
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        path,
      ]);
    const bytes = await Promise.all(paths.map((path) => readFile(path)));
    vi.mocked(safeFetch).mockImplementation(async (url) => ({
      bytes: bytes[url.includes("b.mp4") ? 1 : 0],
      mime: "video/mp4",
      url,
    }));
    const url = "https://instagram.com/p/Example123/";
    const result = parseInstagramPage(
      `<script>${JSON.stringify({
        shortcode: "Example123",
        carousel_media: [
          { id: "a", video_url: "https://video.cdninstagram.com/a.mp4" },
          { id: "b", video_url: "https://video.cdninstagram.com/b.mp4" },
        ],
      })}</script>`,
      url,
    );
    const asset = result.assets[1];
    const file = await downloadVideo({
      url,
      asset,
      outputDir: root,
      quality: "480p",
    });
    const probe = JSON.parse(
      await runMediaCommand("ffprobe", [
        "-v",
        "error",
        "-show_format",
        "-show_streams",
        "-of",
        "json",
        file.path,
      ]),
    );
    expect(Number(probe.format.duration)).toBeCloseTo(2, 0);
    expect(probe.streams[0].codec_name).toBe("h264");
    expect(file.size).toBeGreaterThan(100);
    expect(vi.mocked(safeFetch).mock.calls[0][0]).toContain("b.mp4");
    expect(
      await acquireAudio({
        url,
        asset,
        assetId: asset.id,
        outputDir: root,
        signal: new AbortController().signal,
        maxBytes: 100000,
        maxDuration: 10,
      }),
    ).toMatchObject({ hasAudio: false, path: null, duration: 2 });
    await expect(
      acquireAudio({
        url,
        asset,
        assetId: asset.id,
        outputDir: root,
        signal: new AbortController().signal,
        maxBytes: 100000,
        maxDuration: 1,
      }),
    ).rejects.toThrow(/duration/);
    const controller = new AbortController();
    controller.abort();
    await expect(
      downloadVideo({ url, asset, outputDir: root, signal: controller.signal }),
    ).rejects.toThrow();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("selects fallback formats only by exact stored provider identity", () => {
  const asset = { source: { id: "b", owner: "root" } } as any;
  const metadata = {
    entries: [
      { id: "a", url: "https://video.cdninstagram.com/a.mp4", ext: "mp4" },
      {
        id: "b",
        formats: [
          {
            url: "https://video.cdninstagram.com/b.mp4",
            ext: "mp4",
            vcodec: "h264",
            acodec: "aac",
          },
        ],
      },
    ],
  };
  expect(selectVideoSource(metadata, asset)).toBe(
    "https://video.cdninstagram.com/b.mp4",
  );
  expect(() =>
    selectVideoSource({ entries: metadata.entries.slice(0, 1) }, asset),
  ).toThrow(/identity/);
  expect(() =>
    selectVideoSource(
      { id: "b", url: "https://127.0.0.1/private", ext: "mp4" },
      asset,
    ),
  ).toThrow(/safe direct/);
});

it("retains speech source bytes without encoding video and cleans rejected sources", async () => {
  const root = await mkdtemp(join(tmpdir(), "instagram-speech-"));
  try {
    const source = join(root, "original.mp4");
    await runMediaCommand("ffmpeg", [
      "-nostdin",
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=c=red:s=64x64:d=1",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=1",
      "-c:v",
      "libx264",
      "-c:a",
      "aac",
      "-shortest",
      source,
    ]);
    const bytes = await readFile(source);
    vi.mocked(safeFetch).mockResolvedValue({
      bytes,
      mime: "video/mp4",
      url: "https://video.cdninstagram.com/a.mp4",
    });
    const asset = {
      id: "a",
      kind: "video",
      source: { id: "a", owner: "root" },
      url: "https://video.cdninstagram.com/a.mp4",
    } as any;
    const options = {
      url: "https://instagram.com/p/Example123/",
      asset,
      assetId: "a",
      outputDir: root,
      signal: new AbortController().signal,
      maxBytes: 100000,
      maxDuration: 10,
    };
    const audio = await acquireAudio(options);
    expect(audio.hasAudio).toBe(true);
    expect(await readFile(audio.path!)).toEqual(bytes);
    await rm(audio.path!);
    await expect(
      acquireAudio({ ...options, maxDuration: 0.5 }),
    ).rejects.toThrow(/duration/);
    await expect(
      acquireAudio({ ...options, signal: AbortSignal.abort() }),
    ).rejects.toThrow();
    vi.mocked(safeFetch).mockResolvedValue({
      bytes: Buffer.from("broken"),
      mime: "video/mp4",
      url: asset.url,
    });
    await expect(acquireAudio(options)).rejects.toThrow();
    expect(await readdir(root)).toEqual(["original.mp4"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
