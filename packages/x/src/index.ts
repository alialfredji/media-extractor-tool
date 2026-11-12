import { randomUUID } from "node:crypto";
import { readFile, realpath, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { spawn } from "node:child_process";
import sharp from "sharp";
import {
  extractionSchema,
  type Asset,
  type Extraction,
  type FileInfo,
} from "@extractor/contracts";
import { fetchBounded } from "@extractor/transport";

const idPattern = /^[0-9]{5,22}$/;
const handlePattern = /^[A-Za-z0-9_]{1,15}$/;
type Obj = Record<string, unknown>;
const obj = (value: unknown): Obj =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Obj)
    : {};
const str = (value: unknown): string | null =>
  typeof value === "string" ? value : null;
const num = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

export function identifyXUrl(value: string) {
  if (typeof value !== "string" || value.length > 2048)
    throw new Error("Enter a public X status URL.");
  const url = new URL(value.trim());
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    ![
      "x.com",
      "www.x.com",
      "twitter.com",
      "www.twitter.com",
      "mobile.twitter.com",
    ].includes(url.hostname.toLowerCase())
  )
    throw new Error("Unsupported X URL.");
  const parts = url.pathname.split("/").filter(Boolean);
  if (
    !(
      (parts.length === 3 &&
        handlePattern.test(parts[0]) &&
        parts[1] === "status") ||
      (parts.length === 3 && parts[0] === "i" && parts[1] === "status")
    ) ||
    !idPattern.test(parts[2])
  )
    throw new Error("The URL does not contain a public status ID.");
  return {
    objectId: parts[2],
    canonicalUrl: `https://x.com/i/status/${parts[2]}`,
  };
}

