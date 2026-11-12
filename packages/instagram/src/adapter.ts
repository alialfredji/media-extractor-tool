import { randomUUID } from "node:crypto";
import { mkdir, realpath, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { spawn } from "node:child_process";
import sharp from "sharp";
import {
  extractionSchema,
  type Asset,
  type Extraction,
} from "@extractor/contracts";
import { fetchBounded } from "@extractor/transport";
import { identifyInstagramUrl } from "./index";

type Node = Record<string, any>;
const CDN = /^scontent(?:-[a-z0-9]+(?:-[a-z0-9]+)*)?\.cdninstagram\.com$/;
export function validateInstagramDestination(
  value: string,
  kind: "page" | "media",
): URL {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    url.hash
  )
    throw new Error("Unsafe Instagram destination.");
  if (kind === "page") {
    if (
      url.hostname !== "www.instagram.com" ||
      !/^\/(?:p|reel)\/[A-Za-z0-9_-]{2,64}\/embed\/$/.test(url.pathname) ||
      url.search
    )
      throw new Error("Unsupported Instagram page destination.");
  } else if (
    !CDN.test(url.hostname) ||
    !/^\/(?:v|o1\/v)\//.test(url.pathname)
  ) {
    throw new Error("Unsupported Instagram media destination.");
  }
  return url;
}

function mediaNode(html: string, shortcode: string): Node {
  const match = /"contextJSON":"((?:\\.|[^"\\])*)"/.exec(html);
  if (!match) throw new Error("Public Instagram media data is unavailable.");
  let node: Node | undefined;
  try {
    node = JSON.parse(JSON.parse(`"${match[1]}"`)).gql_data.shortcode_media;
  } catch {
    throw new Error("Invalid public Instagram media data.");
  }
  if (!node || node.shortcode !== shortcode || typeof node.id !== "string")
    throw new Error("Instagram post identity mismatch.");
  return node;
}

function mediaUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    return validateInstagramDestination(value, "media").href;
  } catch {
    return null;
  }
}

function assets(node: Node): Asset[] {
  const children: Node[] = node.edge_sidecar_to_children?.edges?.map(
    (e: Node) => e.node,
  ) ?? [node];
  if (!children.length || children.length > 20)
    throw new Error("Instagram media is missing or too large.");
  return children.flatMap((child) => {
    if (typeof child?.id !== "string" || !/^\d{1,30}$/.test(child.id))
      throw new Error("Invalid Instagram media identity.");
    const isVideo = child.is_video === true;
    const image = mediaUrl(child.display_url);
    const video = mediaUrl(child.video_url);
    if (!image && !video)
      throw new Error("No safe public Instagram media source.");
    const primary: Asset = {
      id: child.id,
      kind: isVideo ? "video" : "image",
      source: { id: child.id, owner: "root" as const },
      url: isVideo ? null : image,
      width: Number.isSafeInteger(child.dimensions?.width)
        ? child.dimensions.width
        : null,
      height: Number.isSafeInteger(child.dimensions?.height)
        ? child.dimensions.height
        : null,
      alt:
        typeof child.accessibility_caption === "string"
          ? child.accessibility_caption.slice(0, 4000)
          : null,
      mime: null,
      actions: isVideo
        ? video
          ? ["download" as const]
          : []
        : image
          ? ["preview" as const, "download" as const]
          : [],
    };
    if (!isVideo || !image) return [primary];
    return [
      primary,
      {
        ...primary,
        id: `${child.id}-cover`,
        kind: "thumbnail" as const,
        url: image,
        actions: ["preview" as const],
      },
    ];
  });
}

export function parseEmbed(html: string, canonicalUrl: string): Extraction {
  const identity = identifyInstagramUrl(canonicalUrl);
  const node = mediaNode(html, identity.objectId);
  const media = assets(node);
  const caption = node.edge_media_to_caption?.edges?.[0]?.node?.text;
  const description =
    typeof caption === "string" ? caption.slice(0, 1_000_000) : null;
  const count = (n: unknown) =>
    Number.isSafeInteger(n) && Number(n) >= 0 ? Number(n) : null;
  const author =
    typeof node.owner?.username === "string" &&
    /^[A-Za-z0-9._]{1,30}$/.test(node.owner.username)
      ? node.owner.username
      : null;
  return extractionSchema.parse({
    schemaVersion: "1",
    id: randomUUID(),
    extractedAt: new Date().toISOString(),
    submittedUrl: canonicalUrl,
    canonicalUrl,
    platform: "instagram",
    objectId: identity.objectId,
    kind: identity.kind === "reel" ? "short" : "post",
    title: description ? description.replace(/\s+/g, " ").slice(0, 120) : null,
    titleOrigin: description ? "derived" : "unavailable",
    description,
    author: {
      name: author,
      channelId: null,
      url: author ? `https://www.instagram.com/${author}/` : null,
    },
    publishedAt: null,
    publishedText: null,
    duration:
      media.filter((a) => a.kind === "video").length === 1 &&
      Number.isFinite(node.video_duration) &&
      node.video_duration > 0 &&
      node.video_duration <= 86400
        ? node.video_duration
        : null,
    counts: {
      views: count(node.video_view_count),
      likes: count(node.edge_liked_by?.count),
      comments: count(node.edge_media_to_comment?.count),
      approximate: false,
    },
    assets: media,
    transcript: {
      state: "unavailable",
      reason: "No public timed captions were provided.",
      language: null,
      label: null,
      autogenerated: null,
      text: null,
      segments: [],
    },
    chapters: [],
    relations: [],
    diagnostics: {
      extractorVersion: "instagram-embed-1",
      sources: ["public-embed"],
      warnings: ["Public Instagram embed data may be incomplete or expire."],
      partialFailures: media.some(
        (a) => a.kind === "video" && !a.actions.includes("download"),
      )
        ? ["A video source was not exposed."]
        : [],
      fieldAvailability: {},
    },
  });
}

