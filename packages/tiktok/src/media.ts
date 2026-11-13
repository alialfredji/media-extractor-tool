import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, realpath, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { Asset, FileInfo, VideoQuality } from "@extractor/contracts";
import { loadItem, itemAssets, identifyTikTokUrl } from "./index";
import { safeFetch } from "./network";

const execute = promisify(execFile);
async function probe(path: string, signal?: AbortSignal) {
  try {
    const { stdout } = await execute(
      "ffprobe",
      [
        "-v",
        "error",
        "-protocol_whitelist",
        "file",
        "-show_format",
        "-show_streams",
        "-of",
        "json",
        path,
      ],
      { signal, timeout: 20_000, maxBuffer: 128_000 },
    );
    return JSON.parse(stdout);
  } catch {
    signal?.throwIfAborted();
    throw new Error("TikTok media probing failed.");
  }
}
export async function checkDependencies() {
  return Object.fromEntries(
    await Promise.all(
      ["ffprobe", "ffmpeg"].map(async (name) => {
        try {
          const { stdout } = await execute(name, ["-version"], {
            timeout: 10_000,
            maxBuffer: 128_000,
          });
          return [name, { available: true, version: stdout.split("\n")[0] }];
        } catch {
          return [name, { available: false, version: null }];
        }
      }),
    ),
  );
}
async function acquire(options: {
  url: string;
  asset: Asset;
  outputDir: string;
  signal?: AbortSignal;
  maxBytes?: number;
}) {
  const signal = options.signal
    ? AbortSignal.any([options.signal, AbortSignal.timeout(60_000)])
    : AbortSignal.timeout(60_000);
  const maximum = Math.min(
    options.maxBytes ?? 128 * 1024 * 1024,
    128 * 1024 * 1024,
  );
  if (!Number.isSafeInteger(maximum) || maximum < 1)
    throw new Error("Invalid media byte limit.");
  const id = identifyTikTokUrl(options.url).objectId;
  if (
    !id ||
    options.asset.source?.owner !== "root" ||
    !options.asset.source.id.startsWith(`${id}:video:`)
  )
    throw new Error("Selected video ownership mismatch.");
  // Refresh once per operation and match exact stored provider identity.
  const { item, session } = await loadItem(options.url, signal);
  const selected = itemAssets(item, id).find(
    (a) => a.kind === "video" && a.source?.id === options.asset.source?.id,
  );
  if (!selected?.url)
    throw new Error("Selected TikTok video is no longer available.");
  const r = await safeFetch(selected.url, {
    signal,
    kind: "media",
    maxBytes: maximum,
    session,
    referer: `https://www.tiktok.com/@i/video/${id}`,
  });
  await mkdir(options.outputDir, { recursive: true, mode: 0o700 });
  const root = await realpath(options.outputDir);
  const path = join(root, `${randomUUID()}.mp4`);
  try {
    await writeFile(path, r.bytes, { flag: "wx", mode: 0o600, signal });
    const data = await probe(path, signal);
    return { path, data, size: r.bytes.length };
  } catch (e) {
    await rm(path, { force: true });
    throw e;
  }
}
export async function downloadVideo(options: {
  url: string;
  asset: Asset;
  outputDir: string;
  signal?: AbortSignal;
  maxBytes?: number;
  quality?: VideoQuality;
  onProgress?: (n: number | null) => void;
}): Promise<FileInfo> {
  options.onProgress?.(null);
  const file = await acquire(options);
  try {
    const video = file.data.streams?.find((s: any) => s.codec_type === "video");
    const audio = file.data.streams?.find((s: any) => s.codec_type === "audio");
    if (
      !video ||
      !String(file.data.format?.format_name).includes("mp4") ||
      video.codec_name !== "h264" ||
      (audio && audio.codec_name !== "aac")
    )
      throw new Error("Source is not a compatible H.264/AAC MP4.");
    const cap =
      options.quality && options.quality !== "best"
        ? Number(options.quality.slice(0, -1))
        : null;
    if (cap && Math.min(video.width, video.height) > cap)
      throw new Error(
        "Direct source exceeds selected quality; choose Best. Lower quality selection remains incomplete.",
      );
    return {
      path: file.path,
      mime: "video/mp4",
      size: file.size,
      width: video.width ?? null,
      height: video.height ?? null,
      codecs: [video.codec_name, audio?.codec_name].filter(Boolean).join("/"),
    };
  } catch (e) {
    await rm(file.path, { force: true });
    throw e;
  }
}
export async function acquireAudio(options: {
  url: string;
  asset: Asset;
  assetId: string;
  outputDir: string;
  signal: AbortSignal;
  maxBytes: number;
  maxDuration: number;
}) {
  const file = await acquire(options);
  try {
    const duration = Number(file.data.format?.duration);
    if (
      !Number.isFinite(duration) ||
      duration <= 0 ||
      duration > options.maxDuration
    )
      throw new Error("Audio duration exceeds limit or is unknown.");
    const hasAudio = !!file.data.streams?.some(
      (s: any) => s.codec_type === "audio",
    );
    if (!hasAudio) await rm(file.path, { force: true });
    return { path: hasAudio ? file.path : null, duration, hasAudio };
  } catch (e) {
    await rm(file.path, { force: true });
    throw e;
  }
}