function providerUrl(id: string) {
  return `https://api.fxtwitter.com/i/status/${id}`;
}
function syndicationUrl(id: string) {
  return `https://cdn.syndication.twimg.com/tweet-result?id=${id}&lang=en&token=0`;
}
function validateSyndication(value: string) {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    url.hostname !== "cdn.syndication.twimg.com" ||
    url.pathname !== "/tweet-result" ||
    !idPattern.test(url.searchParams.get("id") ?? "") ||
    url.searchParams.get("lang") !== "en" ||
    url.searchParams.get("token") !== "0" ||
    url.searchParams.size !== 3 ||
    url.hash
  )
    throw new Error("Unsafe X syndication destination.");
  return url;
}
function validateProvider(value: string) {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    url.hostname !== "api.fxtwitter.com" ||
    !/^\/i\/status\/[0-9]{5,22}$/.test(url.pathname) ||
    url.search ||
    url.hash
  )
    throw new Error("Unsafe X provider destination.");
  return url;
}
function validateMedia(value: string) {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    !["pbs.twimg.com", "video.twimg.com"].includes(url.hostname.toLowerCase())
  )
    throw new Error("Unsafe X media destination.");
  if (
    !url.pathname.startsWith("/media/") &&
    !url.pathname.startsWith("/tweet_video/") &&
    !url.pathname.startsWith("/ext_tw_video/") &&
    !url.pathname.startsWith("/amplify_video/") &&
    !url.pathname.startsWith("/video/")
  )
    throw new Error("Unsafe X media path.");
  return url;
}
function variantHeight(url: string, value: unknown): number | null {
  const explicit = num(value);
  if (explicit && Number.isInteger(explicit) && explicit > 0) return explicit;
  const pathHeight = Number(/\/[0-9]{2,5}x([0-9]{2,5})\//.exec(url)?.[1]);
  return Number.isInteger(pathHeight) && pathHeight > 0 ? pathHeight : null;
}
function videoVariants(media: Obj) {
  const formats = Array.isArray(media.formats) ? media.formats.map(obj) : [];
  const candidates = formats.length
    ? formats
    : [{ container: "mp4", url: media.url }];
  return candidates
    .flatMap((format) => {
      const url = str(format.url);
      if (format.container !== "mp4" || !url) return [];
      try {
        validateMedia(url);
        return [
          {
            url,
            height: variantHeight(url, format.height),
            bitrate: num(format.bitrate),
          },
        ];
      } catch {
        return [];
      }
    })
    .slice(0, 20);
}
function syndicationMedia(raw: unknown, index: number): Obj {
  const media = obj(raw);
  const variants = Array.isArray(obj(media.video_info).variants)
    ? (obj(media.video_info).variants as unknown[])
    : [];
  const formats = variants
    .map(obj)
    .filter((v) => v.content_type === "video/mp4" && typeof v.url === "string")
    .map((v) => ({ container: "mp4", url: v.url, bitrate: v.bitrate }));
  const imageUrl = str(media.media_url_https);
  const videoUrl = str(formats[0]?.url);
  return {
    id: `s${index}`,
    type: media.type === "animated_gif" ? "gif" : media.type,
    url: media.type === "photo" ? imageUrl : videoUrl,
    formats,
    width: num(obj(media.original_info).width),
    height: num(obj(media.original_info).height),
    altText: str(media.ext_alt_text),
    duration: num(obj(media.video_info).duration_millis)
      ? Number(obj(media.video_info).duration_millis) / 1000
      : null,
  };
}
function normalizeSyndication(raw: Obj): Obj {
  const id = str(raw.id_str);
  const media = Array.isArray(raw.mediaDetails)
    ? raw.mediaDetails.map(syndicationMedia)
    : [];
  const quote = obj(raw.quoted_tweet);
  return {
    id,
    text: str(raw.text),
    author: obj(raw.user),
    created_at: str(raw.created_at),
    likes: num(raw.favorite_count),
    replies: num(raw.conversation_count),
    retweets: num(raw.retweet_count),
    views: num(obj(raw.ext_views).count),
    media: { all: media },
    quote: quote.id_str ? normalizeSyndication(quote) : null,
    article: raw.article
      ? {
          ...obj(raw.article),
          id: str(obj(raw.article).rest_id) ?? str(obj(raw.article).id),
        }
      : null,
    parentId: str(raw.in_reply_to_status_id_str),
    _source: "X syndication",
  };
}
async function getTweet(id: string, signal?: AbortSignal): Promise<Obj> {
  signal?.throwIfAborted();
  try {
    const primary = await fetchBounded(syndicationUrl(id), {
      validateUrl: validateSyndication,
      signal,
      maxBytes: 2_000_000,
    });
    const body = obj(JSON.parse(primary.bytes.toString("utf8")));
    if (body.id_str === id) {
      const normalized = normalizeSyndication(body);
      if (obj(body.article).rest_id || obj(body.article).id) {
        try {
          const secondary = await fetchBounded(providerUrl(id), {
            validateUrl: validateProvider,
            signal,
            maxBytes: 2_000_000,
          });
          const fx = obj(JSON.parse(secondary.bytes.toString("utf8")));
          if (
            obj(fx.tweet).id === id &&
            obj(obj(fx.tweet).article).id ===
              (str(obj(body.article).rest_id) ?? str(obj(body.article).id))
          ) {
            normalized.article = obj(obj(fx.tweet).article);
            normalized._articleSource = "FxTwitter article enrichment";
          } else normalized._articleIncomplete = true;
        } catch (error) {
          if (signal?.aborted) throw error;
          normalized._articleIncomplete = true;
        }
      }
      return normalized;
    }
  } catch (error) {
    if (signal?.aborted) throw error;
  }
  const response = await fetchBounded(providerUrl(id), {
    validateUrl: validateProvider,
    signal,
    maxBytes: 2_000_000,
  });
  const body = obj(JSON.parse(response.bytes.toString("utf8")));
  const tweet = obj(body.tweet);
  if (body.code !== 200 || tweet.id !== id) {
    if (body.code === 404 || body.code === 403 || tweet.type === "tombstone")
      throw Object.assign(new Error("X post unavailable."), {
        code: "content_unavailable",
      });
    throw new Error("X provider response unavailable.");
  }
  return {
    ...tweet,
    _source: "FxTwitter fallback",
    _articleSource: "FxTwitter fallback",
  };
}
function mediaList(tweet: Obj) {
  return Array.isArray(obj(tweet.media).all)
    ? (obj(tweet.media).all as unknown[])
    : [];
}
function assetId(
  owner: "root" | "related",
  tweetId: string,
  media: Obj,
  index: number,
) {
  const mediaId = str(media.id) ?? String(index);
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(mediaId))
    throw new Error("Invalid X media identity.");
  return `${owner}:${tweetId}:${mediaId}:${index}`;
}
function assetsFor(tweet: Obj, owner: "root" | "related"): Asset[] {
  const tweetId = str(tweet.id);
  if (!tweetId || !idPattern.test(tweetId)) return [];
  return mediaList(tweet).flatMap((raw, index) => {
    const media = obj(raw),
      type = str(media.type);
    if (!["photo", "video", "gif"].includes(type ?? "")) return [];
    const variants = type === "photo" ? [] : videoVariants(media);
    const url = type === "photo" ? str(media.url) : variants[0]?.url;
    if (!url) return [];
    try {
      validateMedia(url);
    } catch {
      return [];
    }
    const video = type !== "photo";
    return [
      {
        id: assetId(owner, tweetId, media, index),
        kind: video ? "video" : "image",
        ...(type === "gif" ? { animated: true } : {}),
        ...(video ? { videoVariants: variants } : {}),
        source: { id: assetId(owner, tweetId, media, index), owner },
        url: video ? null : url,
        width: num(media.width),
        height: num(media.height),
        alt: str(media.altText),
        mime: video ? "video/mp4" : null,
        actions: ["preview", "download"],
      } as Asset,
    ];
  });
}
export async function extractX(
  input: { url: string },
  options: { signal?: AbortSignal } = {},
): Promise<Extraction> {
  const identity = identifyXUrl(input.url);
  const tweet = await getTweet(identity.objectId, options.signal);
  const quote = obj(tweet.quote);
  const parent = obj(tweet.replying_to_status);
  const rootAssets = assetsFor(tweet, "root");
  const quotedAssets = assetsFor(quote, "related");
  const parentAssets = assetsFor(parent, "related");
  const created = str(tweet.created_at);
  const author = obj(tweet.author);
  const text = str(tweet.text);
  const rawArticle = obj(tweet.article);
  const articleId = str(rawArticle.id);
  const blocks = Array.isArray(obj(rawArticle.content).blocks)
    ? (obj(rawArticle.content).blocks as unknown[])
    : [];
  const articleText = blocks
    .map((block) => str(obj(block).text) ?? "")
    .filter(Boolean)
    .join("\n\n");
  const article =
    articleId && idPattern.test(articleId) && str(rawArticle.title)
      ? {
          id: articleId,
          title: str(rawArticle.title)!.slice(0, 500),
          previewText: str(rawArticle.preview_text)?.slice(0, 5000) ?? null,
          text: articleText ? articleText.slice(0, 1_000_000) : null,
          source: str(tweet._articleSource) ?? "X syndication",
        }
      : undefined;
  if (article) {
    const cover = obj(obj(rawArticle.cover_media).media_info);
    const coverUrl = str(cover.original_img_url);
    if (coverUrl) {
      try {
        validateMedia(coverUrl);
        const sourceId = `article:${article.id}:cover`;
        rootAssets.push({
          id: sourceId,
          kind: "image",
          source: { id: sourceId, owner: "root" },
          url: coverUrl,
          // Provider "original" dimensions may describe a different rendition.
          width: null,
          height: null,
          alt: null,
          mime: null,
          actions: ["preview", "download"],
        });
      } catch {
        /* Unsupported provider cover location. */
      }
    }
  }
  const warnings =
    tweet._source === "FxTwitter fallback"
      ? [
          "X syndication was unavailable or incomplete; FxTwitter is a third-party fallback.",
        ]
      : [];
  const parentId = str(tweet.parentId) ?? str(obj(tweet.replying_to_status).id);
  const postContext = [
    {
      role: "root",
      id: identity.objectId,
      url: identity.canonicalUrl,
      text,
      author: str(author.name),
      assetSourceIds: rootAssets.map((a) => a.source!.id),
    },
    ...(idPattern.test(str(quote.id) ?? "")
      ? [
          {
            role: "quote",
            id: str(quote.id),
            url: `https://x.com/i/status/${quote.id}`,
            text: str(quote.text),
            author: str(obj(quote.author).name),
            assetSourceIds: quotedAssets.map((a) => a.source!.id),
          },
        ]
      : []),
    ...(parentId && idPattern.test(parentId)
      ? [
          {
            role: "parent",
            id: parentId,
            url: `https://x.com/i/status/${parentId}`,
            text: str(parent.text),
            author: str(obj(parent.author).name),
            assetSourceIds: parentAssets.map((a) => a.source!.id),
          },
        ]
      : []),
  ];
  if (quote.id) warnings.push("Quoted media belongs to the related post.");
  if (parentId && !parentAssets.length)
    warnings.push(
      "The provider supplied a parent post ID without parent media; parent assets were not fetched.",
    );
  if (tweet._articleIncomplete)
    warnings.push(
      "Article body unavailable from FxTwitter; metadata remains available.",
    );
  if (articleText.length > 1_000_000)
    warnings.push("Article body exceeded the text limit and was truncated.");
  if (
    mediaList(tweet).length > rootAssets.length ||
    mediaList(quote).length > quotedAssets.length ||
    mediaList(parent).length > parentAssets.length
  )
    warnings.push("Some provider media was unsupported or had an unsafe URL.");
  return extractionSchema.parse({
    schemaVersion: "1",
    id: randomUUID(),
    extractedAt: new Date().toISOString(),
    submittedUrl: input.url,
    canonicalUrl: identity.canonicalUrl,
    platform: "x",
    objectId: identity.objectId,
    kind: "post",
    title:
      article?.title ??
      (text
        ?.split("\n")[0]
        ?.replace(/https?:\/\/\S+/g, "")
        .trim()
        .slice(0, 120) ||
        null),
    titleOrigin: article ? "provider" : text ? "derived" : "unavailable",
    description: text,
    author: {
      name: str(author.name),
      channelId: null,
      url: handlePattern.test(str(author.screen_name) ?? "")
        ? `https://x.com/${author.screen_name}`
        : null,
    },
    publishedAt:
      created && !Number.isNaN(Date.parse(created))
        ? new Date(created).toISOString()
        : null,
    publishedText: null,
    duration: null,
    counts: {
      views: num(tweet.views),
      likes: num(tweet.likes),
      comments: num(tweet.replies),
      approximate: false,
    },
    assets: [...rootAssets, ...quotedAssets, ...parentAssets],
    ...(article ? { article } : {}),
    postContext,
    transcript: {
      state: rootAssets.some((asset) => asset.kind === "video")
        ? "unavailable"
        : "not_applicable",
      reason: rootAssets.some((asset) => asset.kind === "video")
        ? "X does not expose a regular public caption source through this provider."
        : "No root video to transcribe.",
      language: null,
      label: null,
      autogenerated: null,
      text: null,
      segments: [],
    },
    chapters: [],
    relations: [],
    diagnostics: {
      extractorVersion: "x-fxtwitter-1",
      sources: [
        ...new Set([
          str(tweet._source) ?? "unknown",
          ...(tweet._articleSource && tweet._articleSource !== tweet._source
            ? [str(tweet._articleSource)!]
            : []),
        ]),
      ],
      warnings,
      partialFailures: [],
      fieldAvailability: {},
    },
    providerData: {
      source: str(tweet._source),
      quote: quote.id
        ? { id: str(quote.id), url: str(quote.url), text: str(quote.text) }
        : null,
      reposts: num(tweet.retweets),
      quotes: num(tweet.quotes),
      bookmarks: num(tweet.bookmarks),
      animatedAssetIds: [...rootAssets, ...quotedAssets, ...parentAssets]
        .filter((a) => {
          const [owner, tweetId, , index] = a.id.split(":");
          const item = obj(
            mediaList(
              owner === "root" ? tweet : tweetId === quote.id ? quote : parent,
            )[Number(index)],
          );
          return item.type === "gif";
        })
        .map((a) => a.id),
    },
  });
}

