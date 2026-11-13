import { randomUUID, createHash } from "node:crypto";
import sharp from "sharp";
import {
  extractionSchema,
  type Extraction,
  type Asset,
} from "@extractor/contracts";
import { safeFetch, validateHost, TikTokSession } from "./network";
import {
  findItem,
  mediaUrl,
  number,
  providerExport,
  text,
  parseVtt,
  type Json,
} from "./parsers";
export { downloadVideo, acquireAudio, checkDependencies } from "./media";

export function identifyTikTokUrl(value: string) {
  if (typeof value !== "string" || value.length > 2048)
    throw new Error("Invalid TikTok URL.");
  const url = validateHost(value.trim());
  const path = url.pathname;
  const post = path.match(/^\/@([\w.-]+)\/(video|photo)\/(\d{10,25})\/?$/);
  const embed = path.match(
    /^\/(?:embed\/(?:v2\/)?|player\/v1\/)(\d{10,25})\/?$/,
  );
  const share = path.match(/^\/share\/(video|photo)\/(\d{10,25})\/?$/);
  const short =
    (["vm.tiktok.com", "vt.tiktok.com"].includes(url.hostname) &&
      /^\/[A-Za-z0-9]+\/?$/.test(path)) ||
    /^\/t\/[A-Za-z0-9]+\/?$/.test(path);
  if (
    !post &&
    !embed &&
    !share &&
    !short &&
    !/^\/@[\w.-]+(?:\/live)?\/?$/.test(path) &&
    !/^\/(?:music|tag|discover|search)(?:\/[^/]*)?\/?$/.test(path)
  )
    throw new Error("Unsupported TikTok route.");
  url.search = "";
  url.hash = "";
  if (!short) url.hostname = "www.tiktok.com";
  return {
    canonicalUrl: url.href,
    objectId: post?.[3] ?? embed?.[1] ?? share?.[2] ?? null,
    photo: post?.[2] === "photo" || share?.[1] === "photo",
    short: !!short,
  };
}

export async function loadItem(
  value: string,
  signal?: AbortSignal,
  session = new TikTokSession(),
) {
  let identity = identifyTikTokUrl(value);
  if (!identity.objectId && !identity.short)
    throw new Error(
      "TikTok profile/page or live capture is unsupported; submit a video or photo post.",
    );
  const failures: string[] = [];
  let item: Json | null = null;
  try {
    // TikTok exposes photo hydration on this video-detail route as well.
    const page = identity.objectId
      ? `https://www.tiktok.com/@i/video/${identity.objectId}`
      : identity.canonicalUrl;
    const response = await safeFetch(page, { signal, session });
    if (identity.short) identity = identifyTikTokUrl(response.url);
    if (!identity.objectId)
      throw new Error("Shortlink did not resolve to a post.");
    item = findItem(response.bytes.toString("utf8"), identity.objectId);
  } catch {
    signal?.throwIfAborted();
    failures.push("Public page unavailable.");
  }
  if (!identity.objectId)
    throw new Error("TikTok shortlink could not be resolved to a public post.");
  if (!item) {
    try {
      const r = await safeFetch(
        `https://www.tiktok.com/embed/v2/${identity.objectId}`,
        { signal, session },
      );
      item = findItem(r.bytes.toString("utf8"), identity.objectId);
    } catch {
      signal?.throwIfAborted();
      failures.push("Embed unavailable.");
    }
  }
  if (!item) {
    try {
      const response = await safeFetch(
        `https://www.tiktok.com/oembed?url=${encodeURIComponent(identity.canonicalUrl)}`,
        { signal, session },
      );
      const metadata = JSON.parse(response.bytes.toString("utf8"));
      const links =
        String(metadata.html ?? "").match(
          /https:\/\/www\.tiktok\.com\/@[\w.-]+\/(?:video|photo)\/\d+/g,
        ) ?? [];
      const canonical = links.find(
        (value: string) =>
          identifyTikTokUrl(value).objectId === identity.objectId,
      );
      if (canonical && canonical !== identity.canonicalUrl) {
        const r = await safeFetch(canonical, { signal, session });
        item = findItem(r.bytes.toString("utf8"), identity.objectId);
        if (item) identity = identifyTikTokUrl(canonical);
      }
    } catch {
      signal?.throwIfAborted();
      failures.push("oEmbed canonical fallback unavailable.");
    }
  }
  if (!item)
    throw new Error(
      "TikTok public post unavailable: restriction, removal or missing public data (cause not distinguished).",
    );
  return { identity, item, failures, session };
}

export function itemAssets(item: Json, objectId: string): Asset[] {
  const assets: Asset[] = [];
  const add = (
    url: string | null,
    kind: Asset["kind"],
    id: string,
    w: unknown,
    h: unknown,
  ) => {
    if (!url) return;
    try {
      validateHost(url, "media");
    } catch {
      return;
    }
    assets.push({
      id,
      kind,
      source: { id, owner: "root" },
      url,
      width: number(w),
      height: number(h),
      alt: null,
      mime: null,
      actions: kind === "video" ? ["download"] : ["preview", "download"],
    });
  };
  for (const image of (item.imagePost?.images ?? []).slice(0, 100)) {
    const url = mediaUrl(image.imageURL ?? image.displayImage ?? image);
    // Hash the unsigned source path, never position: refresh must not substitute slides.
    let key = text(image.id);
    if (!key && url) {
      try {
        const u = validateHost(url, "media");
        key = createHash("sha256").update(u.pathname).digest("hex");
      } catch {
        /* Omit unsafe source. */
      }
    }
    if (key)
      add(
        url,
        "image",
        `${objectId}:image:${key}`,
        image.imageWidth ?? image.width,
        image.imageHeight ?? image.height,
      );
  }
  if (!item.imagePost)
    add(
      mediaUrl(item.video?.playAddr ?? item.video?.downloadAddr),
      "video",
      `${objectId}:video:${item.video?.id ?? objectId}`,
      item.video?.width,
      item.video?.height,
    );
  add(
    mediaUrl(item.video?.cover ?? item.video?.originCover),
    "thumbnail",
    `${objectId}:cover`,
    item.video?.width,
    item.video?.height,
  );
  return assets;
}

