export { checkDependencies } from "./process";
import { isIP } from "node:net";
import { probe } from "./process";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { fetchBounded } from "@extractor/transport";
import {
  extractionSchema,
  type Extraction,
  type Asset,
  type FileInfo,
} from "@extractor/contracts";

export function validateUrl(value: string, media = false): URL {
  const u = new URL(value);
  if (u.protocol !== "https:" || u.username || u.password || u.port)
    throw new Error("Only credential-free HTTPS is allowed.");
  const h = u.hostname;
  const page = h === "substack.com" || h.endsWith(".substack.com");
  const cdn = [
    "stream.mux.com",
    "substackcdn.com",
    "substack-post-media.s3.amazonaws.com",
    "substack-video.s3.amazonaws.com",
  ].some((b) => h === b || h.endsWith("." + b));
  if (!(media ? page || cdn : page))
    throw new Error("Unexpected Substack host.");
  return u;
}
export function identifySubstackUrl(value: string): {
  canonicalUrl: string;
  kind: string;
  id: string | null;
  slug: string | null;
  target: string | null;
} {
  let u: URL;
  try {
    u = validateUrl(value);
  } catch (error) {
    u = new URL(value);
    if (
      u.protocol !== "https:" ||
      u.username ||
      u.password ||
      u.port ||
      isIP(u.hostname) ||
      !u.hostname.includes(".") ||
      !/^\/p\/[a-z0-9-]+\/?$/i.test(u.pathname)
    )
      throw error;
  }
  const p = u.pathname;
  const note = p.match(
    /\/(?:@[^/]+|profile\/[^/]+)\/note\/([cp])-([0-9]+)\/?$/,
  );
  const reader = p.match(/^\/home\/post\/p-([0-9]+)\/?$/);
  const article = p.match(/^(?:\/pub\/([^/]+))?\/p\/([^/]+)\/?$/);
  const chat = p.match(
    /^\/chat\/(?:[0-9]+|group\/[a-f0-9-]+)\/post\/([a-f0-9-]+)\/?$/i,
  );
  const target =
    u.searchParams.get("commentId") ??
    u.hash.match(/comment-(\d+)/)?.[1] ??
    null;
  u.search = "";
  u.hash = "";
  if (note)
    return {
      canonicalUrl: u.href,
      kind: note[1] === "c" ? "note" : "article",
      id: note[2],
      slug: null,
      target,
    };
  if (reader)
    return {
      canonicalUrl: u.href,
      kind: "article",
      id: reader[1],
      slug: null,
      target,
    };
  if (article && (u.hostname !== "substack.com" || article[1])) {
    if (article[1]) u.hostname = article[1] + ".substack.com";
    u.pathname = "/p/" + article[2];
    return {
      canonicalUrl: u.href,
      kind: "article",
      id: null,
      slug: article[2],
      target,
    };
  }
  if (chat)
    return {
      canonicalUrl: u.href,
      kind: "chat",
      id: chat[1],
      slug: null,
      target,
    };
  if (u.hostname === "substack.com" || u.hostname.endsWith(".substack.com")) {
    if (/^\/(?:@[^/]+|profile\/[^/]+|archive|feed|chat)?\/?$/.test(p))
      return {
        canonicalUrl: u.href,
        kind: "page",
        id: null,
        slug: null,
        target,
      };
  }
  throw new Error(
    "Unsupported Substack object: use a Note, article or chat thread URL. Profiles and feeds do not support bulk extraction.",
  );
}
const get = (
  url: string,
  signal?: AbortSignal,
  media = false,
  maxBytes = 2_000_000,
) =>
  fetchBounded(url, {
    validateUrl: (v) => validateUrl(v, media),
    signal,
    maxBytes,
  });
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const num = (v: unknown): number | null =>
  (typeof v === "number" ||
    (typeof v === "string" && /^\d+(?:\.\d+)?$/.test(v))) &&
  Number.isFinite(Number(v)) &&
  Number(v) >= 0
    ? Number(v)
    : null;
