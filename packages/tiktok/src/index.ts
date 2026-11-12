export type TikTokKind = "video" | "photo";

function strictUrl(value: string): URL {
  if (typeof value !== "string" || value.length > 2048)
    throw new Error("Invalid TikTok URL.");
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    (url.port && url.port !== "443") ||
    url.hash
  )
    throw new Error("Only credential-free TikTok HTTPS URLs are supported.");
  return url;
}

export function identifyTikTokUrl(value: string): {
  objectId: string | null;
  kind: TikTokKind | "shortlink";
  canonicalUrl: string;
} {
  const url = strictUrl(value);
  if (["vm.tiktok.com", "vt.tiktok.com"].includes(url.hostname.toLowerCase())) {
    if (!/^\/[A-Za-z0-9]{6,20}\/?$/.test(url.pathname) || url.search)
      throw new Error("Unsupported TikTok shortlink.");
    return {
      objectId: null,
      kind: "shortlink",
      canonicalUrl: `https://${url.hostname}${url.pathname.endsWith("/") ? url.pathname : url.pathname + "/"}`,
    };
  }
  if (
    !["www.tiktok.com", "tiktok.com", "m.tiktok.com"].includes(
      url.hostname.toLowerCase(),
    )
  )
    throw new Error("Unsupported TikTok host.");
  const match =
    /^\/@([A-Za-z0-9._-]{1,30})\/(video|photo)\/([0-9]{15,25})\/?$/.exec(
      url.pathname,
    );
  if (!match) throw new Error("Unsupported TikTok post URL.");
  return {
    objectId: match[3],
    kind: match[2] as TikTokKind,
    canonicalUrl: `https://www.tiktok.com/@${match[1]}/${match[2]}/${match[3]}`,
  };
}