export async function extractTikTok(
  input: { url: string; debug?: boolean },
  options: { signal?: AbortSignal } = {},
): Promise<Extraction> {
  const { identity, item, failures } = await loadItem(
    input.url,
    options.signal,
  );
  const objectId = identity.objectId!;
  const photo = !!item.imagePost;
  const handle = text(item.author?.uniqueId);
  const stats = item.stats ?? {};
  const assets = itemAssets(item, objectId);
  const caption: Extraction["transcript"] = {
    state: photo ? "not_applicable" : "unavailable",
    reason: photo
      ? "Photo posts have no spoken transcript."
      : "Source captions not acquired; backend speech may be available.",
    language: null,
    label: null,
    autogenerated: null,
    text: null,
    segments: [],
  };
  const tracks =
    item.video?.subtitleInfos ?? item.video?.claInfo?.captionInfos ?? [];
  const track =
    tracks.find((t: Json) =>
      /^en(?:-|$)/i.test(t.LanguageCodeName ?? t.language ?? ""),
    ) ?? tracks[0];
  if (!photo && track) {
    try {
      const url = mediaUrl(track.Url ?? track.url ?? track.urlList);
      if (!url) throw new Error("Missing caption URL");
      const r = await safeFetch(url, {
        signal: options.signal,
        kind: "media",
        maxBytes: 1_000_000,
      });
      const segments = parseVtt(r.bytes.toString("utf8"));
      Object.assign(caption, {
        state: "available",
        reason: null,
        language: text(track.LanguageCodeName ?? track.language),
        label: "TikTok source captions",
        text: segments.map((s) => s.text).join(" "),
        segments,
      });
    } catch {
      options.signal?.throwIfAborted();
      caption.state = "failed";
      caption.reason = "Source caption request or timed parsing failed.";
    }
  }
  const result: Extraction = {
    schemaVersion: "1",
    id: randomUUID(),
    extractedAt: new Date().toISOString(),
    submittedUrl: input.url,
    canonicalUrl: handle
      ? `https://www.tiktok.com/@${encodeURIComponent(handle)}/${photo ? "photo" : "video"}/${objectId}`
      : identity.canonicalUrl,
    platform: "tiktok",
    objectId,
    kind: photo ? "post" : "video",
    title: text(item.desc)?.slice(0, 120) ?? null,
    titleOrigin: text(item.desc) ? "derived" : "unavailable",
    description: text(item.desc),
    author: {
      name: text(item.author?.nickname) ?? handle,
      channelId: null,
      id: text(item.author?.id),
      handle,
      verified:
        typeof item.author?.verified === "boolean"
          ? item.author.verified
          : null,
      url: handle
        ? `https://www.tiktok.com/@${encodeURIComponent(handle)}`
        : null,
    },
    language: text(item.textLanguage),
    publishedAt:
      number(item.createTime) !== null && number(item.createTime)! < 8.64e12
        ? new Date(number(item.createTime)! * 1000).toISOString()
        : null,
    publishedText: null,
    duration: photo ? null : number(item.video?.duration),
    counts: {
      views: number(stats.playCount ?? stats.views),
      likes: number(stats.diggCount ?? stats.likes),
      comments: number(stats.commentCount ?? stats.comments),
      shares: number(stats.shareCount ?? stats.shares),
      saves: number(stats.collectCount ?? stats.saves),
      approximate: false,
    },
    assets,
    transcript: caption,
    chapters: [],
    relations: [],
    comments: {
      state: "unavailable",
      reason:
        "Comments, replies and pagination are excluded by maintainer decision on 13 November 2026. Comment counts remain provider-reported totals.",
      fetched: 0,
      coverage: "sample",
      reportedCount: number(stats.commentCount ?? stats.comments),
      capturedCount: 0,
      limit: 50,
      truncated: false,
      items: [],
    },
    diagnostics: {
      extractorVersion: "tiktok-0.1",
      sources: ["public_hydration"],
      warnings: [
        "TikTok integration is incomplete. Comments/replies are excluded by maintainer decision; full media and provider parity remain open.",
      ],
      partialFailures: failures,
      fieldAvailability: {
        comments:
          "Public endpoint restricted (status 5 observed); comment count is not fetched coverage.",
        captions: "Not acquired",
      },
    },
    providerData: providerExport({ item }),
  };
  return extractionSchema.parse(result);
}

export async function safeImageFetch(
  url: string,
  options: { signal?: AbortSignal; maxBytes?: number } = {},
) {
  const r = await safeFetch(url, {
    ...options,
    kind: "media",
    maxBytes: Math.min(options.maxBytes ?? 20 * 1024 * 1024, 20 * 1024 * 1024),
  });
  const info = await sharp(r.bytes, {
    limitInputPixels: 40_000_000,
    animated: false,
  }).metadata();
  const mime = (
    {
      jpeg: "image/jpeg",
      png: "image/png",
      webp: "image/webp",
      gif: "image/gif",
      heif: "image/avif",
      avif: "image/avif",
    } as Record<string, string>
  )[info.format ?? ""];
  if (!mime || mime !== r.mime)
    throw new Error("Image MIME/signature mismatch.");
  return {
    bytes: r.bytes,
    mime,
    width: info.width ?? null,
    height: info.height ?? null,
  };
}
