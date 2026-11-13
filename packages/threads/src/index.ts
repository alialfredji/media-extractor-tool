import { parsePublicEmbed } from "./embed.js";
import {
  hasThreadsStructuredContent,
  structuredThreads,
} from "./structured.js";
import { fetchBounded } from "@extractor/transport";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { extractionSchema, type Extraction } from "@extractor/contracts";
import type { Asset } from "@extractor/contracts";
import { writeFile, rm, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const PAGE_HOSTS = new Set([
  "m.threads.com",
  "m.threads.net",
  "threads.com",
  "www.threads.com",
  "threads.net",
  "www.threads.net",
]);
const IMAGE_HOSTS = ["cdninstagram.com", "fbcdn.net"];

export function validateThreadsUrl(
  value: string,
  kind: "page" | "embed" | "image" | "video" | "audio",
): URL {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.port)
    throw new Error("Only credential-free Threads HTTPS URLs are allowed.");
  const host = url.hostname.toLowerCase();
  const allowed =
    kind === "page" || kind === "embed"
      ? PAGE_HOSTS.has(host)
      : IMAGE_HOSTS.some((base) => host === base || host.endsWith(`.${base}`));
  if (!allowed) throw new Error("Unexpected Threads destination host.");
  if (kind === "page" || kind === "embed") {
    const identity = identifyPath(url);
    if (kind === "embed" && identity.kind !== "post")
      throw new Error("Unexpected Threads embed path.");
  }
  if (kind === "image" && !/^\/v\//.test(url.pathname))
    throw new Error("Unexpected Threads image path.");
  if (kind === "video" && !/^(?:\/o1\/v\/|\/v\/t16\/)/.test(url.pathname))
    throw new Error("Unexpected Threads video path.");
  if (kind === "audio" && !/^(?:\/o1\/v\/|\/v\/t[0-9]+\/)/.test(url.pathname))
    throw new Error("Unexpected Threads audio path.");
  return url;
}

function identifyPath(url: URL) {
  const path = url.pathname.replace(/\/$/, "");
  const post =
    /^(?:\/@([A-Za-z0-9._]{1,30}))?\/post\/([A-Za-z0-9_-]{5,30})(?:\/embed)?$/.exec(
      path,
    );
  if (post)
    return {
      kind: "post" as const,
      handle: post[1] ?? "",
      shortcode: post[2],
      path: path.replace(/\/embed$/, ""),
    };
  const profile = /^\/@([A-Za-z0-9._]{1,30})$/.exec(path);
  if (profile)
    return {
      kind: "profile" as const,
      handle: profile[1],
      shortcode: profile[1],
      path,
    };
  const other = /^\/(share|t|f)\/([A-Za-z0-9_.-]{1,100})$/.exec(path);
  if (other)
    return {
      kind:
        other[1] === "share"
          ? ("share" as const)
          : other[1] === "t"
            ? ("topic" as const)
            : ("feed" as const),
      handle: "",
      shortcode: other[2],
      path,
    };
  if (path === "")
    return { kind: "page" as const, handle: "", shortcode: "", path: "/" };
  throw new Error("Unsupported Threads path.");
}
export function identifyThreadsUrl(value: string) {
  const url = validateThreadsUrl(value, "page");
  const identity = identifyPath(url);
  return {
    ...identity,
    canonicalUrl: "https://www.threads.com" + identity.path,
  };
}

function decodeEntities(value: string): string {
  return value.replace(
    /&(?:amp|quot|apos|lt|gt|#\d+|#x[\da-f]+);/gi,
    (entity) => {
      const named: Record<string, string> = {
        "&amp;": "&",
        "&quot;": '"',
        "&apos;": "'",
        "&lt;": "<",
        "&gt;": ">",
      };
      if (named[entity.toLowerCase()]) return named[entity.toLowerCase()];
      const hex = /^&#x/i.test(entity);
      const n = Number.parseInt(entity.slice(hex ? 3 : 2, -1), hex ? 16 : 10);
      return Number.isInteger(n) &&
        n > 0 &&
        n <= 0x10ffff &&
        !(n >= 0xd800 && n <= 0xdfff)
        ? String.fromCodePoint(n)
        : entity;
    },
  );
}

function meta(html: string, property: string): string | null {
  const escaped = property.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tags = html.match(/<meta\s+[^>]{0,4096}>/gi) ?? [];
  for (const tag of tags) {
    if (!new RegExp(`(?:property|name)=["']${escaped}["']`, "i").test(tag))
      continue;
    const match = /content=["']([^"']{0,4096})["']/i.exec(tag);
    if (match) return decodeEntities(match[1]);
  }
  return null;
}

export function parseThreadsEmbed(html: string) {
  return parsePublicEmbed(html, validateThreadsUrl);
}

export function parseThreadsPage(html: string, submittedUrl: string) {
  const identity = identifyThreadsUrl(submittedUrl);
  const embedded = parseThreadsEmbed(html);
  const title = meta(html, "og:title") ?? embedded.authorHandle;
  const text = meta(html, "og:description") ?? embedded.text;
  const canonical = meta(html, "og:url") ?? embedded.canonicalUrl;
  const actual = canonical ? identifyThreadsUrl(canonical) : identity;
  if (actual.shortcode !== identity.shortcode)
    throw new Error("Threads returned a different post.");
  if (
    (!title ||
      !text ||
      /^(log in|sign up|say more with threads)(?:\s|$)/i.test(text ?? "")) &&
    !hasThreadsStructuredContent(html, identity.shortcode, identity.kind)
  )
    throw new Error("Public Threads post data unavailable.");
  const candidate = meta(html, "og:image");
  let previewImageUrl: string | null = null;
  if (candidate) {
    try {
      previewImageUrl = validateThreadsUrl(candidate, "image").href;
    } catch {
      /* Omit unsafe derived media. */
    }
  }
  return {
    ...actual,
    title: title ?? "",
    text: text ?? "",
    previewImageUrl,
    videoUrl: null,
    context: [] as never[],
    html,
    metadataSource: meta(html, "og:title")
      ? "public_page_open_graph"
      : embedded.text !== null
        ? "public_embed_html"
        : "structured_page",
  };
}

export async function fetchThreadsPage(url: string, signal?: AbortSignal) {
  const identity = identifyThreadsUrl(url);
  const response = await fetchBounded(identity.canonicalUrl, {
    validateUrl: (value) => validateThreadsUrl(value, "page"),
    maxBytes: 4 * 1024 * 1024,
    signal,
    headers: { Accept: "text/html" },
  });
  if (response.mime !== "text/html")
    throw new Error("Unexpected Threads page response.");
  const finalIdentity = identifyThreadsUrl(response.url);
  if (
    identity.kind !== "share" &&
    finalIdentity.shortcode !== identity.shortcode
  )
    throw new Error("Threads redirected to a different post.");
  const page = parseThreadsPage(
    response.bytes.toString("utf8"),
    finalIdentity.canonicalUrl,
  );
  return page;
}

export type ThreadsPage = ReturnType<typeof parseThreadsPage>;

export function threadsExtraction(
  page: ThreadsPage,
  submittedUrl: string,
  embed?: ReturnType<typeof parseThreadsEmbed>,
): Extraction {
  const authorName =
    /^(.+?)\s+\(@[^)]+\) on Threads$/i.exec(page.title)?.[1] ?? null;
  const value: Extraction = {
    schemaVersion: "1",
    id: randomUUID(),
    extractedAt: new Date().toISOString(),
    submittedUrl,
    canonicalUrl: page.canonicalUrl,
    resolvedUrl: page.canonicalUrl,
    platform: "threads",
    objectId: page.shortcode,
    kind: page.kind === "share" ? "post" : page.kind,
    title: page.text.slice(0, 120),
    titleOrigin: "derived",
    description: page.text,
    author: {
      name: authorName,
      channelId: null,
      handle: page.handle || null,
      url: `https://www.threads.com/@${page.handle}`,
    },
    publishedAt: null,
    publishedText: embed?.publishedText ?? null,
    duration: null,
    counts: {
      views: null,
      likes: embed?.counts.likes ?? null,
      comments: embed?.counts.comments ?? null,
      reposts: embed?.counts.reposts ?? null,
      quotes: embed?.counts.quotes ?? null,
      approximate: embed?.counts.approximate ?? false,
    },
    assets: embed?.media.length
      ? embed.media.map((media) => ({
          id: randomUUID(),
          kind: media.kind,
          source: {
            id: `${page.shortcode}:${media.position}`,
            owner: "root" as const,
          },
          url: media.url,
          width: null,
          height: null,
          alt: null,
          mime: null,
          actions:
            media.kind === "image"
              ? ["preview" as const, "download" as const]
              : ["download" as const],
        }))
      : page.previewImageUrl
        ? [
            {
              id: randomUUID(),
              kind: "thumbnail",
              url: page.previewImageUrl,
              width: null,
              height: null,
              alt: "Threads preview image; original media unavailable",
              mime: null,
              actions: ["preview"],
            },
          ]
        : [],
    transcript: {
      state: embed?.media.some((m) => m.kind === "video")
        ? "unavailable"
        : "not_applicable",
      reason: "No public source captions were exposed.",
      language: null,
      label: null,
      autogenerated: null,
      text: null,
      segments: [],
    },
    chapters: [],
    relations: [],
    diagnostics: {
      extractorVersion: "0.1.0",
      sources: [page.metadataSource],
      warnings: [
        embed?.media.length
          ? "Public embed media is available; conversation context remains partial or unavailable."
          : "Only public page metadata and a preview thumbnail were available; original media and conversation context were not resolved.",
      ],
      partialFailures: [],
      fieldAvailability: {
        originalMedia: embed?.media.length ? "public_embed" : "unavailable",
        conversationContext: "unavailable",
      },
    },
  };
  const normalized = structuredThreads(page.html, value, validateThreadsUrl);
  if (
    !normalized.title &&
    !normalized.description &&
    !normalized.assets.some((asset) => asset.kind !== "thumbnail") &&
    !normalized.diagnostics.sources.includes("embedded_public_json")
  )
    throw new Error(
      "Public Threads page contained no useful content for this object.",
    );
  return extractionSchema.parse(normalized);
}

export async function extractThreads(
  input: { url: string; debug?: boolean },
  options: { signal?: AbortSignal } = {},
) {
  const signal = options.signal
    ? AbortSignal.any([options.signal, AbortSignal.timeout(45000)])
    : AbortSignal.timeout(45000);
  const requested = identifyThreadsUrl(input.url);
  let identity = requested;
  let remaining = 5 * 1024 * 1024;
  const warnings: string[] = [];
  const sources: string[] = [];
  let rateLimited = false;
  let best: Extraction | undefined;
  const score = (e: Extraction) =>
    (e.diagnostics.sources.includes("embedded_public_json") ? 1000000 : 0) +
    (e.conversation?.capturedCount ?? 0) * 10000 +
    (e.description?.length ?? 0) +
    e.assets.filter((a) => a.kind !== "thumbnail").length;
  const request = async (target: string, embed: boolean) => {
    signal.throwIfAborted();
    if (remaining <= 0)
      throw new Error("Aggregate Threads response budget exhausted.");
    const allowance = Math.min(remaining, (embed ? 1 : 4) * 1024 * 1024);
    let response;
    try {
      response = await fetchBounded(target, {
        validateUrl: (v) => {
          const checked = validateThreadsUrl(v, embed ? "embed" : "page");
          const candidate = identifyThreadsUrl(checked.href);
          // Preserve a share's observed post identity even if a later hop goes to
          // a login shell, so that the exact post embed can still be attempted.
          if (identity.kind === "share" && candidate.kind === "post")
            identity = candidate;
          if (
            identity.kind === "post" &&
            candidate.kind === "post" &&
            identity.shortcode !== candidate.shortcode
          )
            throw new Error("Threads redirected to a different object.");
          return checked;
        },
        signal,
        maxBytes: allowance,
        headers: { Accept: "text/html" },
      });
    } catch (error) {
      remaining -= allowance;
      throw error;
    }
    remaining -= response.bytes.length;
    signal.throwIfAborted();
    if (response.mime !== "text/html")
      throw new Error("Unexpected Threads page response.");
    const resolved = identifyThreadsUrl(response.url);
    if (
      identity.kind !== "share" &&
      (resolved.shortcode !== identity.shortcode ||
        resolved.kind !== identity.kind)
    )
      throw new Error("Threads redirected to a different object.");
    if (resolved.kind === "share")
      throw new Error("Threads share URL did not resolve to public content.");
    identity = resolved;
    const html = response.bytes.toString("utf8");
    const page = parseThreadsPage(html, resolved.canonicalUrl);
    const result = threadsExtraction(page, input.url, parseThreadsEmbed(html));
    result.resolvedUrl = resolved.canonicalUrl;
    result.diagnostics.sources.push(embed ? "public_embed" : "public_page");
    sources.push(embed ? "public_embed" : "public_page");
    return result;
  };
  const failed = (phase: string, error: unknown) => {
    signal.throwIfAborted();
    if (error instanceof Error && /HTTP 429|rate limited/i.test(error.message))
      rateLimited = true;
    warnings.push(
      phase +
        " did not expose usable public data within the configured limits.",
    );
  };
  try {
    best = await request(requested.canonicalUrl, false);
  } catch (error) {
    failed("Initial page", error);
  }
  let retried = false;
  const retryMissingReplies = async () => {
    if (
      retried ||
      !best ||
      identity.kind !== "post" ||
      (best.conversation?.capturedCount ?? 0) > 0 ||
      (best.counts.comments ?? 0) <= 0
    )
      return;
    retried = true;
    try {
      const retry = await request(identity.canonicalUrl, false);
      if (score(retry) > score(best)) best = retry;
    } catch (error) {
      failed("Missing-reply retry", error);
    }
  };
  await retryMissingReplies();
  if (
    identity.kind === "post" &&
    (!best || !best.diagnostics.sources.includes("embedded_public_json"))
  ) {
    try {
      const fallback = await request(identity.canonicalUrl + "/embed", true);
      if (!best || score(fallback) > score(best)) best = fallback;
    } catch (error) {
      failed("Embed fallback", error);
    }
  }
  await retryMissingReplies();
  if (!best)
    throw new Error(
      rateLimited
        ? "Threads rate limited public acquisition."
        : "Threads content unavailable after bounded public page and exact-post embed acquisition.",
    );
  best.diagnostics.sources = [
    ...new Set([...best.diagnostics.sources, ...sources]),
  ];
  best.diagnostics.warnings.push(...warnings);
  best.diagnostics.fieldAvailability.metadata =
    best.description || best.title ? "available" : "unavailable";
  best.diagnostics.fieldAvailability.sourceCaptions = best.assets.some(
    (a) => a.captions?.state === "available",
  )
    ? "available"
    : best.postTranscript?.text
      ? "post_scoped"
      : best.unassignedTranscript
        ? "unassigned"
        : "unavailable";
  best.diagnostics.fieldAvailability.media = best.assets.some(
    (a) => a.kind !== "thumbnail",
  )
    ? "available"
    : "unavailable";
  signal.throwIfAborted();
  return extractionSchema.parse(best);
}

export async function safeThreadsImageFetch(
  url: string,
  options: { signal?: AbortSignal; maxBytes?: number } = {},
) {
  const response = await fetchBounded(url, {
    validateUrl: (value) => validateThreadsUrl(value, "image"),
    signal: options.signal,
    maxBytes: Math.min(options.maxBytes ?? 20 * 1024 * 1024, 20 * 1024 * 1024),
  });
  if (
    ![
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/gif",
      "image/avif",
    ].includes(response.mime)
  )
    throw new Error("Unsupported image MIME type.");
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
      heif: "image/avif",
    } as Record<string, string>
  )[metadata.format ?? ""];
  if (!mime || mime !== response.mime)
    throw new Error("Image signature does not match MIME type.");
  return {
    bytes: response.bytes,
    mime,
    width: metadata.width ?? null,
    height: metadata.height ?? null,
  };
}