export function validateTikTokHost(
  value: string,
  kind: "page" | "media" | "subtitle",
): URL {
  const url = strictUrl(value);
  const host = url.hostname.toLowerCase();
  const page = [
    "tiktok.com",
    "www.tiktok.com",
    "m.tiktok.com",
    "vm.tiktok.com",
    "vt.tiktok.com",
  ].includes(host);
  const cdn =
    [
      "tiktokcdn.com",
      "tiktokcdn-us.com",
      "tiktokv.com",
      "tiktokcdn-eu.com",
    ].some((base) => host === base || host.endsWith(`.${base}`)) ||
    /^v[0-9]+-webapp-prime\.tiktok\.com$/.test(host);
  if (!(kind === "page" ? page : cdn))
    throw new Error("Unexpected TikTok destination.");
  if (kind === "page") {
    if (!(host === "www.tiktok.com" && url.pathname === "/oembed")) {
      try {
        identifyTikTokUrl(url.href);
      } catch {
        throw new Error("Unexpected TikTok page path.");
      }
    }
  } else if (url.pathname === "/" || url.pathname.includes("//")) {
    throw new Error("Unexpected TikTok media path.");
  }
  return url;
}
import { randomUUID } from "node:crypto";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import {
  mkdtemp,
  mkdir,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import {
  extractionSchema,
  type Asset,
  type Extraction,
  type FileInfo,
} from "@extractor/contracts";
import { fetchBounded } from "@extractor/transport";

type Item = Record<string, any>;
const numberOrNull = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : null;
const stringOrNull = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;
function publishedAt(value: unknown): string | null {
  if (!(
    (typeof value === "number" && Number.isInteger(value)) ||
    (typeof value === "string" && /^[0-9]+$/.test(value))
  ))
    return null;
  const milliseconds = Number(value) * 1000;
  return Number.isFinite(milliseconds) &&
    milliseconds >= 0 &&
    milliseconds <= 8.64e15
    ? new Date(milliseconds).toISOString()
    : null;
}
function providerUrl(
  value: unknown,
  kind: "media" | "subtitle",
): string | null {
  if (typeof value !== "string") return null;
  try {
    return validateTikTokHost(value, kind).href;
  } catch {
    return null;
  }
}
function scriptJson(html: string): Item | null {
  const match =
    /<script\b[^>]*\bid=["']__UNIVERSAL_DATA_FOR_REHYDRATION__["'][^>]*>([\s\S]*?)<\/script>/i.exec(
      html,
    );
  if (!match || match[1].length > 3_000_000) return null;
  try {
    return JSON.parse(match[1]) as Item;
  } catch {
    return null;
  }
}
function cueTime(value: string): number | null {
  const parts = value.replace(",", ".").split(":");
  if (
    parts.length < 2 ||
    parts.length > 3 ||
    parts.some((part) => !/^\d+(?:\.\d+)?$/.test(part))
  )
    return null;
  const seconds = parts.reduce((sum, part) => sum * 60 + Number(part), 0);
  return Number.isFinite(seconds) ? seconds : null;
}
export function parseTimedCaptions(
  input: string,
  mime: string,
): Extraction["transcript"]["segments"] {
  if (
    !["text/vtt", "application/x-subrip", "text/plain"].includes(mime) ||
    input.length > 1_000_000
  )
    throw new Error("Unsupported subtitle format.");
  const segments: Extraction["transcript"]["segments"] = [];
  for (const block of input.replace(/\r/g, "").split(/\n\s*\n/)) {
    const lines = block.trim().split("\n");
    const index = lines.findIndex((line) => line.includes("-->"));
    if (index < 0) continue;
    const times =
      /^\s*(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{1,3})\s*-->\s*(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{1,3})/.exec(
        lines[index],
      );
    if (!times) continue;
    const start = cueTime(times[1]);
    const end = cueTime(times[2]);
    const text = lines
      .slice(index + 1)
      .join("\n")
      .trim();
    if (start !== null && end !== null && end > start && text)
      segments.push({ start, duration: end - start, text });
    if (segments.length >= 20_000) break;
  }
  return segments;
}
export function parseTikTokPage(html: string, url: string): Extraction {
  const identity = identifyTikTokUrl(url);
  if (identity.kind === "shortlink")
    throw new Error("Resolve the TikTok shortlink before parsing.");
  const detail = scriptJson(html)?.__DEFAULT_SCOPE__?.["webapp.video-detail"];
  const item: Item | undefined = detail?.itemInfo?.itemStruct;
  if (
    detail?.statusCode !== 0 ||
    !item ||
    String(item.id) !== identity.objectId ||
    item.privateItem ||
    item.isProhibited
  )
    throw new Error(
      "Public TikTok post data was unavailable or did not match the requested ID.",
    );
  const video = item.video ?? {};
  const photos = Array.isArray(item.imagePost?.images)
    ? item.imagePost.images
    : [];
  const assets: Asset[] = [];
  if (identity.kind === "video") {
    const source =
      providerUrl(video.playAddr, "media") ??
      providerUrl(video.downloadAddr, "media");
    if (source)
      assets.push({
        id: `video-${identity.objectId}`,
        kind: "video",
        source: { id: identity.objectId, owner: "root" },
        url: source,
        width: numberOrNull(video.width),
        height: numberOrNull(video.height),
        alt: null,
        mime: null,
        actions: ["download"],
        captions: {
          state: "unavailable",
          reason: "No public subtitle track was provided.",
          language: null,
          label: null,
          autogenerated: null,
          text: null,
          segments: [],
        },
      });
    const cover =
      providerUrl(video.originCover, "media") ??
      providerUrl(video.cover, "media");
    if (cover)
      assets.push({
        id: `cover-${identity.objectId}`,
        kind: "thumbnail",
        source: { id: identity.objectId, owner: "root" },
        url: cover,
        width: null,
        height: null,
        alt: null,
        mime: null,
        actions: ["preview", "download"],
      });
  } else {
    photos.slice(0, 50).forEach((photo: Item, index: number) => {
      const original = providerUrl(
        photo?.imageURL?.urlList?.[0] ?? photo?.imageUrl?.urlList?.[0],
        "media",
      );
      const thumb = providerUrl(photo?.displayImage?.urlList?.[0], "media");
      const source = {
        id: `${identity.objectId}:${index}`,
        owner: "root" as const,
      };
      if (original)
        assets.push({
          id: `photo-${index}`,
          kind: "image",
          source,
          url: original,
          width: numberOrNull(photo.width),
          height: numberOrNull(photo.height),
          alt: null,
          mime: null,
          actions: ["preview", "download"],
        });
      if (thumb && thumb !== original)
        assets.push({
          id: `thumb-${index}`,
          kind: "thumbnail",
          source,
          url: thumb,
          width: null,
          height: null,
          alt: null,
          mime: null,
          actions: ["preview", "download"],
        });
    });
  }
  const description = stringOrNull(item.desc);
  const transcript: Extraction["transcript"] = {
    state: identity.kind === "photo" ? "not_applicable" : "unavailable",
    reason:
      identity.kind === "photo"
        ? "Photo post has no root transcript."
        : "No public subtitle track was provided.",
    language: null,
    label: null,
    autogenerated: null,
    text: null,
    segments: [],
  };
  return extractionSchema.parse({
    schemaVersion: "1",
    id: randomUUID(),
    extractedAt: new Date().toISOString(),
    submittedUrl: url,
    canonicalUrl: identity.canonicalUrl,
    platform: "tiktok",
    objectId: identity.objectId,
    kind: identity.kind === "photo" ? "post" : "video",
    title: description?.slice(0, 120) ?? null,
    titleOrigin: description ? "derived" : "unavailable",
    description,
    author: {
      name: stringOrNull(item.author?.nickname),
      channelId: stringOrNull(item.author?.uniqueId),
      url: item.author?.uniqueId
        ? `https://www.tiktok.com/@${encodeURIComponent(item.author.uniqueId)}`
        : null,
    },
    publishedAt: publishedAt(item.createTime),
    publishedText: null,
    duration: numberOrNull(video.duration),
    counts: {
      views: numberOrNull(item.stats?.playCount),
      likes: numberOrNull(item.stats?.diggCount),
      comments: numberOrNull(item.stats?.commentCount),
      approximate: false,
    },
    assets,
    transcript,
    chapters: [],
    relations: [],
    diagnostics: {
      extractorVersion: "tiktok-1",
      sources: ["public_page_embedded_state"],
      warnings: [
        "Public TikTok extraction is best effort. Comment bodies are not collected.",
      ],
      partialFailures: [],
      fieldAvailability: {},
    },
  });
}

export function parseTikTokOEmbed(data: Item, url: string): Extraction {
  const identity = identifyTikTokUrl(url);
  if (
    identity.kind !== "video" ||
    String(data.embed_product_id) !== identity.objectId
  )
    throw new Error("TikTok oEmbed did not match the requested video.");
  const thumbnail = providerUrl(data.thumbnail_url, "media");
  const title = stringOrNull(data.title);
  return extractionSchema.parse({
    schemaVersion: "1",
    id: randomUUID(),
    extractedAt: new Date().toISOString(),
    submittedUrl: url,
    canonicalUrl: identity.canonicalUrl,
    platform: "tiktok",
    objectId: identity.objectId,
    kind: "video",
    title,
    titleOrigin: title ? "provider" : "unavailable",
    description: null,
    author: {
      name: stringOrNull(data.author_name),
      channelId: null,
      url: null,
    },
    publishedAt: null,
    publishedText: null,
    duration: null,
    counts: { views: null, likes: null, comments: null, approximate: false },
    assets: thumbnail
      ? [
          {
            id: `cover-${identity.objectId}`,
            kind: "thumbnail",
            source: { id: identity.objectId, owner: "root" },
            url: thumbnail,
            width: null,
            height: null,
            alt: null,
            mime: null,
            actions: ["preview", "download"],
          },
        ]
      : [],
    transcript: {
      state: "unavailable",
      reason: "oEmbed does not provide timed captions.",
      language: null,
      label: null,
      autogenerated: null,
      text: null,
      segments: [],
    },
    chapters: [],
    relations: [],
    diagnostics: {
      extractorVersion: "tiktok-1",
      sources: ["public_oembed"],
      warnings: [
        "Public TikTok extraction is best effort. Comment bodies are not collected.",
      ],
      partialFailures: [
        "Public embedded post state unavailable; oEmbed supplies limited metadata only.",
      ],
      fieldAvailability: {},
    },
  });
}
export async function extractTikTok(
  input: { url: string; debug?: boolean },
  options: { signal?: AbortSignal } = {},
): Promise<Extraction> {
  const identity = identifyTikTokUrl(input.url);
  const response = await fetchBounded(identity.canonicalUrl, {
    validateUrl: (value) => validateTikTokHost(value, "page"),
    signal: options.signal,
    maxBytes: 3_000_000,
    userAgent: "Mozilla/5.0",
  });
  const resolved = identifyTikTokUrl(response.url);
  if (
    resolved.kind === "shortlink" ||
    (identity.objectId && resolved.objectId !== identity.objectId)
  )
    throw new Error("TikTok redirect changed the requested post identity.");
  const html = response.bytes.toString("utf8");
  let result: Extraction;
  try {
    result = parseTikTokPage(html, resolved.canonicalUrl);
  } catch (error) {
    options.signal?.throwIfAborted();
    if (resolved.kind !== "video") throw error;
    const endpoint = new URL("https://www.tiktok.com/oembed");
    endpoint.searchParams.set("url", resolved.canonicalUrl);
    const fallback = await fetchBounded(endpoint.href, {
      validateUrl: (value) => validateTikTokHost(value, "page"),
      signal: options.signal,
      maxBytes: 100_000,
    });
    if (fallback.mime !== "application/json")
      throw new Error("TikTok oEmbed returned an unexpected response.");
    result = parseTikTokOEmbed(
      JSON.parse(fallback.bytes.toString("utf8")) as Item,
      resolved.canonicalUrl,
    );
  }
  const embeddedItem =
    scriptJson(html)?.__DEFAULT_SCOPE__?.["webapp.video-detail"]?.itemInfo
      ?.itemStruct;
  const tracks =
    embeddedItem?.id === resolved.objectId
      ? embeddedItem.video?.subtitleInfos
      : null;
  if (result.kind === "video" && Array.isArray(tracks) && tracks.length) {
    const track =
      tracks.find((x: Item) => /^en(?:-|$)/i.test(x.LanguageCodeName ?? "")) ??
      tracks[0];
    const url = providerUrl(track?.Url, "subtitle");
    if (!url)
      result.diagnostics.partialFailures.push(
        "Subtitle URL was outside the allowed destinations.",
      );
    else {
      try {
        const subtitle = await fetchBounded(url, {
          validateUrl: (value) => validateTikTokHost(value, "subtitle"),
          signal: options.signal,
          maxBytes: 1_000_000,
        });
        const segments = parseTimedCaptions(
          subtitle.bytes.toString("utf8"),
          subtitle.mime,
        );
        if (!segments.length)
          throw new Error("No timed subtitle cues were provided.");
        const caption = {
          state: "available" as const,
          reason: null,
          language: stringOrNull(track.LanguageCodeName),
          label: stringOrNull(track.LanguageCodeName),
          autogenerated: null,
          text: segments.map((x) => x.text).join("\n"),
          segments,
        };
        result.transcript = caption;
        if (result.assets[0]?.kind === "video")
          result.assets[0].captions = caption;
        result.diagnostics.sources.push("public_subtitle_track");
      } catch {
        options.signal?.throwIfAborted();
        result.diagnostics.partialFailures.push(
          "Public subtitle track could not be read with timed cues.",
        );
      }
    }
  }
  return extractionSchema.parse(result);
}

export async function safeTikTokImageFetch(
  url: string,
  options: { signal?: AbortSignal; maxBytes?: number } = {},
) {
  const response = await fetchBounded(url, {
    validateUrl: (value) => validateTikTokHost(value, "media"),
    signal: options.signal,
    maxBytes: Math.min(options.maxBytes ?? 20_000_000, 20_000_000),
  });
  const metadata = await sharp(response.bytes, {
    limitInputPixels: 40_000_000,
    animated: false,
  }).metadata();
  const mime = (
    {
      jpeg: "image/jpeg",
      png: "image/png",
      webp: "image/webp",
      gif: "image/gif",
      avif: "image/avif",
    } as Record<string, string>
  )[metadata.format ?? ""];
  if (!mime || mime !== response.mime)
    throw new Error("TikTok image signature or MIME is invalid.");
  return {
    bytes: response.bytes,
    mime,
    width: metadata.width ?? null,
    height: metadata.height ?? null,
  };
}

const runFile = promisify(execFile);
function mp4Brand(bytes: Buffer): string | null {
  let offset = 0;
  let brand: string | null = null;
  let hasMovie = false;
  let hasMedia = false;
  for (let count = 0; offset < bytes.length && count < 10_000; count++) {
    if (bytes.length - offset < 8) return null;
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    let size = bytes.readUInt32BE(offset);
    let header = 8;
    if (size === 1) {
      if (bytes.length - offset < 16) return null;
      const extended = bytes.readBigUInt64BE(offset + 8);
      if (extended > BigInt(bytes.length - offset)) return null;
      size = Number(extended);
      header = 16;
    } else if (size === 0) size = bytes.length - offset;
    if (size < header || size > bytes.length - offset) return null;
    if (offset === 0) {
      if (type !== "ftyp" || size < header + 8) return null;
      brand = bytes.toString("ascii", offset + header, offset + header + 4);
    }
    if (type === "moov") hasMovie = true;
    if (type === "mdat") hasMedia = true;
    offset += size;
  }
  return offset === bytes.length && hasMovie && hasMedia ? brand : null;
}
function videoDemuxer(bytes: Buffer, mime: string): "mov" | "matroska" {
  if (mime === "video/webm") {
    if (
      bytes.length >= 32 &&
      bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) &&
      bytes
        .subarray(0, Math.min(bytes.length, 128))
        .includes(Buffer.from("webm"))
    )
      return "matroska";
  } else if (mime === "video/mp4" || mime === "video/quicktime") {
    const brand = mp4Brand(bytes);
    if (
      brand &&
      (mime === "video/quicktime"
        ? brand === "qt  "
        : /^(isom|iso[2-9]|mp4[12]|M4V |M4A |avc1|dash|3gp[0-9]|3g2[0-9])$/.test(
            brand,
          ))
    )
      return "mov";
  }
  throw new Error(
    "TikTok media signature does not match a supported video container.",
  );
}