export async function imageX(
  url: string,
  options: { signal?: AbortSignal; maxBytes?: number } = {},
) {
  const response = await fetchBounded(url, {
    validateUrl: validateMedia,
    signal: options.signal,
    maxBytes: Math.min(options.maxBytes ?? 20_000_000, 20_000_000),
  });
  const meta = await sharp(response.bytes, {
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
  )[meta.format ?? ""];
  if (!mime || response.mime !== mime)
    throw new Error("Invalid X image content.");
  return {
    bytes: response.bytes,
    mime,
    width: meta.width ?? null,
    height: meta.height ?? null,
  };
}

async function selectedMedia(
  url: string,
  asset: Asset,
  quality = "best",
  signal?: AbortSignal,
) {
  const identity = identifyXUrl(url);
  const source = asset.source;
  if (!source || asset.kind !== "video")
    throw new Error("Invalid selected X asset.");
  const match =
    /^(root|related):([0-9]{5,22}):([A-Za-z0-9_-]{1,100}):([0-9]{1,3})$/.exec(
      source.id,
    );
  if (!match || source.owner !== match[1])
    throw new Error("Invalid selected X identity.");
  if (!["best", "480p", "720p", "1080p"].includes(quality))
    throw new Error("Invalid X video quality.");
  if (asset.videoVariants?.length) {
    if (
      match[1] === "root"
        ? match[2] !== identity.objectId
        : match[2] === identity.objectId
    )
      throw new Error("Invalid selected X post ownership.");
    const candidates = asset.videoVariants.map((variant) => ({
      ...variant,
      url: validateMedia(variant.url).href,
    }));
    const limit = quality === "best" ? Infinity : Number.parseInt(quality, 10);
    const eligible = candidates.filter(
      (variant) =>
        limit === Infinity ||
        (variant.height !== null && variant.height <= limit),
    );
    if (!eligible.length)
      throw new Error("No X MP4 variant meets the requested resolution.");
    eligible.sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0));
    return eligible[0].url;
  }
  const root = await getTweet(identity.objectId, signal);
  const tweet = match[1] === "root" ? root : obj(root.quote);
  if (tweet.id !== match[2])
    throw new Error("Selected X post no longer matches.");
  const media = obj(mediaList(tweet)[Number(match[4])]);
  if (
    assetId(
      match[1] as "root" | "related",
      match[2],
      media,
      Number(match[4]),
    ) !== source.id ||
    !["video", "gif"].includes(str(media.type) ?? "")
  )
    throw new Error("Selected X media no longer matches.");
  const formats = Array.isArray(media.formats) ? media.formats.map(obj) : [];
  const candidates = formats
    .filter((f) => f.container === "mp4" && typeof f.url === "string")
    .sort((a, b) => (num(b.bitrate) ?? 0) - (num(a.bitrate) ?? 0));
  const limit = quality === "best" ? Infinity : Number.parseInt(quality, 10);
  const eligible = candidates.filter((f) => {
    const height =
      num(f.height) ??
      Number(/\/[0-9]{2,5}x([0-9]{2,5})\//.exec(str(f.url) ?? "")?.[1]);
    return Number.isFinite(height) && height <= limit;
  });
  const chosen = str((quality === "best" ? candidates[0] : eligible[0])?.url);
  if (!chosen) throw new Error("Selected X media has no MP4 variant.");
  validateMedia(chosen);
  return chosen;
}
function probe(
  bytes: Buffer,
  signal?: AbortSignal,
): Promise<{
  duration: number;
  hasAudio: boolean;
  width: number | null;
  height: number | null;
  codecs: string | null;
}> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("X media probe cancelled."));
      return;
    }
    const child = spawn(
      "ffprobe",
      [
        "-v",
        "error",
        "-protocol_whitelist",
        "pipe",
        "-f",
        "mov",
        "-i",
        "pipe:0",
        "-show_streams",
        "-show_format",
        "-of",
        "json",
      ],
      { stdio: ["pipe", "pipe", "pipe"] },
    );
    child.stdin.on("error", () => {
      /* Probe closes stdin on rejected media. */
    });
    child.stdin.end(bytes);
    let output = "";
    const timeout = setTimeout(() => child.kill(), 15_000);
    child.stdout.on("data", (b) => {
      output += b;
      if (output.length > 100_000) child.kill();
    });
    let errorLength = 0;
    child.stderr.on("data", (b) => {
      errorLength += b.length;
      if (errorLength > 100_000) child.kill();
    });
    const abort = () => child.kill();
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) child.kill();
    child.on("error", () => {
      clearTimeout(timeout);
      reject(new Error("X media probe unavailable."));
    });
    child.on("close", (code) => {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", abort);
      if (code !== 0) {
        reject(
          new Error(
            signal?.aborted
              ? "X media probe cancelled."
              : "Invalid or timed-out X media.",
          ),
        );
        return;
      }
      try {
        const data = JSON.parse(output);
        if (data.format?.format_name !== "mov,mp4,m4a,3gp,3g2,mj2")
          throw new Error("X media is not an MP4 container.");
        const streams = Array.isArray(data.streams) ? data.streams : [];
        const video = streams.find((s: Obj) => s.codec_type === "video");
        if (
          !video ||
          !num(video.width) ||
          !num(video.height) ||
          !str(video.codec_name)
        )
          throw new Error("X media has no valid video stream.");
        const duration = Number(data.format?.duration);
        if (!Number.isFinite(duration) || duration <= 0)
          throw new Error("X media duration unavailable.");
        resolve({
          duration,
          hasAudio: streams.some((s: Obj) => s.codec_type === "audio"),
          width: num(video.width),
          height: num(video.height),
          codecs: str(video.codec_name),
        });
      } catch (e) {
        reject(e);
      }
    });
  });
}
export async function videoX(options: {
  url: string;
  asset: Asset;
  outputDir: string;
  signal?: AbortSignal;
  maxBytes?: number;
  quality?: string;
  onProgress?: (value: number | null) => void;
}): Promise<FileInfo> {
  const mediaUrl = await selectedMedia(
    options.url,
    options.asset,
    options.quality,
    options.signal,
  );
  const maxBytes = Math.min(options.maxBytes ?? 128_000_000, 128_000_000);
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1)
    throw new Error("Invalid X media limit.");
  const response = await fetchBounded(mediaUrl, {
    validateUrl: validateMedia,
    signal: options.signal,
    maxBytes,
  });
  if (
    response.mime !== "video/mp4" ||
    response.bytes.length < 12 ||
    response.bytes.toString("ascii", 4, 8) !== "ftyp"
  )
    throw new Error("Invalid X MP4 content.");
  const root = await realpath(options.outputDir);
  const path = join(root, `${randomUUID()}.mp4`);
  try {
    await writeFile(path, response.bytes, { flag: "wx", mode: 0o600 });
    const info = await probe(response.bytes, options.signal);
    const advertisedHeight = options.asset.videoVariants?.find(
      (variant) => validateMedia(variant.url).href === mediaUrl,
    )?.height;
    if (advertisedHeight != null && info.height !== advertisedHeight)
      throw new Error("X MP4 resolution does not match the selected variant.");
    if (
      options.quality &&
      options.quality !== "best" &&
      info.height! > Number.parseInt(options.quality, 10)
    )
      throw new Error("X MP4 exceeds the requested resolution.");
    options.onProgress?.(100);
    return {
      path,
      mime: "video/mp4",
      size: response.bytes.length,
      width: info.width,
      height: info.height,
      codecs: info.codecs,
    };
  } catch (e) {
    await rm(path, { force: true });
    throw e;
  }
}
export async function audioX(options: {
  url: string;
  asset: Asset;
  assetId: string;
  outputDir: string;
  signal: AbortSignal;
  maxBytes: number;
  maxDuration: number;
}) {
  const file = await videoX({ ...options, maxBytes: options.maxBytes });
  let keep = false;
  try {
    const info = await probe(await readFile(file.path), options.signal);
    if (info.duration > options.maxDuration)
      throw Object.assign(new Error("Audio exceeds duration limit."), {
        code: "duration_limit",
      });
    keep = info.hasAudio;
    return {
      path: keep ? file.path : null,
      duration: info.duration,
      hasAudio: info.hasAudio,
    };
  } finally {
    if (!keep || options.signal.aborted) await rm(file.path, { force: true });
  }
}
export async function checkX() {
  return {
    ffprobe: {
      available: await new Promise<boolean>((resolve) => {
        const p = spawn("ffprobe", ["-version"], { stdio: "ignore" });
        p.on("error", () => resolve(false));
        p.on("close", (code) => resolve(code === 0));
      }),
      version: null,
    },
  };
}