export async function checkThreadsDependencies() {
  try {
    const { stdout } = await execFileAsync("ffprobe", ["-version"], {
      timeout: 5000,
      maxBuffer: 32 * 1024,
    });
    return {
      ffprobe: {
        available: true,
        version: stdout.split("\n")[0].slice(0, 200),
      },
    };
  } catch {
    return { ffprobe: { available: false, version: null } };
  }
}

const execFileAsync = promisify(execFile);
function validateMp4Atoms(bytes: Buffer) {
  const containers = new Set([
    "moov",
    "trak",
    "mdia",
    "minf",
    "dinf",
    "mvex",
    "moof",
    "traf",
  ]);
  const topLevel = new Set([
    "ftyp",
    "moov",
    "mdat",
    "free",
    "skip",
    "sidx",
    "moof",
    "mfra",
    "styp",
    "emsg",
    "prft",
  ]);
  let hasMoov = false;
  let hasMdat = false;
  function boxes(start: number, end: number, depth: number) {
    if (depth > 8) throw new Error("MP4 box nesting exceeds the limit.");
    let offset = start;
    while (offset < end) {
      if (end - offset < 8) throw new Error("Invalid MP4 box boundary.");
      let size = bytes.readUInt32BE(offset);
      const type = bytes.toString("ascii", offset + 4, offset + 8);
      let header = 8;
      if (size === 1) {
        if (end - offset < 16) throw new Error("Invalid extended MP4 box.");
        const large = bytes.readBigUInt64BE(offset + 8);
        if (large > BigInt(Number.MAX_SAFE_INTEGER))
          throw new Error("Oversized MP4 box.");
        size = Number(large);
        header = 16;
      } else if (size === 0) size = end - offset;
      if (size < header || offset + size > end)
        throw new Error("Invalid MP4 box size.");
      if (depth === 0) {
        if (!topLevel.has(type))
          throw new Error("Unexpected MP4 top-level box.");
        if (type === "moov") hasMoov = true;
        if (type === "mdat") hasMdat = true;
      }
      if (["rmra", "rmda", "rdrf", "alis", "iloc"].includes(type))
        throw new Error("External MP4 references are unavailable.");
      if (type === "dref") {
        if (size < header + 8) throw new Error("Invalid MP4 data reference.");
        const count = bytes.readUInt32BE(offset + header + 4);
        if (count > 32) throw new Error("Too many MP4 data references.");
        let entry = offset + header + 8;
        for (let i = 0; i < count; i++) {
          if (entry + 12 > offset + size)
            throw new Error("Invalid MP4 data reference.");
          const length = bytes.readUInt32BE(entry);
          if (
            length < 12 ||
            entry + length > offset + size ||
            bytes.toString("ascii", entry + 4, entry + 8) !== "url " ||
            bytes.readUInt32BE(entry + 8) !== 1 ||
            length !== 12
          )
            throw new Error("External MP4 data reference is unavailable.");
          entry += length;
        }
        if (entry !== offset + size)
          throw new Error("Invalid MP4 data reference length.");
      }
      if (containers.has(type))
        boxes(offset + header, offset + size, depth + 1);
      offset += size;
    }
  }
  if (
    bytes.length < 24 ||
    bytes.readUInt32BE(0) < 16 ||
    bytes.toString("ascii", 4, 8) !== "ftyp"
  )
    throw new Error("Threads video response is not an MP4 container.");
  boxes(0, bytes.length, 0);
  if (!hasMoov || !hasMdat) throw new Error("MP4 media boxes are missing.");
}

