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
    url.protocol === "https:" &&
    url.hostname === "lnkd.in" &&
    !url.port &&
    !url.username &&
    !url.password &&
    !url.search &&
    /^\/(?:p\/)?[A-Za-z0-9_-]+\/?$/.test(url.pathname)
  )
    return {
      canonicalUrl: `https://lnkd.in${url.pathname.replace(/\/$/, "")}`,
    };
  if (
    url.protocol !== "https:" ||
    !/^(?:(?:www|[a-z]{2})\.)?linkedin\.com$/.test(url.hostname) ||
    url.port ||
    url.username ||
    url.password ||
    [...url.searchParams.keys()].some(
      (key) =>
        !/^(?:utm_[a-z_]+|trk|trackingId|rcm|lipi|originalSubdomain)$/.test(
          key,
        ),
    ) ||
    !/^\/(?:posts\/[A-Za-z0-9_-]+|pulse\/[A-Za-z0-9_-]+|jobs\/view\/[A-Za-z0-9_-]+|(?:embed\/)?feed\/update\/urn:li:(?:activity|ugcPost|share):\d+|(?:in|company|school|showcase|events|video|videos|newsletters)\/[A-Za-z0-9_-]+)\/?$/.test(
      url.pathname,
    )
  )
    throw new Error("Unsupported LinkedIn public URL.");
  return {
    canonicalUrl: `https://www.linkedin.com${url.pathname.replace(/\/$/, "")}`,
  };
}

function postIdentity(url: string) {
  const match = url.match(
    /(?:[_-](activity|ugcPost|share)-|urn:li:(activity|ugcPost|share):)(\d{10,})/,
  );
  return match ? `${match[1] ?? match[2]}:${match[3]}` : null;
}

function sameLinkedInObject(requested: string, returned: string) {
  const original = identifyLinkedInUrl(requested).canonicalUrl;
  const final = identifyLinkedInUrl(returned).canonicalUrl;
  if (original === final) return final;
  const originalId = postIdentity(original);
  const finalId = postIdentity(final);
  // LinkedIn updates job slugs when the public title changes; the numeric job
  // ID remains the identity. Never apply this equivalence to other URL families.
  const jobId = (url: string) =>
    url.match(/\/jobs\/view\/(?:[A-Za-z0-9_-]+-)?(\d{10,})$/)?.[1];
  if (jobId(original) && jobId(original) === jobId(final)) return final;
  if (
    originalId &&
    originalId === finalId &&
    /\/(posts|(?:embed\/)?feed\/update)\//.test(original) &&
    /\/(posts|(?:embed\/)?feed\/update)\//.test(final)
  )
    return final;
  throw new Error("LinkedIn redirected to a different public object.");
}

