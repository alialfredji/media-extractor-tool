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
  const u = validateUrl(value);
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
  typeof v === "number" && Number.isFinite(v) ? v : null;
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
    (identity.id && String(root.id) !== identity.id) ||
    (identity.slug && root.slug !== identity.slug)
  )
    throw new Error("Substack identity mismatch.");
  const limited = !note && root.audience !== "everyone";
  const html = note
    ? (root.body ?? "")
    : limited
      ? (root.truncated_body_text ?? "")
      : (root.body_html ?? "");
  const body = plain(html);
  const assets: Asset[] = [];
  const links: {
    url: string;
    title: string | null;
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
  if (!note) add(root.cover_image, "image", "cover", { role: "cover" });
  for (const m of html.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi))
    add(m[1].replace(/&amp;/g, "&"), "image", "inline-" + assets.length, {
      role: "inline",
    });
  for (const m of html.matchAll(/(?:href=["'])(https?:[^"']+)/gi))
    links.push({ url: m[1].replace(/&amp;/g, "&"), kind: "link", title: null });
  const attachments: Row[] = note ? (root.attachments ?? []) : [];
  for (const a of attachments.slice(0, 50)) {
    if (a.type === "image")
      add(a.imageUrl, "image", String(a.id), {
        width: num(a.imageWidth),
        height: num(a.imageHeight),
        alt: str(a.alt),
        role: "gallery",
      });
    if (a.type === "video" && a.mediaUpload) {
      const m = a.mediaUpload;
      const id = String(m.id);
      assets.push({
        id,
        kind: "video",
        source: { id, owner: "root" },
        url: null,
        width: num(m.width),
        height: num(m.height),
        alt: null,
        mime: "video/mp4",
        duration: num(m.duration),
        position: assets.length,
        role: "original",
        actions: ["download"],
      });
    }
    if (a.type === "post" && a.post?.canonical_url)
      links.push({
        url: a.post.canonical_url,
        kind: "citation",
        title: str(a.post.title),
      });
  }
  for (const [kind, m] of [
    ["audio", root.podcastUpload],
    ["video", root.videoUpload],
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
  const by = note ? root : (root.publishedBylines?.[0] ?? {});
  return extractionSchema.parse({
    schemaVersion: "1",
    id: randomUUID(),
    extractedAt: new Date().toISOString(),
    submittedUrl: input.url,
    canonicalUrl: identity.canonicalUrl,
    platform: "substack",
    objectId: String(root.id),
    kind: note ? "note" : "article",
    title: str(root.title),
    titleOrigin: root.title ? "provider" : "unavailable",
    description: body.slice(0, 100000),
    body: body.slice(0, 100000),
    subtitle: note ? null : str(root.subtitle),
    language: str(root.language),
    publication: note ? (root.user_primary_publication?.name ?? null) : null,
    author: {
      name: str(by.name),
      channelId: null,
      url: by.handle
        ? "https://substack.com/@" + encodeURIComponent(by.handle)
        : null,
      id: by.user_id != null ? String(by.user_id) : null,
      handle: str(by.handle),
      avatar: str(by.photo_url),
    },
    publishedAt: str(root.date ?? root.post_date),
    publishedText: null,
    duration: num(root.podcast_duration),
    counts: {
      views: null,
      likes: num(root.reaction_count),
      comments: num(root.children_count ?? root.comment_count),
      reposts: num(root.restacks),
      approximate: false,
    },
    assets: assets.slice(0, 50),
    links: links.slice(0, 100),
    transcript: {
      state: "unavailable",
      reason: "No source captions retrieved",
      language: null,
      label: null,
      autogenerated: null,
      text: null,
      segments: [],
    },
    chapters: [],
    relations: [],
    features: {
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
      sources: ["public API"],
      warnings: limited ? ["Public paid preview only"] : [],
      partialFailures: [],
      fieldAvailability: { body: limited ? "preview" : "public" },
    },
  });
}
export async function extractSubstack(
  input: { url: string },
  options: { signal?: AbortSignal } = {},
) {
  let identity = identifySubstackUrl(input.url);
  if (identity.kind === "chat")
    throw new Error(
      "Chat replies require access; public preview acquisition is not yet verified.",
    );
  if (identity.kind === "article" && !identity.slug) {
    const page = await get(identity.canonicalUrl, options.signal);
    const html = page.bytes.toString();
    const candidate =
      html.match(
        /<link[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)/i,
      )?.[1] ??
      html.match(/https:\/\/[a-z0-9-]+\.substack\.com\/p\/[a-z0-9-]+/i)?.[0];
    if (!candidate)
      throw new Error("Public publication URL could not be resolved.");
    const resolved = identifySubstackUrl(candidate);
    identity = { ...resolved, id: identity.id, target: identity.target };
  }
  const endpoint =
    identity.kind === "note"
      ? `https://substack.com/api/v1/reader/comment/${identity.id}`
      : `${new URL(identity.canonicalUrl).origin}/api/v1/posts/${encodeURIComponent(identity.slug!)}`;
  const data=JSON.parse((await get(endpoint,options.signal)).bytes.toString());
  const result=normalize(data,input,identity);
  const root=data.item?.comment??data;
  const media=(root.attachments??[]).map((a:Row)=>a.mediaUpload).concat([root.podcastUpload,root.videoUpload]);
  for(const asset of result.assets.filter(a=>a.kind==="audio"||a.kind==="video")){
    const upload=media.find((m:Row)=>m&&String(m.id)===asset.source?.id);
    const transcript=upload?.transcription;
    if(!transcript?.cdn_url)continue;
    if(root.audience && root.audience!=="everyone") {result.diagnostics.warnings.push("Paid preview: full-episode captions were not attached without proof of preview timing.");continue;}
    try{const rows=JSON.parse((await get(transcript.cdn_url,options.signal,true,2_000_000)).bytes.toString());
      if(!Array.isArray(rows)||rows.length>20000)throw new Error("Caption limit or schema");
      const segments=rows.map((r:Row)=>{if(!Number.isFinite(r.start)||!Number.isFinite(r.end)||r.start<0||r.end<r.start||typeof r.text!=="string")throw new Error("Invalid caption timing");return {start:r.start,duration:r.end-r.start,text:r.text}});
      const text=segments.map(r=>r.text).join(" ");if(text.length>1_000_000)throw new Error("Caption text limit");
      asset.captions={state:"available",reason:null,language:str(transcript.language),label:"Source captions",autogenerated:null,text,segments};
    }catch{result.diagnostics.partialFailures.push("Source captions unavailable for selected asset "+asset.source?.id);}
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
  if (!["jpeg", "png", "webp", "gif"].includes(metadata.format ?? ""))
    throw new Error("Unsupported image bytes.");
  return {
    bytes: r.bytes,
    mime: "image/" + (metadata.format === "jpeg" ? "jpeg" : metadata.format),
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
    .map((a: Row) => a.mediaUpload)
    .concat([root.podcastUpload, root.videoUpload])
    .find((m: Row) => m && String(m.id) === selected.source?.id);
  if (!m) throw new Error("Selected media unavailable.");
  const source =
    selected.kind === "audio"
      ? root.podcast_url
      : `https://substack.com/api/v1/video/upload/${m.id}/src?type=mp4`;
  if (!source) throw new Error("No public selected-media source.");
  const r = await get(
    source,
    options.signal,
    true,
    options.maxBytes ?? 128 * 1024 * 1024,
  );
  if (!/^(audio|video)\//.test(r.mime))
    throw new Error("Provider did not return media bytes.");
  const path = join(
    options.outputDir,
    selected.kind === "audio" ? "audio.mp3" : "video.mp4",
  );
  await writeFile(path, r.bytes, { mode: 0o600 });
  const info = await probe(path, options.signal);
  return {
    path,
    mime: r.mime,
    size: r.bytes.length,
    width: info.width,
    height: info.height,
    codecs: info.codecs,
  };
}
export async function comments(extraction: Extraction, signal?: AbortSignal) {
  const identity = identifySubstackUrl(extraction.canonicalUrl);
  const endpoint =
    identity.kind === "note"
      ? `https://substack.com/api/v1/reader/comment/${extraction.objectId}/replies`
      : `${new URL(extraction.canonicalUrl).origin}/api/v1/post/${extraction.objectId}/comments?all_comments=true&sort=new`;
  const d = JSON.parse((await get(endpoint, signal)).bytes.toString());
  const rows: Row[] = [];
  for (const b of d.commentBranches ?? []) {
    if (b.comment) rows.push(b.comment);
    for (const c of b.descendantComments ?? [])
      if (c.comment) rows.push(c.comment);
  }
  if (Array.isArray(d.comments)) rows.push(...d.comments);
  const seen = new Set<string>();
  const items = rows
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
    }));
  return {
    items,
    state: "partial",
    reason: "Public response only; hidden or additional replies may be omitted",
    providerTotal: extraction.counts.comments,
    fetched: items.length,
    hasMore: !!d.more || rows.length > 500,
    target: identity.target,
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