function selectedVideo(input: { url: string; asset: Asset }) {
  const identity = identifyThreadsUrl(input.url);
  const source = input.asset.source;
  if (
    !["video", "audio"].includes(input.asset.kind) ||
    !source ||
    !/^[A-Za-z0-9_-]{1,30}:[0-9]{1,2}$/.test(source.id) ||
    (source.owner === "root" &&
      !source.id.startsWith(identity.shortcode + ":")) ||
    (source.owner === "related" &&
      (!source.postId || !source.id.startsWith(source.postId + ":"))) ||
    !input.asset.url
  )
    throw new Error("Selected Threads video source identity is invalid.");
  return validateThreadsUrl(
    input.asset.url,
    input.asset.kind === "audio" ? "audio" : "video",
  ).href;
}

async function fetchSelectedMp4(
  mediaUrl: string,
  signal: AbortSignal | undefined,
  maxBytes: number,
  audioOnly = false,
) {
  signal?.throwIfAborted();
  const response = await fetchBounded(mediaUrl, {
    validateUrl: (value) =>
      validateThreadsUrl(value, audioOnly ? "audio" : "video"),
    signal,
    maxBytes: Math.min(maxBytes, 512 * 1024 * 1024),
  });
  const formats: Record<string, { format: string; extension: string }> = {
    "audio/mpeg": { format: "mp3", extension: "mp3" },
    "audio/ogg": { format: "ogg", extension: "ogg" },
    "audio/wav": { format: "wav", extension: "wav" },
    "audio/x-wav": { format: "wav", extension: "wav" },
  };
  const other = audioOnly ? formats[response.mime] : undefined;
  if (other) {
    const bytes = response.bytes;
    const valid =
      other.format === "mp3"
        ? bytes.subarray(0, 3).toString() === "ID3" ||
          (bytes.length > 2 && bytes[0] === 255 && (bytes[1] & 224) === 224)
        : other.format === "ogg"
          ? bytes.subarray(0, 4).toString() === "OggS"
          : bytes.subarray(0, 4).toString() === "RIFF" &&
            bytes.subarray(8, 12).toString() === "WAVE";
    if (!valid) throw new Error("Threads audio signature does not match MIME.");
    return {
      bytes,
      mime: response.mime === "audio/x-wav" ? "audio/wav" : response.mime,
      ...other,
    };
  }
  if (
    !(audioOnly ? ["audio/mp4", "video/mp4"] : ["video/mp4"]).includes(
      response.mime,
    )
  )
    throw new Error("Threads media MIME is unsupported.");
  validateMp4Atoms(response.bytes);
  return {
    bytes: response.bytes,
    mime: audioOnly ? "audio/mp4" : "video/mp4",
    format: "mov",
    extension: "mp4",
  };
}

