import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { mkdtemp, readdir, rm, writeFile, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { downloadVideo, safeImageFetch, acquireAudio } from "./index";
import { safeFetch } from "./network";
import sharp from "sharp";

vi.mock("node:child_process", () => ({ spawn: vi.fn() }));
vi.mock("./network", async (original) => ({
  ...(await original<typeof import("./network")>()),
  safeFetch: vi.fn(),
}));
const directories: string[] = [];
let mode:
  | "success"
  | "cancel"
  | "oversize"
  | "symlink"
  | "convert"
  | "truncated"
  | "portrait"
  | "no-audio"
  | "above-cap" = "success";
let cancel: (() => void) | undefined;
beforeEach(() => {
  mode = "success";
  cancel = undefined;
  vi.mocked(spawn).mockImplementation(((
    command: string,
    args: string[],
    options: any,
  ) => {
    expect(options.shell).toBe(false);
    const child = Object.assign(new EventEmitter(), {
      pid: 1_000_000_000,
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      kill: vi.fn(() => {
        queueMicrotask(() => child.emit("close", null));
        return true;
      }),
    });
    queueMicrotask(() => {
      void (async () => {
        if (args.includes("--version") || args.includes("-version")) {
          child.stdout.write("test-version\n");
          child.emit("close", 0);
          return;
        }
        if (command === "ffprobe") {
          child.stdout.write(
            JSON.stringify({
              format: {
                format_name: args.at(-1)?.endsWith("webm")
                  ? "matroska,webm"
                  : "mov,mp4,m4a,3gp",
                duration:
                  mode === "truncated" && args.at(-1)?.endsWith("prepared.mp4")
                    ? "1"
                    : "10",
              },
              streams: [
                {
                  codec_type: "video",
                  codec_name: args.at(-1)?.endsWith("webm") ? "vp9" : "h264",
                  width:
                    mode === "portrait"
                      ? 720
                      : mode === "above-cap"
                        ? 1280
                        : 320,
                  height:
                    mode === "portrait"
                      ? 1280
                      : mode === "above-cap"
                        ? 1920
                        : 240,
                },
                ...(mode === "no-audio"
                  ? []
                  : [
                      {
                        codec_type: "audio",
                        codec_name: args.at(-1)?.endsWith("webm")
                          ? "opus"
                          : "aac",
                      },
                    ]),
              ],
            }),
          );
          child.emit("close", 0);
          return;
        }
        if (command === "ffmpeg") {
          await writeFile(args.at(-1)!, Buffer.alloc(64));
          child.emit("close", 0);
          return;
        }
        const output = args[args.indexOf("--output") + 1].replace(
          "%(ext)s",
          mode === "convert" || mode === "truncated" ? "webm" : "mp4",
        );
        if (mode === "cancel") {
          await writeFile(output, "partial");
          cancel?.();
          return;
        }
        if (mode === "symlink") await symlink("/etc/hosts", output);
        else
          await writeFile(
            output,
            Buffer.alloc(mode === "oversize" ? 2000 : 32),
          );
        child.emit("close", 0);
      })().catch((error) => child.emit("error", error));
    });
    return child;
  }) as any);
});
afterEach(async () => {
  for (const path of directories.splice(0))
    await rm(path, { recursive: true, force: true });
  vi.mocked(spawn).mockReset();
});
async function directory() {
  const path = await mkdtemp(join(tmpdir(), "youtube-test-"));
  directories.push(path);
  return path;
}
it("validates/probes and retains only the completed UUID file", async () => {
  const outputDir = await directory();
  const result = await downloadVideo({
    url: "https://youtube.com/watch?v=jNQXAC9IVRw",
    outputDir,
    maxBytes: 1000,
  });
  expect(result).toMatchObject({
    mime: "video/mp4",
    size: 32,
    width: 320,
    height: 240,
    codecs: "h264,aac",
  });
  expect(await readdir(outputDir)).toEqual([result.path.split("/").at(-1)]);
  const call = vi
    .mocked(spawn)
    .mock.calls.find(([, args]) => args?.includes("--proxy"));
  expect(call?.[1]?.at(-1)).toBe("https://www.youtube.com/watch?v=jNQXAC9IVRw");
});
it("prefers bounded audio-only acquisition using the guarded HTTPS downloader", async () => {
  const outputDir = await directory();
  const audio = await acquireAudio({
    url: "https://youtube.com/watch?v=jNQXAC9IVRw",
    assetId: "source",
    outputDir,
    signal: new AbortController().signal,
    maxBytes: 1000,
    maxDuration: 3600,
  });
  expect(audio).toMatchObject({ hasAudio: true, duration: 10 });
  const args = vi
    .mocked(spawn)
    .mock.calls.find(
      ([command, args]) => command === "yt-dlp" && args?.includes("--proxy"),
    )?.[1];
  expect(args?.[args.indexOf("--format") + 1]).toBe(
    "bestaudio[protocol=https]/best[protocol=https]/bestvideo[protocol=https]",
  );
  expect(await readdir(outputDir)).toEqual(["source-media"]);
});
it("reports an absent audio stream and removes its acquisition files", async () => {
  mode = "no-audio";
  const outputDir = await directory();
  expect(
    await acquireAudio({
      url: "https://youtube.com/watch?v=jNQXAC9IVRw",
      assetId: "source",
      outputDir,
      signal: new AbortController().signal,
      maxBytes: 1000,
      maxDuration: 3600,
    }),
  ).toMatchObject({ hasAudio: false, path: null });
  expect(await readdir(outputDir)).toEqual([]);
});
it("kills acquisition and cleans temporary artifacts on cancellation", async () => {
  mode = "cancel";
  const outputDir = await directory();
  const controller = new AbortController();
  cancel = () => controller.abort();
  await expect(
    downloadVideo({
      url: "https://youtube.com/watch?v=jNQXAC9IVRw",
      outputDir,
      signal: controller.signal,
    }),
  ).rejects.toThrow(/cancelled/);
  expect(await readdir(outputDir)).toEqual([]);
});
it("converts native HTTPS WebM to H264/AAC locally and reports final metadata", async () => {
  mode = "convert";
  const outputDir = await directory();
  const result = await downloadVideo({
    url: "https://youtube.com/watch?v=jNQXAC9IVRw",
    outputDir,
    quality: "720p",
    maxBytes: 1000,
  });
  expect(result).toMatchObject({
    mime: "video/mp4",
    size: 64,
    codecs: "h264,aac",
    width: 320,
    height: 240,
  });
  const conversion = vi
    .mocked(spawn)
    .mock.calls.find(
      ([command, args]) => command === "ffmpeg" && args?.includes("-i"),
    );
  expect(conversion?.[1]).toContain("libx264");
  expect(conversion?.[1]).toContain("file");
  expect(conversion?.[1]?.[conversion[1].indexOf("-vf") + 1]).toBe(
    "scale=trunc(iw/2)*2:trunc(ih/2)*2",
  );
  expect(await readdir(outputDir)).toHaveLength(1);
});
it("rejects a conversion truncated by its file-size budget and cleans output", async () => {
  mode = "truncated";
  const outputDir = await directory();
  await expect(
    downloadVideo({
      url: "https://youtube.com/watch?v=jNQXAC9IVRw",
      outputDir,
      maxBytes: 1000,
    }),
  ).rejects.toThrow(/truncated/);
  expect(await readdir(outputDir)).toEqual([]);
});
it("treats720p as a maximum shorter edge for portrait without upscaling", async () => {
  mode = "portrait";
  const outputDir = await directory();
  const result = await downloadVideo({
    url: "https://youtube.com/shorts/jNQXAC9IVRw",
    outputDir,
    quality: "720p",
    maxBytes: 1000,
  });
  expect(result).toMatchObject({ width: 720, height: 1280 });
  const args = vi
    .mocked(spawn)
    .mock.calls.find(
      ([command, args]) =>
        command === "yt-dlp" && args?.includes("--format-sort"),
    )?.[1];
  expect(args?.[args.indexOf("--format-sort") + 1]).toContain("res:720");
  expect(
    vi
      .mocked(spawn)
      .mock.calls.some(
        ([command, args]) => command === "ffmpeg" && args?.includes("-i"),
      ),
  ).toBe(false);
});
it("rejects source formats above a requested cap instead of silently returning a larger file", async () => {
  mode = "above-cap";
  const outputDir = await directory();
  await expect(
    downloadVideo({
      url: "https://youtube.com/watch?v=jNQXAC9IVRw",
      outputDir,
      quality: "720p",
      maxBytes: 1000,
    }),
  ).rejects.toThrow(/resolution cap/);
  expect(await readdir(outputDir)).toEqual([]);
});
it.each(["oversize", "symlink"] as const)(
  "rejects %s output and cleans the directory",
  async (nextMode) => {
    mode = nextMode;
    const outputDir = await directory();
    await expect(
      downloadVideo({
        url: "https://youtube.com/watch?v=jNQXAC9IVRw",
        outputDir,
        maxBytes: 1000,
      }),
    ).rejects.toThrow(/validation/);
    expect(await readdir(outputDir)).toEqual([]);
  },
);
it("validates decoded image signatures and returns actual dimensions", async () => {
  const bytes = await sharp({
    create: { width: 3, height: 2, channels: 3, background: "#ffffff" },
  })
    .png()
    .toBuffer();
  vi.mocked(safeFetch).mockResolvedValue({
    bytes,
    mime: "image/png",
    url: "https://i.ytimg.com/test.png",
  });
  expect(await safeImageFetch("https://i.ytimg.com/test.png")).toMatchObject({
    mime: "image/png",
    width: 3,
    height: 2,
  });
  vi.mocked(safeFetch).mockResolvedValue({
    bytes,
    mime: "image/jpeg",
    url: "https://i.ytimg.com/test.jpg",
  });
  await expect(safeImageFetch("https://i.ytimg.com/test.jpg")).rejects.toThrow(
    /signature/,
  );
});