async function fetchEmbed(url: string, signal?: AbortSignal) {
  const { canonicalUrl } = identifyInstagramUrl(url);
  const embedUrl = `${canonicalUrl}embed/`;
  const response = await fetchBounded(embedUrl, {
    validateUrl: (v) => validateInstagramDestination(v, "page"),
    maxBytes: 2 * 1024 * 1024,
    signal,
    userAgent: "Mozilla/5.0",
  });
  if (response.mime !== "text/html")
    throw new Error("Instagram embed response is not HTML.");
  return { html: response.bytes.toString("utf8"), canonicalUrl };
}

export async function extractInstagram(
  input: { url: string },
  options: { signal?: AbortSignal } = {},
) {
  const { html, canonicalUrl } = await fetchEmbed(input.url, options.signal);
  return parseEmbed(html, canonicalUrl);
}

export async function fetchInstagramImage(
  url: string,
  options: { signal?: AbortSignal; maxBytes?: number } = {},
) {
  const response = await fetchBounded(url, {
    validateUrl: (v) => validateInstagramDestination(v, "media"),
    signal: options.signal,
    maxBytes: Math.min(options.maxBytes ?? 20 * 1024 * 1024, 20 * 1024 * 1024),
  });
  if (!["image/jpeg", "image/png", "image/webp"].includes(response.mime))
    throw new Error("Unsupported Instagram image type.");
  const info = await sharp(response.bytes, {
    limitInputPixels: 40_000_000,
  }).metadata();
  if (
    { jpeg: "image/jpeg", png: "image/png", webp: "image/webp" }[
      info.format as "jpeg" | "png" | "webp"
    ] !== response.mime
  )
    throw new Error("Instagram image signature mismatch.");
  return {
    bytes: response.bytes,
    mime: response.mime,
    width: info.width ?? null,
    height: info.height ?? null,
  };
}

export function probeInstagramVideo(
  path: string,
  signal?: AbortSignal,
): Promise<{
  duration: number;
  hasAudio: boolean;
  width: number | null;
  height: number | null;
}> {
  return new Promise((resolve, reject) => {
    const child = spawn(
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
        "-use_absolute_path",
        "0",
        "-show_entries",
        "format=format_name,duration:stream=codec_type,width,height",
        "-of",
        "json",
        path,
      ],
      {
        stdio: ["ignore", "pipe", "pipe"],
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(15_000)])
          : AbortSignal.timeout(15_000),
      },
    );
    let data = "";
    child.stdout.on("data", (chunk) => {
      data += chunk;
      if (data.length > 100_000) child.kill();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0)
        return reject(new Error("Invalid Instagram video bytes."));
      try {
        const value = JSON.parse(data);
        const video = value.streams?.find(
          (x: Node) => x.codec_type === "video",
        );
        const duration = Number(value.format?.duration);
        if (
          value.format?.format_name !== "mov,mp4,m4a,3gp,3g2,mj2" ||
          !Array.isArray(value.streams) ||
          value.streams.some(
            (x: Node) => !["video", "audio"].includes(x.codec_type),
          ) ||
          !video ||
          !Number.isFinite(duration) ||
          duration <= 0
        )
          throw new Error();
        resolve({
          duration,
          hasAudio: value.streams.some((x: Node) => x.codec_type === "audio"),
          width: video.width ?? null,
          height: video.height ?? null,
        });
      } catch {
        reject(new Error("Invalid Instagram video probe."));
      }
    });
  });
}

