import { randomUUID } from "node:crypto";
import { writeFile, mkdir, rm, realpath } from "node:fs/promises";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import sharp from "sharp";
import {
  extractionSchema,
  type Extraction,
  type Asset,
  type FileInfo,
} from "@extractor/contracts";
import { fetchBounded } from "@extractor/transport";

export function identifyLinkedInUrl(value: string) {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.hostname !== "www.linkedin.com" ||
    url.port ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/^\/(?:posts\/[A-Za-z0-9_-]+|pulse\/[A-Za-z0-9_-]+)\/?$/.test(url.pathname)
  )
    throw new Error("Unsupported LinkedIn public URL.");
  return {
    canonicalUrl: `https://www.linkedin.com${url.pathname.replace(/\/$/, "")}`,
  };
}

function sameLinkedInObject(requested: string, returned: string) {
  const original = identifyLinkedInUrl(requested).canonicalUrl;
  const final = identifyLinkedInUrl(returned).canonicalUrl;
  if (original === final) return final;
  const originalId = original.match(/activity-(\d{10,})/i)?.[1];
  const finalId = final.match(/activity-(\d{10,})/i)?.[1];
  if (
    originalId &&
    originalId === finalId &&
    original.includes("/posts/") &&
    final.includes("/posts/")
  )
    return final;
  throw new Error("LinkedIn redirected to a different public object.");
}

export function validateLinkedInMediaUrl(value: string) {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.hostname !== "media.licdn.com" ||
    url.port ||
    url.username ||
    url.password ||
    url.hash ||
    !/^\/dms\/image\/[A-Za-z0-9/_-]+$/.test(url.pathname)
  )
    throw new Error("Unsupported LinkedIn image URL.");
  return url;
}

export function validateLinkedInVideoUrl(value: string) {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.hostname !== "dms.licdn.com" ||
    url.port ||
    url.username ||
    url.password ||
    url.hash ||
    !/^\/playlist\/vid\/v2\/[A-Za-z0-9/_-]+$/.test(url.pathname)
  )
    throw new Error("Unsupported LinkedIn video URL.");
  return url;
}

export function validateLinkedInDocumentUrl(value: string) {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.hostname !== "media.licdn.com" ||
    url.port ||
    url.username ||
    url.password ||
    url.hash ||
    !/^\/dms\/document\/[A-Za-z0-9/_-]+$/.test(url.pathname)
  )
    throw new Error("Unsupported LinkedIn document manifest URL.");
  return url;
}

const decodeHtml = (value: string) =>
  value.replace(
    /&(#x[0-9a-f]+|#\d+|amp|quot|apos|lt|gt|nbsp);/gi,
    (match, entity: string) => {
      const named: Record<string, string> = {
        amp: "&",
        quot: '"',
        apos: "'",
        lt: "<",
        gt: ">",
        nbsp: " ",
      };
      if (entity.startsWith("#")) {
        const point =
          entity[1]?.toLowerCase() === "x"
            ? Number.parseInt(entity.slice(2), 16)
            : Number(entity.slice(1));
        return point > 0 && point <= 0x10ffff
          ? String.fromCodePoint(point)
          : match;
      }
      return named[entity.toLowerCase()] ?? match;
    },
  );

export function parseDocumentConfig(value: string) {
  if (value.length > 100_000) return null;
  try {
    const doc = object(object(JSON.parse(decodeHtml(value))).doc);
    const totalPages = number(doc.totalPageCount);
    const manifest = string(doc.manifestUrl);
    if (totalPages === null || totalPages > 1000 || !manifest) return null;
    const manifestUrl = validateLinkedInDocumentUrl(manifest).href;
    const coverImages = (Array.isArray(doc.coverPages) ? doc.coverPages : [])
      .slice(0, 3)
      .map((page) => string(object(object(page).config).src))
      .filter((url): url is string => Boolean(url))
      .map((url) => validateLinkedInMediaUrl(url).href);
    return { totalPages, manifestUrl, coverImages };
  } catch {
    return null;
  }
}

function htmlText(value: string) {
  return decodeHtml(
    value
      .replace(/<\/(?:p|div|h[1-6]|li)>/gi, "\n")
      .replace(/<br\s*\/?\s*>/gi, "\n")
      .replace(/<[^>]*>/g, " ")
      .replace(/[ \t]+/g, " ")
      .replace(/\n\s+/g, "\n")
      .trim(),
  ).slice(0, 1_000_000);
}

type RecordValue = Record<string, unknown>;
const object = (value: unknown): RecordValue =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as RecordValue)
    : {};