export function plain(html: string) {
  return html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<\/(p|div|h[1-6]|li)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) =>
      String.fromCodePoint(Math.min(Number(n), 0x10ffff)),
    )
    .trim();
}
function attributes(tag: string) {
  const values: Record<string, string> = {};
  for (const match of tag.matchAll(
    /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+))/g,
  ))
    values[match[1].toLowerCase()] = plain(
      match[2] ?? match[3] ?? match[4] ?? "",
    );
  return values;
}
export function pageMetadata(html: string) {
  const values: Record<string, string> = {};
  for (const match of html.matchAll(/<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    const attrs = attributes(match[0]);
    const name = attrs.property ?? attrs.name;
    if (name && attrs.content) values[name] = attrs.content;
  }
  return values;
}
// Provider data is untrusted. Preserve public values in typed fields; never expose acquisition URLs.
type Row = Record<string, any>;
export function normalize(
  data: Row,
  input: { url: string },
  identity: ReturnType<typeof identifySubstackUrl>,
): Extraction {
  const note = identity.kind === "note";
  const root: Row = note ? (data.item?.comment ?? data.comment) : data;
  if (
    !root ||
    (!/^\d+$/.test(String(root.id)) && identity.kind !== "chat") ||
    (identity.id && String(root.id) !== identity.id) ||
    (identity.slug && root.slug !== identity.slug)
  )
    throw new Error("Substack identity mismatch.");
  const limited =
    !note && Boolean(root.audience && root.audience !== "everyone");
  const html = note
    ? (root.body ?? "")
    : limited
      ? (root.truncated_body_text ?? "")
      : (root.body_html ?? "");
  const body = plain(html);
  const assets: Asset[] = [];
  let imagesTruncated = false;
  let imageCount = 0;
  const links: {
    url: string;
    title: string | null;
    description?: string | null;
    kind: "link" | "citation";
  }[] = [];
  const add = (
    url: unknown,
    kind: Asset["kind"],
    id: string,
    extra: Partial<Asset> = {},
  ) => {
    if (typeof url !== "string") return;
    try {
      validateUrl(url, true);
    } catch {
      return;
    }
    if (assets.some((a) => a.url === url)) return;
    if (!note && imageCount >= 48) {
      imagesTruncated = true;
      return;
    }
    imageCount++;
    assets.push({
      id,
      kind,
      source: { id, owner: "root" },
      url,
      width: null,
      height: null,
      alt: null,
      mime: null,
      actions: ["preview", "download"],
      position: assets.length,
      ...extra,
    });
  };
  if (!note) {
    add(root.cover_image, "image", "cover", { role: "cover" });
    add(
      root.podcast_episode_image_url ?? root.podcast_art_url,
      "image",
      "episode-art",
      { role: "cover" },
    );
  }
  for (const match of html.matchAll(/<img\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    const attrs = attributes(match[0]);
    add(attrs.src, "image", "inline-" + assets.length, {
      role: "inline",
      alt: attrs.alt ?? null,
      width: num(attrs.width),
      height: num(attrs.height),
    });
  }
  for (const m of html.matchAll(/(?:href=["'])(https?:[^"']+)/gi))
    links.push({ url: m[1].replace(/&amp;/g, "&"), kind: "link", title: null });
  const attachments: Row[] =
    note && Array.isArray(root.attachments) ? root.attachments : [];
  for (const raw of attachments.slice(0, 50)) {
    const a = {
      ...raw,
      ...(raw.image ?? raw.video ?? {}),
      type: raw.type ?? (raw.video ? "video" : raw.image ? "image" : null),
    };
    if (a.type === "image")
      add(
        a.imageUrl ?? a.image?.url ?? a.url ?? a.image_url ?? a.src,
        "image",
        String(a.id ?? assets.length),
        {
          width: num(a.width ?? a.imageWidth),
          height: num(a.height ?? a.imageHeight),
          alt: str(a.alt ?? a.alt_text),
          role: "gallery",
        },
      );
    if (["video", "audio"].includes(a.type)) {
      const m = a.mediaUpload ?? a;
      const id = String(
        m.id ?? a.id ?? `attachment-${root.id}-${assets.length}`,
      );
      assets.push({
        id,
        kind: a.type === "audio" ? "audio" : "video",
        source: { id, owner: "root" },
        url: null,
        width: num(a.width ?? m.width),
        height: num(a.height ?? m.height),
        alt: str(a.alt ?? a.alt_text),
        mime: a.type === "audio" ? "audio/mpeg" : "video/mp4",
        duration: num(a.duration_seconds ?? a.duration ?? m.duration),
        position: assets.length,
        role: "original",
        actions: a.mediaUpload?.id ? ["download"] : [],
      });
    }
    const cited = raw.post ?? raw.link ?? raw;
    const link = cited.canonical_url ?? cited.url;
    if (typeof link === "string")
      links.push({
        url: link,
        kind: raw.post ? "citation" : "link",
        title: str(cited.title),
        description: str(
          raw.postSelection?.text ?? cited.description ?? cited.selection,
        ),
      });
  }
  for (const [kind, m] of [
    [
      "audio",
      root.podcastUpload ??
        (root.podcast_upload_id
          ? { id: root.podcast_upload_id, duration: root.podcast_duration }
          : null),
    ],
    [
      "video",
      root.videoUpload ??
        (root.video_upload_id ? { id: root.video_upload_id } : null),
    ],
  ] as const)
    if (m?.id) {
      assets.push({
        id: String(m.id),
        kind,
        source: { id: String(m.id), owner: "root" },
        url: null,
        width: num(m.width),
        height: num(m.height),
        alt: null,
        mime: kind === "audio" ? "audio/mpeg" : "video/mp4",
        duration: num(m.duration),
        position: assets.length,
        role: "original",
        actions: ["download"],
      });
    }
  const safeLinks = Array.from(
    new Map(links.map((link) => [link.url, link] as const)).values(),
  ).filter((link) => {
    try {
      const u = new URL(link.url);
      return (
        ["http:", "https:"].includes(u.protocol) &&
        !u.username &&
        !u.password &&
        link.url.length <= 2048
      );
    } catch {
      return false;
    }
  });
  const mediaTruncated = imagesTruncated || (note && attachments.length > 50);
  const by = note ? root : (root.publishedBylines?.[0] ?? {});
  return extractionSchema.parse({
    schemaVersion: "1",
    id: randomUUID(),
    extractedAt: new Date().toISOString(),
    submittedUrl: input.url,
    canonicalUrl: identity.canonicalUrl,
    platform: "substack",
    objectId: String(root.id),
    targetCommentId: identity.target,
    resolvedUrl: str(root.canonical_url) ?? identity.canonicalUrl,
    kind: note ? "note" : "article",
    title: str(root.title),
    titleOrigin: root.title ? "provider" : "unavailable",
    description: body.slice(0, 100000),
    body: body.slice(0, 100000),
    subtitle: note ? null : str(root.subtitle),
    language: str(root.language),
    publication: note
      ? (root.user_primary_publication?.name ?? null)
      : (root.publication?.name ??
        root.publishedBylines
          ?.flatMap((b: Row) => b.publicationUsers ?? [])
          .find(
            (p: Row) =>
              String(p.publication_id) === String(root.publication_id),
          )?.publication?.name ??
        new URL(identity.canonicalUrl).hostname.split(".")[0]),
    author: {
      name: str(by.name),
      channelId: null,
      url: by.handle
        ? "https://substack.com/@" + encodeURIComponent(by.handle)
        : null,
      id:
        by.user_id != null || by.id != null
          ? String(by.user_id ?? by.id)
          : null,
      handle: str(by.handle),
      avatar: str(by.photo_url),
    },
    publishedAt: str(root.date ?? root.post_date),
    publishedText: null,
    duration: num(root.podcast_duration),
    counts: {
      views: null,
      likes:
        num(root.reaction_count) ??
        (root.reactions && !Array.isArray(root.reactions)
          ? Object.values(root.reactions).reduce<number>(
              (sum, v) => sum + (num(v) ?? 0),
              0,
            )
          : null),
      comments: num(root.children_count ?? root.comment_count),
      reposts: num(root.restacks),
      approximate: false,
    },
    assets: assets.slice(0, 50),
    links: safeLinks.slice(0, 100),
    transcript: {
      state: assets.some((asset) => ["audio", "video"].includes(asset.kind))
        ? "unavailable"
        : "not_applicable",
      reason: assets.some((asset) => ["audio", "video"].includes(asset.kind))
        ? "No source captions retrieved"
        : null,
      language: null,
      label: null,
      autogenerated: null,
      text: null,
      segments: [],
    },
    chapters: [],
    relations: [],
    features: {
      ...(mediaTruncated
        ? {
            media: {
              state: "partial",
              reason:
                "Image/attachment limit reached; ordered available media retained",
            },
          }
        : {}),
      ...(safeLinks.length > 100
        ? {
            links: {
              state: "partial",
              reason: "Outbound links limited to 100 entries",
            },
          }
        : {}),
      text: {
        state: limited || body.length > 100000 ? "partial" : "available",
        reason: limited
          ? "Public paid preview only"
          : body.length > 100000
            ? "100000 character limit"
            : null,
      },
      comments: { state: "unavailable", reason: "Request comments separately" },
    },
    diagnostics: {
      extractorVersion: "substack-1",
      issues: limited
        ? [
            {
              code: "SUBSTACK_PAYWALLED",
              message: "Only the public article preview is available",
              retryable: false,
              stage: "content",
            },
          ]
        : [],
      sources: ["public API"],
      warnings: [
        ...(limited ? ["Public paid preview only"] : []),
        ...(mediaTruncated
          ? ["Media manifest truncated at the image/attachment limit"]
          : []),
        ...(safeLinks.length > 100
          ? ["Outbound links truncated at 100 entries"]
          : []),
      ],
      partialFailures: [],
      fieldAvailability: { body: limited ? "preview" : "public" },
    },
  });
}
export async function extractSubstack(
  input: { url: string },
  options: { signal?: AbortSignal } = {},
): Promise<Extraction> {
  let identity = identifySubstackUrl(input.url);
  if (
    !new URL(identity.canonicalUrl).hostname.endsWith(".substack.com") &&
    new URL(identity.canonicalUrl).hostname !== "substack.com"
  ) {
    const custom = new URL(identity.canonicalUrl);
    const page = await fetchBounded(custom.href, {
      signal: options.signal,
      maxBytes: 2_000_000,
      validateUrl: (value) => {
        const u = new URL(value);
        if (u.origin !== custom.origin)
          throw new Error("Custom publication redirect not verified");
        return u;
      },
    });
    const candidates = [
      ...new Set(
        [
          ...page.bytes
            .toString()
            .matchAll(/https:\/\/substack.com\/@([a-z0-9_]+)/gi),
        ].map((m) => m[1]),
      ),
    ].slice(0, 3);
    let verified: string | null = null;
    for (const handle of candidates) {
      const profile = JSON.parse(
        (
          await get(
            "https://substack.com/api/v1/user/" +
              encodeURIComponent(handle) +
              "/public_profile",
            options.signal,
          )
        ).bytes.toString(),
      );
      const publications = [
        profile.primaryPublication,
        ...(profile.publicationUsers ?? []).map((p: Row) => p.publication),
      ];
      const publication = publications.find(
        (p: Row) =>
          p?.custom_domain === custom.hostname &&
          /^[a-z0-9-]+$/.test(p.subdomain),
      );
      if (publication) {
        verified = publication.subdomain;
        break;
      }
    }
    if (!verified)
      throw new Error(
        "Custom domain is not verified by public Substack publication metadata.",
      );
    identity = {
      ...identity,
      canonicalUrl: "https://" + verified + ".substack.com/p/" + identity.slug,
    };
  }
  if (identity.kind === "page") {
    const result = normalize(
      {
        id: 0,
        title: "Substack directory or profile",
        body_html: "",
        audience: "everyone",
      },
      input,
      identity,
    );
    result.objectId = identity.canonicalUrl;
    result.publication = null;
    result.kind = "page";
    result.titleOrigin = "derived";
    result.features = {
      text: {
        state: "unavailable",
        reason:
          "Provide a single Note or article URL; directory/profile crawling is outside single-object extraction",
      },
    };
    result.diagnostics.sources = [];
    result.diagnostics.warnings = [
      "Classified directory/profile URL; no content was fetched and no bulk crawl was started",
    ];
    result.diagnostics.fieldAvailability = {
      body: "not fetched; unsupported object scope",
    };
    return result;
  }
  if (identity.kind === "chat") {
    const page = await get(identity.canonicalUrl, options.signal);
    const html = page.bytes.toString();
    const metas = pageMetadata(html);
    const canonical = metas["og:url"] ?? page.url;
    if (identifySubstackUrl(canonical).id !== identity.id)
      throw new Error("Chat identity mismatch.");
    const result = normalize(
      {
        id: identity.id,
        title: metas["og:title"] ?? "Substack chat",
        body_html: metas["og:description"] ?? "",
        audience: "everyone",
      },
      input,
      identity,
    );
    result.kind = "chat";
    result.titleOrigin = metas["og:title"] ? "provider" : "derived";
    result.author.name = metas["og:title"]?.split(" in ")[0] ?? null;
    result.siteName = metas["og:site_name"] ?? null;
    result.publication = null;
    const date = metas["og:published_time"];
    result.publishedAt =
      date && !Number.isNaN(Date.parse(date))
        ? new Date(date).toISOString()
        : null;
    result.body = (metas["og:description"] ?? "").slice(0, 50000);
    result.description = result.body;
    result.diagnostics.fieldAvailability.author =
      "derived from public page title";
    result.features = {
      text: { state: "partial", reason: "Public page preview only" },
      comments: { state: "unavailable", reason: "Chat replies require access" },
    };
    result.diagnostics.sources = ["public page metadata"];
    result.diagnostics.warnings = [
      metas["og:description"]
        ? "Public chat preview only; replies require access"
        : "Chat message unavailable anonymously",
    ];
    return result;
  }
  if (identity.kind === "article" && !identity.slug) {
    const page = await fetchBounded(identity.canonicalUrl, {
      signal: options.signal,
      maxBytes: 2_000_000,
      validateUrl: (value) => {
        try {
          return validateUrl(value);
        } catch (error) {
          const candidate = identifySubstackUrl(value);
          if (candidate.kind !== "article" || !candidate.slug) throw error;
          return new URL(value);
        }
      },
    });
    const html = page.bytes.toString();
    const candidate =
      (identifySubstackUrl(page.url).slug ? page.url : null) ??
      html.match(
        /<link[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)/i,
      )?.[1] ??
      html.match(/https:\/\/[a-z0-9-]+\.substack\.com\/p\/[a-z0-9-]+/i)?.[0];
    if (!candidate)
      throw new Error("Public publication URL could not be resolved.");
    const resolved = identifySubstackUrl(candidate);
    if (
      new URL(candidate).hostname !== "substack.com" &&
      !new URL(candidate).hostname.endsWith(".substack.com")
    ) {
      const result = await extractSubstack({ url: candidate }, options);
      if (identity.id && result.objectId !== identity.id)
        throw new Error("Resolved article identity mismatch");
      result.submittedUrl = input.url;
      result.targetCommentId = identity.target;
      return result;
    }
    identity = { ...resolved, id: identity.id, target: identity.target };
  }
  const endpoint =
    identity.kind === "note"
      ? `https://substack.com/api/v1/reader/comment/${identity.id}`
      : `${new URL(identity.canonicalUrl).origin}/api/v1/posts/${encodeURIComponent(identity.slug!)}`;
  let data: Row;
  try {
    data = JSON.parse((await get(endpoint, options.signal)).bytes.toString());
  } catch (error) {
    if (identity.kind !== "note") throw error;
    const page = await get(identity.canonicalUrl, options.signal);
    const metas = pageMetadata(page.bytes.toString());
    if (
      !metas["og:url"] ||
      identifySubstackUrl(metas["og:url"]).id !== identity.id
    )
      throw error;
    const result = normalize(
      {
        item: {
          comment: {
            id: identity.id,
            body: metas["og:description"] ?? metas.description ?? "",
          },
        },
      },
      input,
      identity,
    );
    result.features = {
      text: {
        state: "partial",
        reason: "Identity-checked public page metadata fallback",
      },
      media: { state: "unavailable", reason: "Public API unavailable" },
      comments: { state: "unavailable", reason: "Not fetched" },
    };
    result.diagnostics.sources = ["public page metadata"];
    result.diagnostics.warnings = [
      "SUBSTACK_SCHEMA_CHANGED: only identity-checked public page metadata was available",
    ];
    return result;
  }
  const result = normalize(data, input, identity);
  const root = data.item?.comment ?? data;
  const media = (root.attachments ?? [])
    .map((a: Row) => a.mediaUpload ?? a.video?.mediaUpload)
    .concat([
      root.podcastUpload ??
        (root.podcast_upload_id ? { id: root.podcast_upload_id } : null),
      root.videoUpload ??
        (root.video_upload_id ? { id: root.video_upload_id } : null),
    ]);
  for (const asset of result.assets.filter(
    (a) => a.kind === "audio" || a.kind === "video",
  )) {
    let upload = media.find((m: Row) => m && String(m.id) === asset.source?.id);
    if (asset.kind === "video" && upload?.id) {
      try {
        const expanded = JSON.parse(
          (
            await get(
              "https://substack.com/api/v1/video/upload/" +
                encodeURIComponent(upload.id),
              options.signal,
            )
          ).bytes.toString(),
        );
        if (expanded.id !== upload.id)
          throw new Error("Media identity mismatch");
        upload = { ...upload, ...expanded };
        if (upload.thumbnail_url && result.assets.length < 50) {
          validateUrl(upload.thumbnail_url, true);
          result.assets.push({
            id: upload.id + "-poster",
            kind: "thumbnail",
            source: { id: upload.id + "-poster", owner: "root" },
            role: "poster",
            position: result.assets.length,
            url: upload.thumbnail_url,
            width: asset.width,
            height: asset.height,
            alt: "Video poster",
            mime: null,
            actions: ["preview", "download"],
          });
        }
      } catch {
        /* Optional public poster/caption metadata cannot erase selected media. */
      }
    }
    const transcript = upload?.transcription;
    if (!transcript?.cdn_url) continue;
    if (root.audience && root.audience !== "everyone") {
      result.diagnostics.warnings.push(
        "Paid preview: full-episode captions were not attached without proof of preview timing.",
      );
      continue;
    }
    try {
      const rows = JSON.parse(
        (
          await get(transcript.cdn_url, options.signal, true, 2_000_000)
        ).bytes.toString(),
      );
      if (!Array.isArray(rows) || rows.length > 20000)
        throw new Error("Caption limit or schema");
      const segments = rows.map((r: Row) => {
        if (
          !Number.isFinite(r.start) ||
          !Number.isFinite(r.end) ||
          r.start < 0 ||
          r.end < r.start ||
          typeof r.text !== "string"
        )
          throw new Error("Invalid caption timing");
        return { start: r.start, duration: r.end - r.start, text: r.text };
      });
      const text = segments.map((r) => r.text).join(" ");
      if (text.length > 1_000_000) throw new Error("Caption text limit");
      asset.captions = {
        state: "available",
        reason: null,
        language: str(transcript.language),
        label: "Source captions",
        autogenerated: null,
        text,
        segments,
      };
    } catch {
      result.diagnostics.partialFailures.push(
        "Source captions unavailable for selected asset " + asset.source?.id,
      );
    }
  }
  return result;
}
export async function image(
  url: string,
  options: { signal?: AbortSignal; maxBytes?: number } = {},
) {
  const r = await get(
    url,
    options.signal,
    true,
    options.maxBytes ?? 16 * 1024 * 1024,
  );
  const metadata = await sharp(r.bytes, {
    limitInputPixels: 40_000_000,
  }).metadata();
  if (
    !["jpeg", "png", "webp", "gif", "avif", "heif"].includes(
      metadata.format ?? "",
    )
  )
    throw new Error("Unsupported image bytes.");
  return {
    bytes: r.bytes,
    mime: "image/" + (metadata.format === "heif" ? "avif" : metadata.format),
    width: metadata.width ?? null,
    height: metadata.height ?? null,
  };
}
export async function download(options: {
  url: string;
  asset: Asset;
  outputDir: string;
  signal?: AbortSignal;
  maxBytes?: number;
  quality?: "best" | "480p" | "720p" | "1080p";
}): Promise<FileInfo> {
  // Refresh public metadata and resolve only the selected provider asset.
  const identity = identifySubstackUrl(options.url);
  const endpoint =
    identity.kind === "note"
      ? `https://substack.com/api/v1/reader/comment/${identity.id}`
      : `${new URL(identity.canonicalUrl).origin}/api/v1/posts/${encodeURIComponent(identity.slug!)}`;
  const d = JSON.parse((await get(endpoint, options.signal)).bytes.toString());
  const normalized = normalize(d, { url: options.url }, identity);
  const selected = normalized.assets.find(
    (a) =>
      a.source?.id === options.asset.source?.id &&
      a.kind === options.asset.kind,
  );
  if (!selected)
    throw new Error("Selected asset no longer belongs to this object.");
  const root = d.item?.comment ?? d;
  const m = (root.attachments ?? [])
    .map((a: Row) => a.mediaUpload ?? a.video?.mediaUpload)
    .concat([
      root.podcastUpload ??
        (root.podcast_upload_id ? { id: root.podcast_upload_id } : null),
      root.videoUpload ??
        (root.video_upload_id ? { id: root.video_upload_id } : null),
    ])
    .find((m: Row) => m && String(m.id) === selected.source?.id);
  if (!m || !/^[a-f0-9-]{36}$/i.test(String(m.id)))
    throw new Error(
      "Selected media unavailable or has an invalid provider identity.",
    );
  const source =
    selected.kind === "audio"
      ? (root.podcast_url ??
        `https://substack.com/api/v1/audio/upload/${m.id}/src`)
      : `https://substack.com/api/v1/video/upload/${m.id}/src?type=mp4`;
  if (!source) throw new Error("No public selected-media source.");
  const maximum = options.maxBytes ?? 128 * 1024 * 1024;
  let selectedUrl = source;
  if (selected.kind === "video") {
    if (options.quality && options.quality !== "best")
      throw new Error(
        "Requested quality is not available for Substack; use Best.",
      );
    const inspect = (value: string) =>
      fetchBounded(value, {
        validateUrl: (url) => validateUrl(url, true),
        headers: { range: "bytes=0-0" },
        maxBytes: 1024,
        signal: options.signal,
      });
    const metadata = await inspect(source);
    selectedUrl = metadata.url;
    if (
      metadata.totalSize !== null &&
      metadata.totalSize !== undefined &&
      metadata.totalSize > maximum
    ) {
      const authorized = new URL(metadata.url);
      if (
        authorized.hostname !== "stream.mux.com" ||
        !authorized.pathname.endsWith("/high.mp4")
      )
        throw new Error("Media exceeds the configured size limit.");
      let found = false;
      for (const rendition of ["medium", "low"]) {
        const candidate = new URL(authorized);
        candidate.pathname = candidate.pathname.replace(
          /high\.mp4$/,
          rendition + ".mp4",
        );
        let info;
        try {
          info = await inspect(candidate.href);
        } catch (error) {
          if (/HTTP 404/.test(String(error))) continue;
          throw error;
        }
        if (info.totalSize != null && info.totalSize <= maximum) {
          selectedUrl = info.url;
          found = true;
          break;
        }
      }
      if (!found) throw new Error("Media exceeds the configured size limit.");
    }
  }
  const r = await get(selectedUrl, options.signal, true, maximum);
  if (
    !/^(audio|video)\//.test(r.mime) &&
    !["application/octet-stream", "binary/octet-stream"].includes(r.mime)
  )
    throw new Error("Provider did not return media bytes.");
  const path = join(
    options.outputDir,
    selected.kind === "audio" ? "audio.mp3" : "video.mp4",
  );
  await writeFile(path, r.bytes, { mode: 0o600 });
  const info = await probe(path, options.signal);
  if (selected.kind === "video" && info.width === null)
    throw new Error("Selected video has no video stream.");
  if (selected.kind === "audio" && !info.hasAudio)
    throw new Error("Selected audio has no audio stream.");
  return {
    path,
    mime:
      selected.kind === "audio"
        ? info.format.includes("mp3")
          ? "audio/mpeg"
          : "audio/mp4"
        : "video/mp4",
    size: r.bytes.length,
    width: info.width,
    height: info.height,
    codecs: info.codecs,
  };
}
export async function comments(extraction: Extraction, signal?: AbortSignal) {
  const identity = identifySubstackUrl(extraction.canonicalUrl);
  if (identity.kind === "chat" || identity.kind === "page")
    return {
      items: [],
      state: "unavailable",
      reason:
        identity.kind === "chat"
          ? "Chat replies are not available through public extraction"
          : "Use a single Note or article for comments",
      providerTotal: extraction.counts.comments,
      fetched: 0,
      hasMore: false,
      target: extraction.targetCommentId ?? null,
      order: "provider",
      targetFound: null,
    };
  const endpoint =
    identity.kind === "note"
      ? `https://substack.com/api/v1/reader/comment/${extraction.objectId}/replies`
      : `${new URL(extraction.canonicalUrl).origin}/api/v1/post/${extraction.objectId}/comments?all_comments=true&sort=new`;
  const rows: Row[] = [];
  let cursor: string | null = null;
  let hasMore = false;
  const cursors = new Set<string>();
  let failures = false;
  for (let page = 0; page < 5 && rows.length < 500; page++) {
    const url = new URL(endpoint);
    if (cursor) url.searchParams.set("cursor", cursor);
    let d: Row;
    try {
      d = JSON.parse((await get(url.href, signal)).bytes.toString());
    } catch (error) {
      if (!rows.length) throw error;
      failures = true;
      break;
    }
    for (const b of d.commentBranches ?? []) {
      if (b.comment) rows.push(b.comment);
      for (const c of b.descendantComments ?? [])
        if (c.comment) rows.push(c.comment);
    }
    const stack: Array<{ row: Row; parent: string | null }> = (
      Array.isArray(d.comments) ? d.comments : []
    ).map((row: Row) => ({ row, parent: null }));
    while (stack.length && rows.length < 500) {
      const { row, parent } = stack.shift()!;
      rows.push({ ...row, parent_id: row.parent_id ?? parent });
      for (const child of row.children ?? [])
        stack.push({ row: child, parent: String(row.id) });
    }
    hasMore = Boolean(
      d.nextCursor || d.more || stack.length || rows.length >= 500,
    );
    cursor = typeof d.nextCursor === "string" ? d.nextCursor : null;
    if (!cursor || cursors.has(cursor)) break;
    cursors.add(cursor);
  }
  const owns = (row: Row) =>
    identity.kind === "note"
      ? !row.ancestor_path ||
        String(row.ancestor_path).split(".")[0] === extraction.objectId
      : row.post_id == null || String(row.post_id) === extraction.objectId;
  const mismatched = rows.some((row) => !owns(row));
  const seen = new Set<string>();
  const items = rows
    .filter(owns)
    .filter(
      (r) =>
        r.id != null && !seen.has(String(r.id)) && !!seen.add(String(r.id)),
    )
    .slice(0, 500)
    .map((r) => ({
      id: String(r.id),
      objectId: extraction.objectId,
      parentId:
        String(r.ancestor_path ?? "")
          .split(".")
          .at(-1) || null,
      body: plain(r.body ?? "").slice(0, 10000),
      author: str(r.name),
      publishedAt: str(r.date),
      likes: num(r.reaction_count),
      replies: num(r.children_count),
      authorId: r.user_id != null ? String(r.user_id) : null,
      authorHandle: str(r.handle),
      permalink: extraction.canonicalUrl + "#comment-" + r.id,
    }));
  return {
    items,
    state: "partial",
    reason: mismatched
      ? "Comments with mismatched object ownership were excluded"
      : failures
        ? "Partial public replies retained after a provider failure"
        : "Public response only; hidden or additional replies may be omitted",
    providerTotal: extraction.counts.comments,
    fetched: items.length,
    hasMore,
    order: "provider",
    targetFound: extraction.targetCommentId
      ? items.some((c) => c.id === extraction.targetCommentId)
      : null,
    target: extraction.targetCommentId ?? identity.target,
  };
}

export async function audio(options: {
  url: string;
  asset: Asset;
  outputDir: string;
  signal: AbortSignal;
  maxBytes: number;
  maxDuration: number;
}) {
  if (
    options.asset.duration != null &&
    options.asset.duration > options.maxDuration
  )
    throw new Error("Media exceeds speech duration limit.");
  const file = await download(options);
  const info = await probe(file.path, options.signal);
  if (info.duration > options.maxDuration)
    throw new Error("Media exceeds speech duration limit.");
  return {
    path: info.hasAudio ? file.path : null,
    duration: info.duration,
    hasAudio: info.hasAudio,
  };
}

/** Network-free capability check, including classified single-page scope outcomes. */
export function canHandleSubstackUrl(value: string) {
  try {
    identifySubstackUrl(value);
    return true;
  } catch {
    return false;
  }
}
export const enrichSubstackUrl = extractSubstack;