// A public UGC/share URL can expose a different activity ID in JSON-LD. Only
// the root card's explicit attribution and the page canonical establish that alias.
function attributedPostUrl(html: string, requested: string) {
  const identity = postIdentity(requested);
  if (!identity || identity.startsWith("activity:")) return requested;
  const cards = [...html.matchAll(/<article\b[^>]*>/gi)]
    .map((match) =>
      Object.fromEntries(
        [...match[0].matchAll(/([\w:-]+)\s*=\s*(["'])([\s\S]*?)\2/g)].map(
          (attr) => [attr[1].toLowerCase(), decodeHtml(attr[3])],
        ),
      ),
    )
    .filter((attrs) => {
      const classes = attrs.class?.split(/\s+/) ?? [];
      return (
        classes.includes("main-feed-activity-card") &&
        !classes.includes("related-posts__crosslink")
      );
    });
  const card = cards.length === 1 ? cards[0] : undefined;
  if (card?.["data-attributed-urn"] !== `urn:li:${identity}`) return requested;
  const activity = card["data-activity-urn"];
  if (!/^urn:li:activity:\d{10,}$/.test(activity ?? "")) return requested;
  const canonical = html.match(
    /<link\b[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["']/i,
  )?.[1];
  if (!canonical) return requested;
  try {
    const normalized = identifyLinkedInUrl(decodeHtml(canonical)).canonicalUrl;
    return sameLinkedInObject(
      `https://www.linkedin.com/feed/update/${activity}`,
      normalized,
    );
  } catch {
    return requested;
  }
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
    if (totalPages === null || totalPages < 1 || totalPages > 1000 || !manifest)
      return null;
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
const list = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : value == null ? [] : [value];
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

function parseDuration(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = value.match(
    /^PT(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/,
  );
  if (!match || !match.slice(1).some(Boolean)) return null;
  const seconds =
    Number(match[1] || 0) * 3600 +
    Number(match[2] || 0) * 60 +
    Number(match[3] || 0);
  return Number.isFinite(seconds) ? seconds : null;
}
export function parseLinkedInPage(
  html: string,
  canonicalUrl: string,
  debug = false,
): Extraction {
  if (html.length > 3_000_000)
    throw new Error("LinkedIn page exceeds size limit.");
  canonicalUrl = attributedPostUrl(html, canonicalUrl);
  const metadata: Record<string, string> = {};
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = Object.fromEntries(
      [...match[0].matchAll(/([\w:-]+)\s*=\s*(["'])([\s\S]*?)\2/g)].map(
        (attribute) => [attribute[1].toLowerCase(), decodeHtml(attribute[3])],
      ),
    );
    const key = attrs.property ?? attrs.name;
    if (
      /^(og:(title|description|image|type|site_name)|twitter:(title|description|image)|description|author|article:(published_time|modified_time))$/.test(
        key ?? "",
      )
    )
      metadata[key] = (attrs.content ?? "").slice(0, 5000);
  }
  const scripts = [
    ...html.matchAll(
      /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
    ),
  ];
  let data: RecordValue | null = null;
  for (const script of scripts.slice(0, 20)) {
    try {
      const parsed: unknown = JSON.parse(script[1]);
      const candidates = list(parsed).flatMap((item) =>
        list(object(item)["@graph"] ?? item),
      );
      for (const entry of candidates.slice(0, 100)) {
        const candidate = object(entry);
        if (
          [
            "SocialMediaPosting",
            "Article",
            "NewsArticle",
            "BlogPosting",
            "Person",
            "Organization",
            "JobPosting",
            "Event",
            "VideoObject",
          ].some((type) => list(candidate["@type"]).includes(type)) &&
          [candidate["@id"], candidate.url].some((value) => {
            if (typeof value !== "string") return false;
            try {
              return (
                sameLinkedInObject(canonicalUrl, value) ===
                identifyLinkedInUrl(value).canonicalUrl
              );
            } catch {
              return false;
            }
          })
        ) {
          data = candidate;
          break;
        }
      }
      if (data) break;
    } catch {
      /* Ignore malformed provider data. */
    }
  }
  let partialPage = false;
  if (!data) {
    const canonical = html.match(
      /<link\b[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["']/i,
    )?.[1];
    const title = metadata["og:title"] ?? metadata["twitter:title"] ?? "";
    const description = metadata["og:description"] || metadata.description;
    const verifiedCanonical = canonical
      ? sameLinkedInObject(canonicalUrl, decodeHtml(canonical))
      : null;
    if (
      !verifiedCanonical ||
      /sign in|log ?in|security verification|authwall/i.test(title) ||
      (!title && !description)
    )
      throw new Error(
        "Public LinkedIn content is unavailable or login required.",
      );
    canonicalUrl = verifiedCanonical;
    data = {
      "@type": "SocialMediaPosting",
      headline: title || undefined,
      description: description || undefined,
    };
    partialPage = true;
  }
  const rawAuthor =
    list(data.author ?? data.creator ?? metadata.author)[0] ??
    (list(data["@type"]).some((type) =>
      ["Person", "Organization"].includes(String(type)),
    )
      ? data
      : null);
  const author =
    typeof rawAuthor === "string" ? { name: rawAuthor } : object(rawAuthor);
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
  const actionCount = (statistics: unknown, action: string) => {
    const entry = list(statistics)
      .map(object)
      .find(
        (item) =>
          String(object(item.interactionType)["@id"] ?? item.interactionType)
            .split("/")
            .at(-1) === action,
      );
    return number(entry?.userInteractionCount);
  };
  const comments =
    number(data.commentCount) ??
    actionCount(data.interactionStatistic, "CommentAction");
  const commentItems = (Array.isArray(data.comment) ? data.comment : [])
    .slice(0, 50)
    .map((entry) => ({
      id:
        string(object(entry)["@id"] ?? object(entry).identifier)?.slice(
          0,
          500,
        ) ?? null,
      text: string(object(entry).text)?.slice(0, 5_000) ?? null,
      author:
        string(
          object(object(entry).author ?? object(entry).creator).name,
        )?.slice(0, 200) ?? null,
      publishedAt: string(object(entry).datePublished),
      likes: actionCount(object(entry).interactionStatistic, "LikeAction"),
    }));
  const uniqueComments = commentItems.filter(
    (entry, index, items) =>
      items.findIndex(
        (other) => JSON.stringify(other) === JSON.stringify(entry),
      ) === index,
  );
  const warnings = [];
  if (scripts.length > 20)
    warnings.push("JSON-LD script inspection truncated at 20 scripts.");
  if (comments !== null && commentItems.length < comments)
    warnings.push(
      `Only ${commentItems.length} of ${comments} comments appears in public JSON-LD.`,
    );
  if (rawImage && !imageUrl)
    warnings.push("Provider image URL failed validation.");
  const isVideo = list(data["@type"]).includes("VideoObject");
  const captionText = string(data.transcript)?.slice(0, 1_000_000) ?? null;
  const assets: Array<Record<string, unknown>> = [];
  const seen = new Set<string>();
  for (const entry of [
    ...list(data.image),
    ...list(
      data.thumbnailUrl ?? metadata["og:image"] ?? metadata["twitter:image"],
    ),
  ].slice(0, 100)) {
    const item = object(entry);
    const raw = string(typeof entry === "string" ? entry : item.url);
    if (!raw) continue;
    try {
      const url = validateLinkedInMediaUrl(raw).href;
      if (seen.has(url)) continue;
      seen.add(url);
      assets.push({
        id: `image-${assets.length}`,
        kind:
          isVideo ||
          list(
            data.thumbnailUrl ??
              metadata["og:image"] ??
              metadata["twitter:image"],
          ).includes(entry)
            ? "thumbnail"
            : "image",
        source: { id: url, owner: "root" },
        url,
        width: number(item.width),
        height: number(item.height),
        alt: string(item.caption ?? item.description),
        mime: null,
        actions: ["preview", "download"],
      });
    } catch {
      warnings.push("Provider image URL failed validation.");
    }
  }
  if (
    list(data.image).length +
      list(
        data.thumbnailUrl ?? metadata["og:image"] ?? metadata["twitter:image"],
      ).length >
    100
  )
    warnings.push("Public image list truncated at 100 entries.");
  const videos = [...(isVideo ? [data] : []), ...list(data.video).map(object)];
  for (const [index, video] of videos.slice(0, 50).entries()) {
    const raw = string(video.contentUrl);
    if (!raw) continue;
    let videoUrl: string;
    try {
      videoUrl = validateLinkedInVideoUrl(raw).href;
    } catch {
      warnings.push("Provider video URL failed validation.");
      continue;
    }
    if (seen.has(videoUrl)) continue;
    seen.add(videoUrl);
    const text = string(video.transcript)?.slice(0, 1_000_000) ?? null;
    const duration = parseDuration(video.duration);
    assets.push({
      id: `video-${index}`,
      duration,
      kind: "video",
      source: { id: videoUrl, owner: "root" },
      url: null,
      width: number(video.width),
      height: number(video.height),
      alt: null,
      mime: "video/mp4",
      actions: ["download"],
      ...(text
        ? {
            captions: {
              state: "available",
              reason: null,
              language: string(video.inLanguage),
              label: "LinkedIn public transcript",
              autogenerated: null,
              text,
              segments: [],
            },
          }
        : {}),
    });
  }
  if (videos.length > 50)
    warnings.push("Public video list truncated at 50 entries.");
  const article = canonicalUrl.includes("/pulse/");
  const articleBody = article
    ? html.match(
        /<div\b[^>]*data-test-id=["']article-content-blocks["'][^>]*>([\s\S]*?)<\/article>/i,
      )?.[1]
    : null;
  const description =
    string(data.articleBody)?.slice(0, 1_000_000) ??
    (articleBody ? htmlText(articleBody) : null) ??
    string(
      data.description ??
        data.text ??
        metadata["og:description"] ??
        metadata.description,
    )?.slice(0, 1_000_000) ??
    null;
  if (
    String(data.articleBody ?? data.description ?? data.text ?? "").length >
    1_000_000
  )
    warnings.push("Public body text truncated at one million characters.");
  const objectType = canonicalUrl.includes("/pulse/")
    ? "article"
    : /\/(in)\//.test(canonicalUrl)
      ? "profile"
      : /\/(company|school|showcase)\//.test(canonicalUrl)
        ? "organization"
        : /\/jobs\//.test(canonicalUrl)
          ? "job"
          : /\/events\//.test(canonicalUrl)
            ? "event"
            : /\/newsletters\//.test(canonicalUrl)
              ? "newsletter"
              : /\/videos?\//.test(canonicalUrl)
                ? "video"
                : "post";
  const links = [
    ...new Set(
      (description?.match(/https?:\/\/[^\s<>]+/g) ?? [])
        .slice(0, 100)
        .filter((value) => {
          try {
            const url = new URL(value);
            return !url.username && !url.password;
          } catch {
            return false;
          }
        }),
    ),
  ];
  return extractionSchema.parse({
    schemaVersion: "1",
    id: randomUUID(),
    extractedAt: new Date().toISOString(),
    submittedUrl: canonicalUrl,
    canonicalUrl,
    platform: "linkedin",
    objectId:
      canonicalUrl.match(
        /(?:activity-|urn:li:(?:activity|ugcPost|share):)(\d+)/,
      )?.[1] ?? canonicalUrl.split("/").filter(Boolean).at(-1),
    objectType,
    urn:
      canonicalUrl.match(/urn:li:(?:activity|ugcPost|share):\d+/)?.[0] ??
      (canonicalUrl.match(/activity-(\d+)/)?.[1]
        ? `urn:li:activity:${canonicalUrl.match(/activity-(\d+)/)![1]}`
        : null),
    resolvedUrl: canonicalUrl,
    modifiedAt: string(data.dateModified ?? metadata["article:modified_time"]),
    keywords: list(data.keywords)
      .flatMap((value) =>
        typeof value === "string"
          ? value
              .split(",")
              .map((word) => word.trim().slice(0, 500))
              .filter(Boolean)
          : [],
      )
      .slice(0, 100),
    kind: "post",
    title:
      string(
        data.headline ??
          data.name ??
          metadata["og:title"] ??
          metadata["twitter:title"],
      )?.slice(0, 5000) ?? null,
    titleOrigin: string(
      data.headline ??
        data.name ??
        metadata["og:title"] ??
        metadata["twitter:title"],
    )
      ? "provider"
      : "unavailable",
    description,
    author: {
      name: string(author.name),
      channelId: null,
      url: string(author.url),
      followers: actionCount(author.interactionStatistic, "FollowAction"),
    },
    publishedAt: string(
      data.datePublished ??
        data.uploadDate ??
        metadata["article:published_time"],
    ),
    publishedText: null,
    duration: parseDuration(data.duration),
    counts: {
      views: null,
      likes: actionCount(data.interactionStatistic, "LikeAction"),
      comments,
      approximate: false,
    },
    assets: assets.map((asset, position) => ({
      ...asset,
      position,
      role: asset.kind === "thumbnail" ? "thumbnail" : "original",
    })),
    comments: {
      state: uniqueComments.length ? "partial" : "unavailable",
      reason:
        "Only the public JSON-LD comment sample is available; full discussions are not collected.",
      coverage: "sample",
      reportedCount: comments,
      capturedCount: uniqueComments.length,
      limit: 50,
      truncated:
        comments === null ||
        uniqueComments.length < comments ||
        list(data.comment).length > 50,
      items: uniqueComments.map((comment, index) => ({
        ...comment,
        id: comment.id ?? `comment-${index + 1}`,
      })),
    },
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
    relations: links.map((url) => ({ url, kind: "linked_page", title: null })),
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
        comments: uniqueComments.length ? "sampled_json_ld" : "unavailable",
      },
    },
    providerData: {
      ...(debug
        ? {
            raw: boundedDebug({
              metadata,
              structured: scripts.slice(0, 20).flatMap((script) => {
                try {
                  return [JSON.parse(script[1])];
                } catch {
                  return [];
                }
              }),
            }),
          }
        : {}),
      contentType: string(data["@type"]) ?? list(data["@type"]),
      modifiedAt: string(
        data.dateModified ?? metadata["article:modified_time"],
      ),
      keywords: list(data.keywords)
        .filter((value) => typeof value === "string")
        .slice(0, 100)
        .map((value) => String(value).slice(0, 500)),
      followers: actionCount(author.interactionStatistic, "FollowAction"),
      outboundLinks: links,
      comments: {
        reportedCount: comments,
        capturedCount: uniqueComments.length,
        items: uniqueComments,
      },
    },
  });
}

export async function extractLinkedIn(
  input: { url: string; debug?: boolean },
  options: { signal?: AbortSignal } = {},
) {
  const { canonicalUrl } = identifyLinkedInUrl(input.url);
  const response = await fetchBounded(canonicalUrl, {
    validateUrl: (value) => {
      const url = new URL(value);
      if (
        url.protocol === "https:" &&
        url.hostname === "www.linkedin.com" &&
        !url.port &&
        !url.username &&
        !url.password &&
        /^\/(?:uas\/login|login|authwall)\/?$/.test(url.pathname)
      )
        throw new Error("LinkedIn login required.");
      return new URL(identifyLinkedInUrl(value).canonicalUrl);
    },
    signal: options.signal,
    maxBytes: 3_000_000,
  });
  if (response.mime !== "text/html")
    throw new Error("LinkedIn did not return HTML.");
  const returnedUrl =
    new URL(canonicalUrl).hostname === "lnkd.in"
      ? identifyLinkedInUrl(response.url).canonicalUrl
      : sameLinkedInObject(canonicalUrl, response.url);
  if (new URL(returnedUrl).hostname === "lnkd.in")
    throw new Error("LinkedIn short link did not resolve to a public object.");
  const result = parseLinkedInPage(
    response.bytes.toString("utf8"),
    returnedUrl,
    input.debug,
  );
  await enrichDocument(result, response.bytes.toString("utf8"), options.signal);
  result.submittedUrl = input.url;
  return result;
}
function redactedDebug(value: unknown, depth = 0): unknown {
  if (depth > 5) return "[depth limit]";
  if (typeof value === "string") {
    if (/^https?:\/\//i.test(value)) {
      try {
        const url = new URL(value);
        url.search = "";
        url.hash = "";
        url.username = "";
        url.password = "";
        return url.href.slice(0, 2000);
      } catch {
        return "[invalid URL]";
      }
    }
    return value.slice(0, 2000);
  }
  if (Array.isArray(value))
    return value.slice(0, 30).map((item) => redactedDebug(item, depth + 1));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .filter(
          ([key]) =>
            !/token|cookie|authorization|password|secret|session|csrf/i.test(
              key,
            ),
        )
        .slice(0, 50)
        .map(([key, item]) => [key, redactedDebug(item, depth + 1)]),
    );
  return value;
}
function boundedDebug(value: unknown) {
  const redacted = redactedDebug(value);
  const serialized = JSON.stringify(redacted);
  return Buffer.byteLength(serialized) <= 256_000
    ? redacted
    : {
        truncated: true,
        reason: "Debug source exceeds 256 KB.",
        preview: serialized.slice(0, 50_000),
      };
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
    /(?:\/posts\/[^/]*activity-|urn:li:activity:)(\d{10,})/i,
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
    textState?: "available" | "empty" | "unavailable" | "failed";
  }> = [];
  const maximum = Math.min(config.totalPages, 100);
  try {
    const manifest = await documentJson(config.manifestUrl, signal);
    const resolutions = Array.isArray(manifest.perResolutions)
      ? manifest.perResolutions.map(object)
      : [];
    const selected = resolutions
      .filter((item) => {
        try {
          return (
            number(item.width) !== null &&
            Boolean(validateLinkedInDocumentUrl(String(item.imageManifestUrl)))
          );
        } catch {
          return false;
        }
      })
      .sort(
        (a, b) =>
          Math.abs(Number(a.width) - 810) - Math.abs(Number(b.width) - 810),
      )[0];
    const imageManifestUrl = string(selected?.imageManifestUrl);
    const textManifestUrl = string(manifest.transcriptManifestUrl);
    if (!textManifestUrl)
      result.diagnostics.partialFailures.push(
        "Document page text is not exposed by the public manifest.",
      );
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
    if (result.providerData?.raw)
      result.providerData.raw = boundedDebug({
        root: result.providerData.raw,
        document: config,
        documentManifest: manifest,
        imageManifest,
        documentTranscript: textManifest,
      });
    let textBudget = 1_000_000;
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
          position: index + 1,
          role: "document_page",
          source: { id: imageUrl, owner: "root" },
          url: imageUrl,
          width: null,
          height: null,
          alt: `Document page ${index + 1}`,
          mime: null,
          actions: ["preview", "download"],
        });
      const rawText = string(texts[index]);
      const text = rawText?.slice(0, Math.min(textBudget, 100_000)) ?? null;
      textBudget -= text?.length ?? 0;
      if (rawText && rawText.length > (text?.length ?? 0))
        result.diagnostics.partialFailures.push(
          `Document page ${index + 1} text truncated by safety bounds.`,
        );
      if (imageUrl || text)
        pages.push({
          position: index + 1,
          text,
          imageAssetId: assetId,
          textState:
            textResult.status === "rejected"
              ? "failed"
              : typeof texts[index] !== "string"
                ? "unavailable"
                : texts[index].trim()
                  ? "available"
                  : "empty",
        });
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
        position: index + 1,
        role: "document_preview",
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
    state:
      pages.length === config.totalPages &&
      !result.diagnostics.partialFailures.length
        ? "available"
        : "partial",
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
    const fetchMedia = (value: string) =>
      fetchBounded(value, {
        validateUrl: validateLinkedInVideoUrl,
        signal: options.signal,
        maxBytes: maximum,
      });
    let response;
    try {
      response = await fetchMedia(mediaUrl.href);
    } catch (error) {
      if (
        options.signal?.aborted ||
        !/HTTP (403|404|410)\b/.test(
          error instanceof Error ? error.message : "",
        )
      )
        throw error;
      const refreshed = await extractLinkedIn(
        { url: options.url },
        { signal: options.signal },
      );
      const candidates = refreshed.assets.filter(
        (asset) =>
          asset.kind === "video" &&
          asset.source?.owner === "root" &&
          new URL(asset.source.id).pathname === mediaUrl.pathname,
      );
      if (candidates.length !== 1 || !candidates[0].source)
        throw new Error(
          "LinkedIn selected source changed during refresh; extract the post again.",
        );
      response = await fetchMedia(
        validateLinkedInVideoUrl(candidates[0].source.id).href,
      );
    }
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
        "-f",
        "mov",
        "-enable_drefs",
        "0",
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