async function probeSelectedMp4(
  file: string,
  signal: AbortSignal | undefined,
  maxDuration: number,
  audioOnly = false,
  format = "mov",
) {
  const { stdout } = await execFileAsync(
    "ffprobe",
    [
      "-v",
      "error",
      "-f",
      format,
      "-protocol_whitelist",
      "file",
      ...(format === "mov"
        ? ["-enable_drefs", "0", "-use_absolute_path", "0"]
        : []),
      "-show_streams",
      "-show_format",
      "-of",
      "json",
      file,
    ],
    { timeout: 15_000, signal, maxBuffer: 512 * 1024 },
  );
  const probe = JSON.parse(stdout) as {
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
    }>;
    format?: { duration?: string; format_name?: string };
  };
  const streams = probe.streams ?? [];
  const video = streams.find((s) => s.codec_type === "video");
  const duration = Number(probe.format?.duration);
  if (
    !probe.format?.format_name
      ?.split(",")
      .some((name) =>
        (format === "mov" ? ["mov", "mp4"] : [format]).includes(name),
      ) ||
    (!audioOnly && (!video?.codec_name || !video.width || !video.height)) ||
    (audioOnly && !streams.some((s) => s.codec_type === "audio")) ||
    streams.some(
      (s) => !["video", "audio"].includes(s.codec_type ?? "") || !s.codec_name,
    ) ||
    !Number.isFinite(duration) ||
    duration <= 0 ||
    duration > maxDuration
  )
    throw new Error("Threads MP4 streams or duration are invalid.");
  return {
    streams,
    video,
    duration,
    hasAudio: streams.some((s) => s.codec_type === "audio"),
  };
}

