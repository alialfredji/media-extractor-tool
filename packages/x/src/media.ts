import { writeFile, mkdir, realpath, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { Asset, FileInfo, VideoQuality } from "@extractor/contracts";
import { runMediaCommand } from "@extractor/youtube";
import { identifyXUrl } from "./identify";
import { xFetch } from "./network";
import { extractX } from "./index";

export async function checkXDependencies() {
  return Object.fromEntries(
    await Promise.all(
      ["ffmpeg", "ffprobe"].map(async (name) => {
        try {
          const version = await runMediaCommand(name, ["-version"]);
          return [name, { available: true, version: version.split("\n")[0] }];
        } catch {
          return [name, { available: false, version: null }];
        }
      }),
    ),
  );
}
export function selectedVariant(asset: Asset, quality: VideoQuality = "best") {
  const variants = asset.variants?.length
    ? asset.variants
    : asset.url
      ? [
          {
            url: asset.url,
            width: asset.width,
            height: asset.height,
            bitrate: null,
          },
        ]
      : [];
  const cap = quality === "best" ? Infinity : Number(quality.slice(0, -1));
  const candidates = variants.filter(
    (v) =>
      cap === Infinity ||
      (v.width && v.height && Math.min(v.width, v.height) <= cap),
  );
  candidates.sort(
    (a, b) =>
      (b.width ?? 0) * (b.height ?? 0) - (a.width ?? 0) * (a.height ?? 0) ||
      (b.bitrate ?? 0) - (a.bitrate ?? 0),
  );
  if (!candidates.length) throw new Error("Requested quality not available.");
  return candidates[0];
}
async function acquire(options: {
  url: string;
  asset: Asset;
  outputDir: string;
  signal?: AbortSignal;
  maxBytes?: number;
  quality?: VideoQuality;
}) {
  const identity = identifyXUrl(options.url);
  const asset = options.asset;
  if (
    identity.family !== "post" ||
    !asset.source?.objectId ||
    !asset.source.id ||
    asset.kind !== "video"
  )
    throw new Error("Selected X asset identity unavailable.");
  if (
    asset.source.owner === "root" &&
    asset.source.objectId !== identity.objectId
  )
    throw new Error("Selected X owner mismatch.");
  const max = options.maxBytes ?? 128 * 1024 * 1024;
  if (!Number.isSafeInteger(max) || max < 1 || max > 512 * 1024 * 1024)
    throw new Error("Invalid byte limit.");
  let bytes: Buffer;
  try {
    bytes = (
      await xFetch(
        selectedVariant(asset, options.quality).url,
        "video",
        options.signal,
        max,
      )
    ).bytes;
  } catch {
    options.signal?.throwIfAborted();
    // Refresh only by provider identity, never by playlist index or root URL.
    const refreshed = await extractX(
      { url: options.url },
      { signal: options.signal },
    );
    const match = refreshed.assets.find(
      (a) =>
        a.source?.id === asset.source?.id &&
        a.source?.objectId === asset.source?.objectId &&
        a.source?.owner === asset.source?.owner,
    );
    if (!match)
      throw new Error(
        "Selected media no longer available; extract source again.",
      );
    bytes = (
      await xFetch(
        selectedVariant(match, options.quality).url,
        "video",
        options.signal,
        max,
      )
    ).bytes;
  }
  await mkdir(options.outputDir, { recursive: true, mode: 0o700 });
  const path = join(await realpath(options.outputDir), `x-${randomUUID()}.mp4`);
  await writeFile(path, bytes, { flag: "wx", mode: 0o600 });
  try {
    // Only a local contained file reaches FFprobe. No subprocess network fallback.
    const probe = JSON.parse(
      await runMediaCommand(
        "ffprobe",
        [
          "-v",
          "error",
          "-protocol_whitelist",
          "file,pipe",
          "-show_streams",
          "-show_format",
          "-of",
          "json",
          path,
        ],
        { signal: options.signal },
      ),
    );
    return { path, probe };
  } catch (e) {
    await rm(path, { force: true });
    throw e;
  }
}
export async function downloadXVideo(options: {
  url: string;
  asset: Asset;
  outputDir: string;
  signal?: AbortSignal;
  maxBytes?: number;
  quality?: VideoQuality;
  onProgress?: (progress: number | null) => void;
}): Promise<FileInfo> {
  options.onProgress?.(null);
  const { path, probe } = await acquire(options);
  const video = probe.streams?.find((s: any) => s.codec_type === "video");
  if (!video || !["h264", "hevc", "av1", "vp9"].includes(video.codec_name)) {
    await rm(path, { force: true });
    throw new Error("Playable video stream unavailable.");
  }
  const cap =
    options.quality && options.quality !== "best"
      ? Number(options.quality.slice(0, -1))
      : Infinity;
  const resolution = Math.min(video.width, video.height);
  if (
    cap !== Infinity &&
    (!Number.isFinite(resolution) || resolution <= 0 || resolution > cap)
  ) {
    await rm(path, { force: true });
    throw new Error(
      "Video exceeds the requested resolution cap or dimensions are unavailable.",
    );
  }
  return {
    path,
    mime: "video/mp4",
    size: (await stat(path)).size,
    width: video.width ?? null,
    height: video.height ?? null,
    codecs: probe.streams.map((s: any) => s.codec_name).join(","),
  };
}
export async function acquireXAudio(options: {
  url: string;
  asset: Asset;
  assetId: string;
  outputDir: string;
  signal: AbortSignal;
  maxBytes: number;
  maxDuration: number;
}) {
  const { path, probe } = await acquire({ ...options, quality: "480p" });
  const duration = Number(probe.format?.duration);
  if (
    !Number.isFinite(duration) ||
    duration <= 0 ||
    duration > options.maxDuration
  ) {
    await rm(path, { force: true });
    throw new Error("Audio duration exceeds limit or unavailable.");
  }
  const hasAudio = probe.streams.some((s: any) => s.codec_type === "audio");
  if (!hasAudio) await rm(path, { force: true });
  return { path: hasAudio ? path : null, duration, hasAudio };
}
