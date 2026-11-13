import {
  mkdir,
  mkdtemp,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { runMediaCommand, startDownloadProxy } from "@extractor/youtube";
import type { Asset, FileInfo, VideoQuality } from "@extractor/contracts";
import { safeFetch, validateHost } from "./network";
import { extractInstagram, identifyInstagramUrl } from "./index";

export async function checkDependencies() {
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
/** Never select by playlist offset: missing slides can change those offsets. */
export function selectVideoSource(metadata: any, asset: Asset): string {
  const entries = Array.isArray(metadata.entries)
    ? metadata.entries
    : [metadata];
  const selected = entries.find(
    (entry: any) => entry && String(entry.id) === asset.source?.id,
  );
  if (!selected)
    throw new Error("Selected Instagram video identity was not resolved.");
  const formats = [
    ...(Array.isArray(selected.formats) ? selected.formats : []),
    selected,
  ];
  const format = formats
    .filter(
      (f: any) =>
        f &&
        typeof f.url === "string" &&
        (f.ext === "mp4" || f.protocol === "https") &&
        f.vcodec !== "none" &&
        f.acodec !== "none",
    )
    .sort((a: any, b: any) => (Number(b.height) || 0) - (Number(a.height) || 0))
    .find((f: any) => {
      try {
        return (
          validateHost(f.url, "media") &&
          !/\.m3u8(?:\?|$)|\.mpd(?:\?|$)/i.test(new URL(f.url).pathname)
        );
      } catch {
        return false;
      }
    });
  if (!format)
    throw new Error("Selected Instagram video has no safe direct format.");
  return validateHost(format.url, "media").href;
}
async function resolveVideoSource(
  url: string,
  asset: Asset,
  signal: AbortSignal,
) {
  const proxy = await startDownloadProxy(5 * 1024 * 1024, signal, (value) => {
    try {
      return validateHost(value, "page");
    } catch {
      return validateHost(value, "media");
    }
  });
  try {
    const output = await runMediaCommand(
      "yt-dlp",
      [
        "--ignore-config",
        "--no-plugin-dirs",
        "--no-remote-components",
        "--no-js-runtimes",
        "--no-geo-bypass",
        "--socket-timeout",
        "15",
        "--retries",
        "0",
        "--proxy",
        proxy.url,
        "--skip-download",
        "--dump-single-json",
        "--",
        identifyInstagramUrl(url).canonicalUrl,
      ],
      {
        signal,
        timeout: 60000,
        env: {
          ...process.env,
          HTTP_PROXY: proxy.url,
          HTTPS_PROXY: proxy.url,
          ALL_PROXY: proxy.url,
          http_proxy: proxy.url,
          https_proxy: proxy.url,
          all_proxy: proxy.url,
          NO_PROXY: "",
          no_proxy: "",
        },
      },
    );
    return selectVideoSource(JSON.parse(output), asset);
  } finally {
    await proxy.close();
  }
}
async function acquire(options: {
  url: string;
  asset: Asset;
  signal?: AbortSignal;
  maxBytes: number;
}) {
  identifyInstagramUrl(options.url);
  if (options.asset.kind !== "video" || options.asset.source?.owner !== "root")
    throw new Error("Selected Instagram video source unavailable.");
  const signal = options.signal ?? AbortSignal.timeout(300000);
  if (!options.asset.url) {
    const source = await resolveVideoSource(options.url, options.asset, signal);
    return safeFetch(source, {
      kind: "media",
      signal,
      maxBytes: options.maxBytes,
    });
  }
  try {
    return await safeFetch(options.asset.url, {
      kind: "media",
      signal: options.signal,
      maxBytes: options.maxBytes,
    });
  } catch {
    options.signal?.throwIfAborted();
    const fresh = await extractInstagram(
      { url: options.url },
      { signal: options.signal },
    );
    const same = fresh.assets.find(
      (a) =>
        a.kind === "video" &&
        a.source?.id === options.asset.source?.id &&
        a.position === options.asset.position,
    );
    if (!same?.url)
      throw new Error("Selected Instagram video disappeared; extract again.");
    return safeFetch(same.url, {
      kind: "media",
      signal: options.signal,
      maxBytes: options.maxBytes,
    });
  }
}
async function probe(path: string, signal?: AbortSignal) {
  return JSON.parse(
    await runMediaCommand(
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
      { signal },
    ),
  );
}
export async function downloadVideo(options: {
  url: string;
  asset: Asset;
  outputDir: string;
  signal?: AbortSignal;
  maxBytes?: number;
  quality?: VideoQuality;
  onProgress?: (p: number | null) => void;
}): Promise<FileInfo> {
  const maxBytes = Math.min(
    options.maxBytes ?? 512 * 1024 * 1024,
    512 * 1024 * 1024,
  );
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1)
    throw new Error("Invalid byte limit.");
  const signal = options.signal
    ? AbortSignal.any([options.signal, AbortSignal.timeout(300000)])
    : AbortSignal.timeout(300000);
  await mkdir(options.outputDir, { recursive: true, mode: 0o700 });
  const root = await realpath(options.outputDir);
  const temp = await mkdtemp(join(root, ".instagram-"));
  try {
    options.onProgress?.(null);
    const response = await acquire({ ...options, signal, maxBytes });
    const source = join(temp, "source.mp4");
    await writeFile(source, response.bytes, { mode: 0o600, flag: "wx" });
    const info = await probe(source, signal);
    const video = info.streams?.find((s: any) => s.codec_type === "video");
    if (!video || !Number.isFinite(Number(info.format?.duration)))
      throw new Error("Instagram source is not playable video.");
    const cap =
      options.quality && options.quality !== "best"
        ? Number(options.quality.slice(0, -1))
        : null;
    const scale =
      cap && Math.min(video.width, video.height) > cap
        ? ["-vf", `scale='if(gte(iw,ih),-2,${cap})':'if(gte(iw,ih),${cap},-2)'`]
        : [];
    const output = join(temp, "prepared.mp4");
    await runMediaCommand(
      "ffmpeg",
      [
        "-nostdin",
        "-v",
        "error",
        "-protocol_whitelist",
        "file",
        "-i",
        source,
        "-map",
        "0:v:0",
        "-map",
        "0:a:0?",
        ...scale,
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "20",
        "-c:a",
        "aac",
        "-movflags",
        "+faststart",
        "-fs",
        String(maxBytes),
        output,
      ],
      { signal, timeout: 300000 },
    );
    const ready = await probe(output, signal);
    const stream = ready.streams?.find((s: any) => s.codec_type === "video");
    const size = (await stat(output)).size;
    if (
      !stream ||
      !size ||
      size >= maxBytes ||
      Math.abs(Number(ready.format?.duration) - Number(info.format?.duration)) >
        1
    )
      throw new Error("Video output exceeds size limit or is incomplete.");
    const destination = join(root, `${randomUUID()}.mp4`);
    signal.throwIfAborted();
    await rename(output, destination);
    return {
      path: destination,
      mime: "video/mp4",
      size,
      width: stream.width ?? null,
      height: stream.height ?? null,
      codecs: "h264/aac",
    };
  } finally {
    await rm(temp, { recursive: true, force: true });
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
  const maxBytes = Math.min(options.maxBytes, 128 * 1024 * 1024);
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1)
    throw new Error("Invalid byte limit.");
  const signal = AbortSignal.any([options.signal, AbortSignal.timeout(300000)]);
  signal.throwIfAborted();
  await mkdir(options.outputDir, { recursive: true, mode: 0o700 });
  const root = await realpath(options.outputDir);
  const temp = await mkdtemp(join(root, ".instagram-audio-"));
  try {
    // Speech preparation decodes audio locally. Re-encoding the video first
    // wastes CPU and delays every captionless extraction.
    const response = await acquire({ ...options, signal, maxBytes });
    signal.throwIfAborted();
    const source = join(temp, "source.mp4");
    await writeFile(source, response.bytes, { mode: 0o600, flag: "wx" });
    const info = await probe(source, signal);
    const duration = Number(info.format?.duration);
    if (
      !Number.isFinite(duration) ||
      duration <= 0 ||
      duration > options.maxDuration
    )
      throw new Error("Audio duration exceeds duration limit.");
    const hasAudio =
      info.streams?.some((s: any) => s.codec_type === "audio") === true;
    if (!hasAudio) return { path: null, duration, hasAudio: false };
    const destination = join(root, randomUUID() + ".mp4");
    signal.throwIfAborted();
    await rename(source, destination);
    return { path: destination, duration, hasAudio: true };
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