export async function downloadThreadsVideo(input: {
  url: string;
  asset: Asset;
  outputDir: string;
  signal?: AbortSignal;
  maxBytes?: number;
  quality?: "best" | "480p" | "720p" | "1080p";
  onProgress?: (progress: number | null) => void;
}) {
  const mediaUrl = selectedVideo(input);
  if ((input.quality ?? "best") !== "best")
    throw new Error(
      "Only best is available for the public Threads embed rendition.",
    );
  const media = await fetchSelectedMp4(
    mediaUrl,
    input.signal,
    input.maxBytes ?? 512 * 1024 * 1024,
    input.asset.kind === "audio",
  );
  const bytes = media.bytes;
  const file = resolve(
    input.outputDir,
    `threads-${randomUUID()}.${media.extension}`,
  );
  try {
    await writeFile(file, bytes, { flag: "wx", mode: 0o600 });
    input.signal?.throwIfAborted();
    const probe = await probeSelectedMp4(
      file,
      input.signal,
      600,
      input.asset.kind === "audio",
      media.format,
    );
    const info = await stat(file);
    if (!info.isFile() || info.size !== bytes.length)
      throw new Error("Threads video file was not retained intact.");
    input.onProgress?.(100);
    return {
      path: file,
      mime: media.mime,
      size: info.size,
      width: probe.video?.width ?? null,
      height: probe.video?.height ?? null,
      codecs:
        probe.streams
          ?.map((s) => s.codec_name)
          .filter(Boolean)
          .join(",") || null,
    };
  } catch (error) {
    await rm(file, { force: true });
    throw error;
  }
}