async function acquireSelected(input: {
  url: string;
  asset: Asset;
  outputDir: string;
  signal?: AbortSignal;
  maxBytes?: number;
}) {
  const { html, canonicalUrl } = await fetchEmbed(input.url, input.signal);
  const url = resolveSelectedVideo(html, canonicalUrl, input.asset.source);
  const response = await fetchBounded(url, {
    validateUrl: (v) => validateInstagramDestination(v, "media"),
    signal: input.signal,
    maxBytes: Math.min(input.maxBytes ?? 128 * 1024 * 1024, 128 * 1024 * 1024),
  });
  if (
    response.mime !== "video/mp4" ||
    response.bytes.length < 12 ||
    response.bytes.toString("ascii", 4, 8) !== "ftyp"
  )
    throw new Error("Instagram video signature mismatch.");
  await mkdir(input.outputDir, { recursive: true, mode: 0o700 });
  const rootDir = await realpath(input.outputDir);
  const path = join(rootDir, `instagram-${randomUUID()}.mp4`);
  try {
    await writeFile(path, response.bytes, { flag: "wx", mode: 0o600 });
    const metadata = await probeInstagramVideo(path, input.signal);
    return {
      path,
      mime: "video/mp4",
      size: response.bytes.length,
      codecs: null,
      ...metadata,
    };
  } catch (error) {
    await rm(path, { force: true });
    throw error;
  }
}

export function resolveSelectedVideo(
  html: string,
  canonicalUrl: string,
  source: Asset["source"],
): string {
  const root = mediaNode(html, identifyInstagramUrl(canonicalUrl).objectId);
  const children: Node[] = root.edge_sidecar_to_children?.edges?.map(
    (e: Node) => e.node,
  ) ?? [root];
  if (!source || source.owner !== "root")
    throw new Error("Invalid selected Instagram source.");
  const selected = children.find((x) => x.id === source.id);
  if (
    !selected ||
    selected.is_video !== true ||
    children.filter((x) => x.id === source.id).length !== 1
  )
    throw new Error("Selected Instagram video is unavailable.");
  const url = mediaUrl(selected.video_url);
  if (!url)
    throw new Error(
      "Selected Instagram video source expired or is unavailable.",
    );
  return url;
}

export function resolveSelectedImage(
  html: string,
  canonicalUrl: string,
  source: Asset["source"],
): string {
  const root = mediaNode(html, identifyInstagramUrl(canonicalUrl).objectId);
  const children: Node[] = root.edge_sidecar_to_children?.edges?.map(
    (e: Node) => e.node,
  ) ?? [root];
  if (!source || source.owner !== "root")
    throw new Error("Invalid selected Instagram image source.");
  const matches = children.filter((child) => child.id === source.id);
  if (matches.length !== 1)
    throw new Error("Selected Instagram image is unavailable.");
  const url = mediaUrl(matches[0].display_url);
  if (!url)
    throw new Error(
      "Selected Instagram image source expired or is unavailable.",
    );
  return url;
}

export async function refreshInstagramImage(input: {
  url: string;
  asset: Asset;
  signal?: AbortSignal;
}): Promise<string> {
  const { html, canonicalUrl } = await fetchEmbed(input.url, input.signal);
  return resolveSelectedImage(html, canonicalUrl, input.asset.source);
}

export async function downloadInstagramVideo(
  input: Parameters<typeof acquireSelected>[0] & {
    quality?: "best" | "480p" | "720p" | "1080p";
  },
) {
  if (input.quality && input.quality !== "best")
    throw new Error("Requested Instagram quality is unavailable. Use Best.");
  const file = await acquireSelected(input);
  return {
    path: file.path,
    mime: file.mime,
    size: file.size,
    width: file.width,
    height: file.height,
    codecs: file.codecs,
  };
}

export async function acquireInstagramAudio(
  input: Parameters<typeof acquireSelected>[0] & { maxDuration: number },
) {
  const file = await acquireSelected(input);
  if (file.duration > input.maxDuration) {
    await rm(file.path, { force: true });
    throw new Error("Instagram audio duration exceeds limit.");
  }
  if (!file.hasAudio) {
    await rm(file.path, { force: true });
    return { path: null, duration: file.duration, hasAudio: false };
  }
  return { path: file.path, duration: file.duration, hasAudio: true };
}

export async function checkInstagramDependencies() {
  return new Promise<
    Record<string, { available: boolean; version: string | null }>
  >((resolve) => {
    const child = spawn("ffprobe", ["-version"], {
      stdio: ["ignore", "pipe", "ignore"],
    });
    let text = "";
    child.stdout.on("data", (chunk) => {
      text += chunk;
      if (text.length > 200) child.kill();
    });
    child.on("error", () =>
      resolve({ ffprobe: { available: false, version: null } }),
    );
    child.on("close", (code) =>
      resolve({
        ffprobe: {
          available: code === 0,
          version: code === 0 ? text.split("\n")[0].slice(0, 200) : null,
        },
      }),
    );
  });
}