function runMedia(
  name: "ffprobe" | "ffmpeg",
  args: string[],
  signal?: AbortSignal,
): Promise<string> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const child = spawn(name, args, { stdio: ["ignore", "pipe", "pipe"] });
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    const finish = (error?: Error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      if (error) reject(error);
      else resolve(Buffer.concat(chunks).toString("utf8"));
    };
    const abort = () => {
      child.kill("SIGKILL");
      finish(new Error("TikTok media processing cancelled."));
    };
    const timer = setTimeout(
      () => {
        child.kill("SIGKILL");
        finish(new Error("TikTok media processing timed out."));
      },
      name === "ffprobe" ? 20_000 : 60_000,
    );
    signal?.addEventListener("abort", abort, { once: true });
    for (const stream of [child.stdout, child.stderr])
      stream.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > 64_000) {
          child.kill("SIGKILL");
          finish(
            new Error("TikTok media processor output exceeded the limit."),
          );
        } else if (stream === child.stdout) chunks.push(chunk);
      });
    child.on("error", () =>
      finish(new Error("TikTok media processor could not start.")),
    );
    child.on("close", (code) =>
      finish(
        code === 0
          ? undefined
          : new Error("TikTok media failed container validation."),
      ),
    );
    if (signal?.aborted) abort();
  });
}
export async function checkTikTokDependencies() {
  const names = ["ffprobe", "ffmpeg"] as const;
  return Object.fromEntries(
    await Promise.all(
      names.map(async (name) => {
        try {
          const { stdout } = await runFile(name, ["-version"], {
            timeout: 10_000,
          });
          return [
            name,
            { available: true, version: stdout.split("\n")[0].slice(0, 200) },
          ];
        } catch {
          return [name, { available: false, version: null }];
        }
      }),
    ),
  );
}
function assertSelected(url: string, asset: Asset) {
  const identity = identifyTikTokUrl(url);
  if (
    identity.kind !== "video" ||
    asset.kind !== "video" ||
    asset.source?.owner !== "root" ||
    asset.source.id !== identity.objectId ||
    !asset.url
  )
    throw new Error("Selected TikTok video does not belong to this post.");
  validateTikTokHost(asset.url, "media");
}
async function acquireSelected(options: {
  url: string;
  asset: Asset;
  outputDir: string;
  signal?: AbortSignal;
  maxBytes?: number;
  maxDuration?: number;
  onProgress?: (progress: number | null) => void;
}): Promise<{ file: FileInfo; hasAudio: boolean; duration: number }> {
  assertSelected(options.url, options.asset);
  options.signal?.throwIfAborted();
  const root = await realpath(options.outputDir);
  const temporary = await mkdtemp(join(root, ".tiktok-"));
  try {
    const response = await fetchBounded(options.asset.url!, {
      validateUrl: (value) => validateTikTokHost(value, "media"),
      signal: options.signal,
      maxBytes: Math.min(
        options.maxBytes ?? 512 * 1024 * 1024,
        512 * 1024 * 1024,
      ),
    });
    if (!["video/mp4", "video/webm", "video/quicktime"].includes(response.mime))
      throw new Error("TikTok media MIME is not video.");
    const demuxer = videoDemuxer(response.bytes, response.mime);
    const path = join(temporary, "source");
    await writeFile(path, response.bytes, { flag: "wx", mode: 0o600 });
    const localInput = [
      "-protocol_whitelist",
      "file",
      "-f",
      demuxer,
      ...(demuxer === "mov"
        ? ["-enable_drefs", "0", "-use_absolute_path", "0"]
        : []),
    ];
    const stdout = await runMedia(
      "ffprobe",
      [
        "-v",
        "error",
        ...localInput,
        "-show_entries",
        "format=duration:stream=codec_type,width,height,codec_name",
        "-of",
        "json",
        path,
      ],
      options.signal,
    );
    const probe = JSON.parse(stdout) as {
      format?: { duration?: string };
      streams?: {
        codec_type: string;
        width?: number;
        height?: number;
        codec_name?: string;
      }[];
    };
    const video = probe.streams?.find((x) => x.codec_type === "video");
    const duration = Number(probe.format?.duration);
    if (
      !video ||
      !Number.isFinite(duration) ||
      duration <= 0 ||
      duration > (options.maxDuration ?? 3600)
    )
      throw new Error("TikTok media failed video or duration validation.");
    await runMedia(
      "ffmpeg",
      ["-v", "error", ...localInput, "-i", path, "-f", "null", "-"],
      options.signal,
    );
    const ext =
      response.mime === "video/webm"
        ? "webm"
        : response.mime === "video/quicktime"
          ? "mov"
          : "mp4";
    const output = join(root, `tiktok-${randomUUID()}.${ext}`);
    options.signal?.throwIfAborted();
    await rename(path, output);
    options.onProgress?.(100);
    return {
      file: {
        path: output,
        mime: response.mime,
        size: response.bytes.length,
        width: video.width ?? null,
        height: video.height ?? null,
        codecs: video.codec_name ?? null,
      },
      hasAudio: Boolean(probe.streams?.some((x) => x.codec_type === "audio")),
      duration,
    };
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}
export async function downloadTikTokVideo(options: {
  url: string;
  asset: Asset;
  outputDir: string;
  signal?: AbortSignal;
  maxBytes?: number;
  quality?: "best" | "480p" | "720p" | "1080p";
  onProgress?: (progress: number | null) => void;
}): Promise<FileInfo> {
  if (options.quality && options.quality !== "best")
    throw new Error("TikTok exposes only the source video quality.");
  await mkdir(options.outputDir, { recursive: true, mode: 0o700 });
  return (await acquireSelected(options)).file;
}
export async function acquireTikTokAudio(options: {
  url: string;
  asset: Asset;
  assetId: string;
  outputDir: string;
  signal: AbortSignal;
  maxBytes: number;
  maxDuration: number;
}) {
  if (options.asset.id !== options.assetId)
    throw new Error("Selected asset ID mismatch.");
  await mkdir(options.outputDir, { recursive: true, mode: 0o700 });
  const result = await acquireSelected(options);
  if (!result.hasAudio) {
    await rm(result.file.path, { force: true });
    return { path: null, duration: result.duration, hasAudio: false };
  }
  return { path: result.file.path, duration: result.duration, hasAudio: true };
}