export async function acquireThreadsAudio(input: {
  url: string;
  asset: Asset;
  assetId: string;
  outputDir: string;
  signal: AbortSignal;
  maxBytes: number;
  maxDuration: number;
}): Promise<{ path: string | null; duration: number; hasAudio: boolean }> {
  if (input.asset.id !== input.assetId)
    throw new Error("Selected Threads asset ID is invalid.");
  const mediaUrl = selectedVideo(input);
  const media = await fetchSelectedMp4(
    mediaUrl,
    input.signal,
    input.maxBytes,
    input.asset.kind === "audio",
  );
  const bytes = media.bytes;
  const format = media.format;
  const file = resolve(
    input.outputDir,
    `threads-audio-${randomUUID()}.${media.extension}`,
  );
  const audioFile = resolve(
    input.outputDir,
    `threads-audio-${randomUUID()}.wav`,
  );
  try {
    await writeFile(file, bytes, { flag: "wx", mode: 0o600 });
    input.signal.throwIfAborted();
    const probe = await probeSelectedMp4(
      file,
      input.signal,
      Math.min(input.maxDuration, 600),
      input.asset.kind === "audio",
      format,
    );
    const info = await stat(file);
    if (!info.isFile() || info.size !== bytes.length)
      throw new Error("Threads audio source was not retained intact.");
    if (!probe.hasAudio) {
      await rm(file, { force: true });
      return { path: null, duration: probe.duration, hasAudio: false };
    }
    await execFileAsync(
      "ffmpeg",
      [
        "-nostdin",
        "-v",
        "error",
        "-f",
        format,
        "-protocol_whitelist",
        "file",
        ...(format === "mov"
          ? ["-enable_drefs", "0", "-use_absolute_path", "0"]
          : []),
        "-i",
        file,
        "-map",
        "0:a:0",
        "-vn",
        "-ar",
        "16000",
        "-ac",
        "1",
        "-c:a",
        "pcm_s16le",
        "-fs",
        String(Math.min(input.maxBytes, 21 * 1024 * 1024)),
        "-y",
        audioFile,
      ],
      { timeout: 120_000, signal: input.signal, maxBuffer: 32 * 1024 },
    );
    const output = await stat(audioFile);
    if (!output.isFile() || output.size < 44 || output.size >= input.maxBytes)
      throw new Error("Threads decoded audio exceeds its byte limit.");
    input.signal.throwIfAborted();
    await rm(file, { force: true });
    return { path: audioFile, duration: probe.duration, hasAudio: true };
  } catch (error) {
    await rm(file, { force: true });
    await rm(audioFile, { force: true });
    throw error;
  }
}