const string = (value: unknown): string | null =>
  typeof value === "string" && value.length ? value : null;
const number = (value: unknown): number | null =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : null;

export function parseLinkedInPage(
  html: string,
  canonicalUrl: string,
): Extraction {
  if (html.length > 3_000_000)
    throw new Error("LinkedIn page exceeds size limit.");
  const scripts = [
    ...html.matchAll(
      /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
    ),
  ];
  let data: RecordValue | null = null;
  for (const script of scripts.slice(0, 20)) {
    try {
      const candidate = object(JSON.parse(script[1]));
      if (
        [
          "SocialMediaPosting",
          "Article",
          "NewsArticle",
          "VideoObject",
        ].includes(String(candidate["@type"])) &&
        (candidate["@id"] === canonicalUrl || candidate.url === canonicalUrl)
      ) {
        data = candidate;
        break;
      }
    } catch {
      /* Ignore malformed provider data. */
    }
  }
  let partialPage = false;
  if (!data) {
    const canonical = html.match(
      /<link\b[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["']/i,
    )?.[1];
    const metadata = (key: string) =>
      decodeHtml(
        html.match(
          new RegExp(
            `<meta\\b[^>]*(?:property|name)=["']${key}["'][^>]*content=["']([^"']*)["']`,
            "i",
          ),
        )?.[1] ?? "",
      ).slice(0, 5000);
    const title = metadata("og:title");
    const description = metadata("og:description") || metadata("description");
    if (
      !canonical ||
      sameLinkedInObject(canonicalUrl, canonical) !== canonicalUrl ||
      (!title && !description)
    )
      throw new Error(
        "Public LinkedIn content is unavailable or login required.",
      );
    data = {
      "@type": "SocialMediaPosting",
      headline: title || undefined,
      description: description || undefined,
    };
    partialPage = true;
  }
  const author = object(data.author ?? data.creator);
  const image = object(data.image);
  const rawImage = string(image.url ?? data.thumbnailUrl);
  const imageUrl = rawImage
    ? (() => {
        try {
          return validateLinkedInMediaUrl(rawImage).href;
        } catch {
          return null;
        }
      })()
    : null;
  const comments = number(data.commentCount);
  const commentItems = (Array.isArray(data.comment) ? data.comment : [])
    .slice(0, 50)
    .map((entry) => ({
      text: string(object(entry).text)?.slice(0, 5_000) ?? null,
      author: string(object(object(entry).author).name)?.slice(0, 200) ?? null,
    }));
  const stats = Array.isArray(data.interactionStatistic)
    ? data.interactionStatistic.map(object)
    : [];
  const likes = stats.find((entry) =>
    String(entry.interactionType).endsWith("LikeAction"),
  );
  const warnings = [];
  if (comments !== null && commentItems.length < comments)
    warnings.push(
      `Only ${commentItems.length} of ${comments} comments appears in public JSON-LD.`,
    );
  if (rawImage && !imageUrl)
    warnings.push("Provider image URL failed validation.");
  const isVideo = data["@type"] === "VideoObject";
  const rawVideo = string(data.contentUrl);
  const videoUrl = rawVideo
    ? (() => {
        try {
          return validateLinkedInVideoUrl(rawVideo).href;
        } catch {
          return null;
        }
      })()
    : null;
  if (rawVideo && !videoUrl)
    warnings.push("Provider video URL failed validation.");
  const captionText = string(data.transcript)?.slice(0, 1_000_000) ?? null;
  const assets: Array<Record<string, unknown>> = [];
  if (imageUrl)
    assets.push({
      id: "image-0",
      kind: isVideo ? "thumbnail" : "image",
      source: { id: imageUrl, owner: "root" },
      url: imageUrl,
      width: null,
      height: null,
      alt: string(image.caption) ?? string(image.description),
      mime: null,
      actions: ["preview", "download"],
    });
  if (videoUrl)
    assets.push({
      id: "video-0",
      kind: "video",
      source: { id: videoUrl, owner: "root" },
      url: null,
      width: number(data.width),
      height: number(data.height),
      alt: null,
      mime: "video/mp4",
      actions: ["download"],
      ...(captionText
        ? {
            captions: {
              state: "available",
              reason: null,
              language: null,
              label: "LinkedIn public transcript",
              autogenerated: null,
              text: captionText,
              segments: [],
            },
          }
        : {}),
    });
  const article = canonicalUrl.includes("/pulse/");
  const articleBody = article
    ? html.match(
        /<div\b[^>]*data-test-id=["']article-content-blocks["'][^>]*>([\s\S]*?)<\/article>/i,
      )?.[1]
    : null;
  const description =
    string(data.articleBody ?? data.description) ??
    (articleBody ? htmlText(articleBody) : null);
  return extractionSchema.parse({
    schemaVersion: "1",
    id: randomUUID(),
    extractedAt: new Date().toISOString(),
    submittedUrl: canonicalUrl,
    canonicalUrl,
    platform: "linkedin",
    objectId: canonicalUrl.split("/").filter(Boolean).at(-1),
    kind: "post",
    title: string(data.headline ?? data.name),
    titleOrigin: string(data.headline ?? data.name)
      ? "provider"
      : "unavailable",
    description,
    author: {
      name: string(author.name),
      channelId: null,
      url: string(author.url),
    },
    publishedAt: string(data.datePublished),
    publishedText: null,
    duration:
      typeof data.duration === "string" &&
      /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.test(data.duration)
        ? (() => {
            const m = data.duration.match(
              /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/,
            )!;
            return (
              Number(m[1] || 0) * 3600 +
              Number(m[2] || 0) * 60 +
              Number(m[3] || 0)
            );
          })()
        : null,
    counts: {
      views: null,
      likes: likes ? number(likes.userInteractionCount) : null,
      comments,
      approximate: false,
    },
    assets,
    transcript: {
      state: isVideo
        ? captionText
          ? "available"
          : "unavailable"
        : "not_applicable",
      reason: isVideo && !captionText ? "No public source transcript." : null,
      language: null,
      label: null,
      autogenerated: null,
      text: captionText,
      segments: [],
    },
    chapters: [],
    relations: [],
    diagnostics: {
      extractorVersion: "linkedin-public-jsonld-1",
      sources: [
        partialPage ? "public-page-metadata" : "public-json-ld",
        ...(articleBody ? ["public-article-html"] : []),
      ],
      warnings,
      partialFailures: partialPage
        ? [
            "Public page is incomplete or login restricted; only verified metadata was retained.",
          ]
        : [],
      fieldAvailability: {
        comments: comments === null ? "unavailable" : "sampled_json_ld",
      },
    },
    providerData: {
      comments: {
        reportedCount: comments,
        capturedCount: commentItems.length,
        items: commentItems,
      },
    },
  });
}

export async function extractLinkedIn(
  input: { url: string },
  options: { signal?: AbortSignal } = {},
) {
  const { canonicalUrl } = identifyLinkedInUrl(input.url);
  const response = await fetchBounded(canonicalUrl, {
    validateUrl: (value) => new URL(identifyLinkedInUrl(value).canonicalUrl),
    signal: options.signal,
    maxBytes: 3_000_000,
  });
  if (response.mime !== "text/html")
    throw new Error("LinkedIn did not return HTML.");
  const returnedUrl = sameLinkedInObject(canonicalUrl, response.url);
  const result = parseLinkedInPage(
    response.bytes.toString("utf8"),
    returnedUrl,
  );
  await enrichDocument(result, response.bytes.toString("utf8"), options.signal);
  result.submittedUrl = input.url;
  return result;
}

async function documentJson(url: string, signal?: AbortSignal) {
  const response = await fetchBounded(url, {
    validateUrl: validateLinkedInDocumentUrl,
    signal,
    maxBytes: 2_000_000,
  });
  if (response.mime !== "application/json")
    throw new Error("Invalid LinkedIn document manifest MIME type.");
  return object(JSON.parse(response.bytes.toString("utf8")));
}

function ownedDocumentConfig(html: string, canonicalUrl: string) {
  const activityId = canonicalUrl.match(
    /\/posts\/[^/]*activity-(\d{10,})/i,
  )?.[1];
  const articles: boolean[] = [];
  let documentIframeFound = false;
  for (const match of html.matchAll(
    /<article\b[^>]*>|<\/article\s*>|<iframe\b[^>]*>/gi,
  )) {
    const tag = match[0];
    if (/^<article\b/i.test(tag)) {
      const urn = tag.match(
        /\bdata-activity-urn=["']urn:li:activity:(\d+)["']/i,
      )?.[1];
      const owned = Boolean(activityId && urn === activityId);
      articles.push(owned);
    } else if (/^<\/article/i.test(tag)) {
      articles.pop();
    } else {
      const config = tag.match(
        /\bdata-native-document-config=["']([^"']+)["']/i,
      )?.[1];
      if (!config) continue;
      documentIframeFound = true;
      if (articles.at(-1)) return { raw: config, unowned: false };
    }
  }
  return { raw: null, unowned: documentIframeFound };
}

async function enrichDocument(
  result: Extraction,
  html: string,
  signal?: AbortSignal,
) {
  const { raw, unowned } = ownedDocumentConfig(html, result.canonicalUrl);
  if (unowned)
    result.diagnostics.partialFailures.push(
      "Document iframe is not owned by the root post.",
    );
  if (!raw) return;
  const config = parseDocumentConfig(raw);
  if (!config) {
    result.diagnostics.partialFailures.push(
      "Document configuration is invalid or unavailable.",
    );
    return;
  }
  const pages: Array<{
    position: number;
    text: string | null;
    imageAssetId: string | null;
  }> = [];
  const maximum = Math.min(config.totalPages, 100);
  try {
    const manifest = await documentJson(config.manifestUrl, signal);
    const resolutions = Array.isArray(manifest.perResolutions)
      ? manifest.perResolutions.map(object)
      : [];
    const selected =
      resolutions.find((item) => item.width === 800) ??
      resolutions.find((item) => item.width === 487);
    const imageManifestUrl = string(selected?.imageManifestUrl);
    const textManifestUrl = string(manifest.transcriptManifestUrl);
    const [imageResult, textResult] = await Promise.allSettled([
      imageManifestUrl
        ? documentJson(imageManifestUrl, signal)
        : Promise.resolve({}),
      textManifestUrl
        ? documentJson(textManifestUrl, signal)
        : Promise.resolve({}),
    ]);
    if (signal?.aborted) signal.throwIfAborted();
    if (imageResult.status === "rejected")
      result.diagnostics.partialFailures.push(
        "Document image manifest unavailable.",
      );
    if (textResult.status === "rejected")
      result.diagnostics.partialFailures.push(
        "Document text manifest unavailable.",
      );
    const imageManifest: RecordValue =
      imageResult.status === "fulfilled" ? imageResult.value : {};
    const textManifest: RecordValue =
      textResult.status === "fulfilled" ? textResult.value : {};
    const images = Array.isArray(imageManifest.pages)
      ? imageManifest.pages
      : [];
    const texts = Array.isArray(textManifest.pages) ? textManifest.pages : [];
    for (let index = 0; index < maximum; index++) {
      let imageUrl: string | null = null;
      const rawImage = string(images[index]);
      if (rawImage)
        try {
          imageUrl = validateLinkedInMediaUrl(rawImage).href;
        } catch {
          result.diagnostics.partialFailures.push(
            `Document page ${index + 1} image URL rejected.`,
          );
        }
      imageUrl ??= config.coverImages[index] ?? null;
      const assetId = imageUrl ? `document-page-${index + 1}` : null;
      if (imageUrl)
        result.assets.push({
          id: assetId!,
          kind: "image",
          source: { id: imageUrl, owner: "root" },
          url: imageUrl,
          width: null,
          height: null,
          alt: `Document page ${index + 1}`,
          mime: null,
          actions: ["preview", "download"],
        });
      const text = string(texts[index])?.slice(0, 100_000) ?? null;
      if (imageUrl || text)
        pages.push({ position: index + 1, text, imageAssetId: assetId });
    }
  } catch (error) {
    if (signal?.aborted) throw error;
    result.diagnostics.partialFailures.push(
      `Document enrichment incomplete: ${error instanceof Error ? error.message : "unknown error"}`,
    );
    for (
      let index = 0;
      index < Math.min(config.coverImages.length, maximum);
      index++
    ) {
      const url = config.coverImages[index],
        assetId = `document-page-${index + 1}`;
      result.assets.push({
        id: assetId,
        kind: "image",
        source: { id: url, owner: "root" },
        url,
        width: null,
        height: null,
        alt: `Document preview page ${index + 1}`,
        mime: null,
        actions: ["preview", "download"],
      });
      pages.push({ position: index + 1, text: null, imageAssetId: assetId });
    }
  }
  result.document = {
    totalPages: config.totalPages,
    capturedPages: pages.length,
    truncated: pages.length < config.totalPages,
    reason:
      pages.length < config.totalPages
        ? "public_manifest_incomplete_or_capture_limit"
        : null,
    pages,
  };
  result.diagnostics.sources.push("public-document-manifest");
}

export async function safeLinkedInImageFetch(
  url: string,
  options: { signal?: AbortSignal; maxBytes?: number } = {},
) {
  const response = await fetchBounded(url, {
    validateUrl: validateLinkedInMediaUrl,
    signal: options.signal,
    maxBytes: Math.min(options.maxBytes ?? 20_000_000, 20_000_000),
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
  const meta = await sharp(response.bytes, {
    limitInputPixels: 40_000_000,
    animated: false,
  }).metadata();
  const signatures: Record<string, string> = {
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    gif: "image/gif",
    heif: "image/avif",
    avif: "image/avif",
  };
  if (signatures[meta.format ?? ""] !== response.mime)
    throw new Error("Image signature does not match MIME type.");
  return {
    bytes: response.bytes,
    mime: response.mime,
    width: meta.width ?? null,
    height: meta.height ?? null,
  };
}

const exec = promisify(execFile);
export async function checkLinkedInDependencies() {
  const entries = await Promise.all(
    ["ffprobe", "ffmpeg"].map(async (name) => {
      try {
        const { stdout } = await exec(name, ["-version"], {
          timeout: 10000,
          maxBuffer: 100000,
        });
        return [
          name,
          { available: true, version: stdout.split("\n")[0].slice(0, 200) },
        ] as const;
      } catch {
        return [name, { available: false, version: null }] as const;
      }
    }),
  );
  return Object.fromEntries(entries);
}

async function acquireSelected(options: {
  url: string;
  asset: Asset;
  outputDir: string;
  signal?: AbortSignal;
  maxBytes?: number;
  quality?: "best" | "480p" | "720p" | "1080p";
  onProgress?: (progress: number | null) => void;
}): Promise<FileInfo> {
  identifyLinkedInUrl(options.url);
  const source = options.asset.source;
  if (options.asset.kind !== "video" || source?.owner !== "root")
    throw new Error("Selected LinkedIn video identity is invalid.");
  const mediaUrl = validateLinkedInVideoUrl(source.id);
  const maximum = Math.min(options.maxBytes ?? 100_000_000, 100_000_000);
  if (!Number.isSafeInteger(maximum) || maximum < 1)
    throw new Error("Invalid video size limit.");
  const root = await realpath(options.outputDir);
  const path = join(root, `linkedin-${randomUUID()}.mp4`);
  try {
    options.signal?.throwIfAborted();
    options.onProgress?.(null);
    const response = await fetchBounded(mediaUrl.href, {
      validateUrl: validateLinkedInVideoUrl,
      signal: options.signal,
      maxBytes: maximum,
    });
    if (
      response.mime !== "video/mp4" ||
      response.bytes.length < 12 ||
      response.bytes.toString("ascii", 4, 8) !== "ftyp"
    )
      throw new Error("LinkedIn source is not a valid MP4.");
    await writeFile(path, response.bytes, { flag: "wx", mode: 0o600 });
    const { stdout } = await exec(
      "ffprobe",
      [
        "-v",
        "error",
        "-f",
        "mov",
        "-protocol_whitelist",
        "file",
        "-enable_drefs",
        "0",
        "-show_format",
        "-show_streams",
        "-of",
        "json",
        path,
      ],
      { signal: options.signal, timeout: 30000, maxBuffer: 1000000 },
    );
    const probe = JSON.parse(stdout);
    if (
      !String(probe.format?.format_name ?? "")
        .split(",")
        .includes("mov")
    )
      throw new Error("LinkedIn source is not an MP4 container.");
    const streams: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
    }> = probe.streams ?? [];
    const video = streams.find((item) => item.codec_type === "video");
    if (
      !video ||
      !video.width ||
      !video.height ||
      streams.some(
        (item) =>
          !["video", "audio", "subtitle", "data"].includes(
            item.codec_type ?? "",
          ),
      )
    )
      throw new Error("LinkedIn video has no decodable video stream.");
    const cap =
      options.quality === "best" || !options.quality
        ? Infinity
        : Number.parseInt(options.quality);
    if (Math.min(video.width, video.height) > cap)
      throw new Error("Selected source exceeds requested resolution cap.");
    options.signal?.throwIfAborted();
    options.onProgress?.(100);
    return {
      path,
      mime: "video/mp4",
      size: response.bytes.length,
      width: video.width,
      height: video.height,
      codecs:
        streams
          .map((item) => item.codec_name)
          .filter(Boolean)
          .join(", ") || null,
    };
  } catch (error) {
    await rm(path, { force: true });
    throw error;
  }
}
export async function downloadLinkedInVideo(
  options: Parameters<typeof acquireSelected>[0],
) {
  return acquireSelected(options);
}
export async function acquireLinkedInAudio(options: {
  url: string;
  asset: Asset;
  assetId: string;
  outputDir: string;
  signal: AbortSignal;
  maxBytes: number;
  maxDuration: number;
}) {
  await mkdir(options.outputDir, { recursive: true, mode: 0o700 });
  const file = await acquireSelected({ ...options, quality: "best" });
  try {
    const { stdout } = await exec(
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
        file.path,
      ],
      { signal: options.signal, timeout: 30000, maxBuffer: 1000000 },
    );
    const probe = JSON.parse(stdout);
    const duration = Number(probe.format?.duration);
    if (
      !Number.isFinite(duration) ||
      duration <= 0 ||
      duration > options.maxDuration
    )
      throw new Error("LinkedIn media exceeds speech duration limit.");
    const hasAudio = (probe.streams as Array<{ codec_type?: string }>).some(
      (item) => item.codec_type === "audio",
    );
    if (!hasAudio) {
      await rm(file.path, { force: true });
      return { path: null, duration, hasAudio: false };
    }
    return { path: file.path, duration, hasAudio: true };
  } catch (error) {
    await rm(file.path, { force: true });
    throw error;
  }
}
