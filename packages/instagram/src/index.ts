import { randomUUID } from "node:crypto";
import sharp from "sharp";
import {
  extractionSchema,
  type Extraction,
  type Asset,
} from "@extractor/contracts";
import { safeFetch, validateHost } from "./network";
export { downloadVideo, acquireAudio, checkDependencies } from "./media";

export function identifyInstagramUrl(value: string) {
  if (value.length > 2048) throw new Error("Invalid Instagram URL.");
  const url = validateHost(value.trim());
  const parts = url.pathname.split("/").filter(Boolean);
  if (["p", "reel", "reels", "tv"].includes(parts[1]) && parts.length === 3)
    parts.shift();
  let objectType: "post" | "reel" | "profile" | "share";
  let objectId: string;
  if (
    ["p", "reel", "reels", "tv"].includes(parts[0]) &&
    parts.length === 2 &&
    /^[\w-]{5,128}$/.test(parts[1]) &&
    parts[1] !== "audio"
  ) {
    objectType = parts[0] === "p" ? "post" : "reel";
    objectId = parts[1];
    url.pathname = `/${parts[0] === "reels" ? "reel" : parts[0]}/${objectId}/`;
  } else if (
    (parts.length === 1 || (parts.length === 2 && parts[0] === "_u")) &&
    /^[A-Za-z0-9_.]{1,30}$/.test(parts.at(-1)!) &&
    ![
      "accounts",
      "challenge",
      "direct",
      "explore",
      "stories",
      "about",
      "legal",
      "reels",
      "p",
      "reel",
      "tv",
    ].includes(parts.at(-1)!)
  ) {
    objectType = "profile";
    objectId = parts.at(-1)!;
    url.pathname = `/${objectId}/`;
  } else if (
    (parts[0] === "share" &&
      parts.length === 3 &&
      ["p", "reel", "r"].includes(parts[1]) &&
      /^[\w-]{1,128}$/.test(parts[2])) ||
    (url.hostname === "ig.me" && parts.length > 0)
  ) {
    objectType = "share";
    objectId = parts.at(-1)!;
  } else
    throw new Error(
      "Unsupported Instagram content type. Use a public post, Reel or profile.",
    );
  const selected = Number(url.searchParams.get("img_index"));
  const selectedIndex =
    Number.isSafeInteger(selected) && selected > 0 && selected <= 100
      ? selected
      : null;
  if (url.hostname !== "ig.me") url.hostname = "www.instagram.com";
  url.search = "";
  url.hash = "";
  if (selectedIndex) url.searchParams.set("img_index", String(selectedIndex));
  return { canonicalUrl: url.href, objectType, objectId, selectedIndex };
}
/** Parse only JSON object arguments in the public embed's ServerJS wrapper. */
function serverJsObjects(script: string): unknown[] {
  const objects: unknown[] = [];
  let attempts = 0;
  for (const match of script.matchAll(/\.handle\(\s*(?=\{)/g)) {
    if (++attempts > 8) break;
    const start = match.index + match[0].length;
    let depth = 0,
      quoted = false,
      escaped = false;
    for (let i = start; i < Math.min(script.length, start + 1_000_000); i++) {
      const c = script[i];
      if (quoted) {
        if (escaped) escaped = false;
        else if (c === "\\") escaped = true;
        else if (c === '"') quoted = false;
      } else if (c === '"') quoted = true;
      else if (c === "{") depth++;
      else if (c === "}" && --depth === 0) {
        try {
          objects.push(JSON.parse(script.slice(start, i + 1)));
        } catch {
          /* Executable arguments are never evaluated. */
        }
        break;
      }
    }
  }
  return objects;
}
type Json = Record<string, any>;
function attributes(tag: string): Record<string, string> {
  return Object.fromEntries(
    [...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((a) => [
      a[1].toLowerCase(),
      decode(a[2] ?? a[3]),
    ]),
  );
}
/** GraphImage embeds expose the original public renditions in markup, not contextJSON. */
function imageEmbed(html: string, objectId: string): Json | undefined {
  const roots = [...html.matchAll(/<[^>]+\bdata-permalink\s*=[^>]+>/gi)].map(
    (m) => attributes(m[0]),
  );
  const root = roots.find((a) => {
    try {
      return (
        a["data-media-type"] === "GraphImage" &&
        /^\d{1,32}$/.test(a["data-media-id"]) &&
        identifyInstagramUrl(a["data-permalink"]).objectId === objectId
      );
    } catch {
      return false;
    }
  });
  if (!root) return;
  const links = [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)];
  const media = links.find((m) => {
    const a = attributes(m[1]);
    try {
      return (
        a.class?.split(/\s+/).includes("EmbeddedMedia") &&
        identifyInstagramUrl(a.href).objectId === objectId
      );
    } catch {
      return false;
    }
  });
  const tag = media?.[2].match(
    /<img\b[^>]*\bclass=["']EmbeddedMediaImage["'][^>]*>/i,
  )?.[0];
  if (!tag) return;
  const image = attributes(tag);
  const candidates = [
    ...(image.srcset ?? "").matchAll(/(\S+)\s+(\d+)w(?:\s*,|$)/g),
  ]
    .map((m) => ({ url: mediaUrl(m[1]), width: Number(m[2]) }))
    .filter((a) => a.url)
    .sort((a, b) => b.width - a.width);
  const source = candidates[0]?.url ?? mediaUrl(image.src);
  if (!source) return;
  const authorLink = links.find((m) =>
    attributes(m[1]).class?.split(/\s+/).includes("CaptionUsername"),
  );
  let username: string | undefined;
  try {
    const identity = identifyInstagramUrl(
      attributes(authorLink?.[1] ?? "").href,
    );
    if (identity.objectType === "profile") username = identity.objectId;
  } catch {
    /* Missing public author. */
  }
  const caption = html
    .match(
      /<div\b[^>]*\bclass=["']Caption["'][^>]*>([\s\S]*?)(?=<div\b[^>]*\bclass=["']CaptionComments["']|<script\b|$)/i,
    )?.[1]
    ?.replace(
      /<a\b[^>]*\bclass=["']CaptionUsername["'][^>]*>[\s\S]*?<\/a>/i,
      "",
    )
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .replace(/<[^>]*>/g, "");
  return {
    shortcode: objectId,
    id: root["data-media-id"],
    is_video: false,
    display_url: source,
    dimensions: { width: candidates[0]?.width ?? null },
    accessibility_caption: image.alt,
    owner: { username, id: root["data-owner-id"] },
    caption: { text: caption ? decode(caption).trim() : null },
  };
}
const text = (v: unknown): string | null =>
  typeof v === "string" && v.length ? v.slice(0, 100_000) : null;
const number = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
function decode(v: string) {
  return v
    .replace(/&#(x[0-9a-f]+|[0-9]+);/gi, (entity, value: string) => {
      const n =
        value[0].toLowerCase() === "x"
          ? parseInt(value.slice(1), 16)
          : Number(value);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : entity;
    })
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}
function mediaUrl(v: unknown) {
  try {
    return typeof v === "string" ? validateHost(v, "media").href : null;
  } catch {
    return null;
  }
}
function link(v: unknown) {
  try {
    const u = new URL(String(v));
    return u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.port &&
      !/^(?:[\d.]+|localhost)$/.test(u.hostname)
      ? u.href
      : null;
  } catch {
    return null;
  }
}
function evidence(value: unknown) {
  let nodes = 0;
  let chars = 0;
  let truncated = false;
  function clean(v: any, depth = 0): any {
    if (++nodes > 2000 || depth > 8 || chars > 24000) {
      truncated = true;
      return null;
    }
    if (typeof v === "string") {
      chars += Math.min(v.length, 2000);
      if (v.length > 2000) truncated = true;
      return v.slice(0, 2000).replace(/https?:\/\/[^\s"<>]+/g, (raw) => {
        try {
          const u = new URL(raw);
          u.search = "";
          u.hash = "";
          u.username = "";
          u.password = "";
          return u.href;
        } catch {
          return "[redacted URL]";
        }
      });
    }
    if (Array.isArray(v)) {
      if (v.length > 30) truncated = true;
      return v.slice(0, 30).map((x) => clean(x, depth + 1));
    }
    if (v && typeof v === "object")
      return Object.fromEntries(
        Object.entries(v)
          .slice(0, 100)
          .filter(
            ([k]) =>
              !/cookie|token|session|secret|password|tracking|^comments$|^replies$|comment.*edges|edge_media_to_(?:parent_)?comment/i.test(
                k,
              ),
          )
          .map(([k, x]) => [k, clean(x, depth + 1)]),
      );
    return v;
  }
  const data = clean(value);
  if (Buffer.byteLength(JSON.stringify(data)) > 64_000)
    return {
      data: { notice: "Provider evidence exceeded 64 KB." },
      truncated: true,
    };
  return { data, truncated };
}
export function parseInstagramPage(html: string, input: string): Extraction {
  if (Buffer.byteLength(html) > 5 * 1024 * 1024)
    throw new Error("Instagram page exceeds size limit.");
  const identity = identifyInstagramUrl(input);
  const meta: Record<string, string> = {};
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = Object.fromEntries(
      [...m[0].matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(
        (a) => [a[1].toLowerCase(), decode(a[2] ?? a[3])],
      ),
    );
    if (attrs.property || attrs.name)
      meta[attrs.property || attrs.name] = attrs.content;
  }
  let post: Json | undefined, profile: Json | undefined;
  const structured: Json[] = [];
  let visited = 0;
  function walk(v: any, depth = 0) {
    if (!v || typeof v !== "object" || depth > 30 || ++visited > 50000) return;
    if (
      typeof v.contextJSON === "string" &&
      v.contextJSON.length <= 1_000_000
    ) {
      try {
        const context = JSON.parse(v.contextJSON);
        if (context?.context?.shortcode === identity.objectId)
          walk(context, depth + 1);
      } catch {
        /* A context string must be valid, identity-owned JSON. */
      }
    }
    if (
      (v.shortcode === identity.objectId || v.code === identity.objectId) &&
      (v.display_url ||
        v.video_url ||
        v.video_versions ||
        v.image_versions2 ||
        v.carousel_media ||
        v.edge_sidecar_to_children) &&
      (!post || Object.keys(v).length > Object.keys(post).length)
    )
      post = v;
    if (
      identity.objectType === "profile" &&
      typeof v.username === "string" &&
      v.username.toLowerCase() === identity.objectId.toLowerCase() &&
      (!profile || Object.keys(v).length > Object.keys(profile).length)
    )
      profile = v;
    if (
      [
        "VideoObject",
        "ImageObject",
        "SocialMediaPosting",
        "ProfilePage",
      ].includes(v["@type"])
    )
      structured.push(v);
    Object.values(v).forEach((x) => walk(x, depth + 1));
  }
  for (const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      walk(
        JSON.parse(
          m[1]
            .trim()
            .replace(/^window\._sharedData\s*=\s*/, "")
            .replace(/;$/, ""),
        ),
      );
    } catch {
      for (const object of serverJsObjects(m[1])) walk(object);
    }
  }
  post ??= imageEmbed(html, identity.objectId);
  const owned = structured.find((v) => {
    const u = v.url || v.mainEntityOfPage?.["@id"];
    try {
      return identifyInstagramUrl(String(u)).objectId === identity.objectId;
    } catch {
      return false;
    }
  });
  const description =
    text(post?.caption?.text) ||
    text(
      post?.edge_media_to_caption?.edges
        ?.map((e: Json) => e.node?.text || "")
        .join("\n"),
    ) ||
    text(profile?.biography) ||
    text(owned?.articleBody || owned?.description) ||
    text(meta["og:description"]);
  const title =
    text(owned?.headline || owned?.name || meta["og:title"]) ||
    description?.slice(0, 180) ||
    null;
  if (
    (!post && !profile && !owned) ||
    /^(?:instagram|log in|login|sign up)(?:\s*[•|–-].*)?$/i.test(
      title?.trim() || "",
    )
  )
    throw new Error(
      "Instagram public content unavailable: login, private, deleted or blocked content cannot be read anonymously.",
    );
  const owner = post?.owner || post?.user || profile || owned?.author || {};
  const assets: Asset[] = [];
  const warnings: string[] = [];
  const nodes: Json[] =
    post?.edge_sidecar_to_children?.edges?.map((e: Json) => e.node) ||
    post?.carousel_media ||
    (post
      ? [post]
      : owned && identity.objectType !== "profile"
        ? [
            {
              id: identity.objectId,
              video_url:
                owned["@type"] === "VideoObject" ? owned.contentUrl : null,
              display_url:
                owned["@type"] === "ImageObject"
                  ? owned.contentUrl || owned.url
                  : owned.image?.url || owned.image,
            },
          ]
        : []);
  nodes.slice(0, 100).forEach((node, i) => {
    const video =
      node?.is_video === true ||
      node?.media_type === 2 ||
      node?.video_url ||
      node?.video_versions?.length;
    const url = mediaUrl(
      video
        ? node.video_url || node.video_versions?.[0]?.url
        : node?.display_url || node?.image_versions2?.candidates?.[0]?.url,
    );
    if (!url) {
      warnings.push(`Slide ${i + 1}: original source unavailable or unsafe.`);
      if (!video || !(node.id || node.pk)) return;
    }
    const sourceId = String(
      node.id || node.pk || `${identity.objectId}:${i + 1}`,
    );
    assets.push({
      id: sourceId,
      source: { id: sourceId, owner: "root" },
      kind: video ? "video" : "image",
      position: i + 1,
      duration: number(node.video_duration),
      url,
      width: number(node.dimensions?.width ?? node.original_width),
      height: number(node.dimensions?.height ?? node.original_height),
      alt: text(node.accessibility_caption),
      mime: video ? "video/mp4" : null,
      actions: video ? ["download"] : ["preview", "download"],
    });
  });
  if (nodes.length > 100) warnings.push("Carousel truncated at 100 slides.");
  const transcript: Extraction["transcript"] = {
    state: assets.some((a) => a.kind === "video")
      ? "unavailable"
      : "not_applicable",
    reason: "No owned public transcript exposed.",
    language: null,
    label: null,
    autogenerated: null,
    text: null,
    segments: [],
  };
  for (const asset of assets.filter((a) => a.kind === "video")) {
    const track = structured.find(
      (s) => text(s.transcript) && mediaUrl(s.contentUrl) === asset.url,
    );
    if (track)
      asset.captions = {
        ...transcript,
        state: "available",
        reason: null,
        label: "instagram_public_page",
        text: text(track.transcript),
      };
  }
  const videos = assets.filter((a) => a.kind === "video");
  if (videos.length === 1 && videos[0].captions)
    Object.assign(transcript, videos[0].captions);
  const when =
    post?.taken_at_timestamp ??
    post?.taken_at ??
    owned?.uploadDate ??
    owned?.datePublished;
  const date = when
    ? new Date(typeof when === "number" ? when * 1000 : when)
    : null;
  const external = [
    ...(description?.match(/https?:\/\/[^\s<>"']+/g) || []),
    profile?.external_url,
  ]
    .map(link)
    .filter((x): x is string => Boolean(x));
  const raw = evidence({
    post,
    profile,
    structured: structured.slice(0, 100),
    metadata: meta,
  });
  return extractionSchema.parse({
    schemaVersion: "1",
    id: randomUUID(),
    extractedAt: new Date().toISOString(),
    submittedUrl: input,
    canonicalUrl: identity.canonicalUrl,
    platform: "instagram",
    objectId: identity.objectId,
    identity: {
      objectType: identity.objectType,
      resolvedUrl: identity.canonicalUrl,
      selectedIndex: identity.selectedIndex,
    },
    kind:
      identity.objectType === "profile"
        ? "profile"
        : identity.objectType === "reel"
          ? "short"
          : "post",
    title,
    titleOrigin:
      meta["og:title"] || owned?.name
        ? "provider"
        : title
          ? "derived"
          : "unavailable",
    description,
    author: {
      name: text(owner.full_name || owner.name || owner.username),
      channelId: null,
      handle: text(owner.username),
      providerId: owner.id ? String(owner.id) : null,
      followers: number(
        profile?.edge_followed_by?.count ?? profile?.follower_count,
      ),
      url:
        owner.username && /^[\w.]{1,30}$/.test(owner.username)
          ? `https://www.instagram.com/${owner.username}/`
          : link(owner.url),
    },
    publishedAt:
      date && Number.isFinite(date.getTime()) ? date.toISOString() : null,
    publishedText: null,
    duration: videos.length === 1 ? (videos[0].duration ?? null) : null,
    counts: {
      views: number(post?.video_view_count ?? post?.play_count),
      likes: number(
        post?.edge_media_preview_like?.count ??
          post?.edge_liked_by?.count ??
          post?.like_count,
      ),
      comments: number(
        post?.comment_count ??
          post?.edge_media_to_comment?.count ??
          post?.edge_media_to_parent_comment?.count,
      ),
      approximate: false,
    },
    assets,
    transcript,
    chapters: [],
    relations: [...new Set(external)]
      .slice(0, 100)
      .map((url) => ({ url, kind: "linked_page", title: null })),
    providerData: raw,
    diagnostics: {
      extractorVersion: "instagram-1",
      sources: ["public_page"],
      warnings: [
        ...warnings,
        "Anonymous public extraction may omit media or statistics. Comments are not collected.",
      ],
      partialFailures: [],
      fieldAvailability: {
        media: warnings.length ? "partial" : "public sources",
        providerEvidence: raw.truncated ? "truncated" : "bounded",
      },
    },
  });
}
/** The logged-out query also includes unrelated author timeline posts: never walk them. */
export function parseInstagramQuery(value: unknown, input: string): Extraction {
  const identity = identifyInstagramUrl(input);
  const root = (value as Json)?.data?.xig_polaris_media;
  const post = root?.if_not_gated_logged_out;
  if (
    !["post", "reel"].includes(identity.objectType) ||
    root?.code !== identity.objectId ||
    post?.code !== identity.objectId ||
    !post?.pk ||
    String(root.pk) !== String(post.pk)
  )
    throw new Error(
      "Instagram logged-out post unavailable or identity mismatch.",
    );
  const media = {
    code: post.code,
    id: String(post.pk),
    caption: { text: post.caption?.text },
    user: {
      username: post.user?.username,
      full_name: post.user?.full_name,
      id: post.user?.pk,
    },
    taken_at: post.taken_at,
    like_count: post.like_count,
    comment_count: post.comment_count,
    media_type: post.media_type,
    original_width: post.original_width,
    original_height: post.original_height,
    display_url: post.display_uri,
    image_versions2: post.image_versions2,
    video_versions: post.video_versions,
    accessibility_caption: post.accessibility_caption,
  };
  const html =
    '<script type="application/json">' +
    JSON.stringify(media).replace(/</g, "\\u003c") +
    "</script>";
  const result = parseInstagramPage(html, input);
  if (!result.assets.some((asset) => asset.url))
    throw new Error("Instagram logged-out media unavailable.");
  result.diagnostics.sources = ["public_logged_out_query"];
  return result;
}

export async function extractInstagram(
  input: { url: string; debug?: boolean },
  options: { signal?: AbortSignal } = {},
): Promise<Extraction> {
  let identity = identifyInstagramUrl(input.url);
  const failures: string[] = [];
  let result: Extraction | undefined;
  for (const embed of [false, true]) {
    if (embed && !["post", "reel"].includes(identity.objectType)) break;
    try {
      const url = new URL(identity.canonicalUrl);
      if (embed) {
        url.pathname += "embed/captioned/";
        url.search = "";
      }
      const page = await safeFetch(url.href, { signal: options.signal });
      const resolved = embed ? identity : identifyInstagramUrl(page.url);
      if (identity.objectType === "share") identity = resolved;
      const parsed = parseInstagramPage(
        page.bytes.toString("utf8"),
        identity.canonicalUrl,
      );
      parsed.diagnostics.sources = [embed ? "public_embed" : "public_page"];
      if (!result || parsed.assets.length > result.assets.length)
        result = parsed;
    } catch {
      options.signal?.throwIfAborted();
      failures.push(
        embed ? "Public embed unavailable." : "Public page unavailable.",
      );
    }
  }
  if (
    (!result || !result.assets.some((a) => a.url)) &&
    ["post", "reel"].includes(identity.objectType)
  ) {
    try {
      let mediaId = 0n;
      for (const character of identity.objectId) {
        mediaId =
          mediaId * 64n +
          BigInt(
            "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_".indexOf(
              character,
            ),
          );
      }
      const response = await safeFetch(
        "https://www.instagram.com/api/graphql",
        {
          signal: options.signal,
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            "X-IG-App-ID": "936619743392459",
            "X-FB-Friendly-Name":
              "PolarisLoggedOutDesktopWWWPostRootContentQuery",
          },
          body: new URLSearchParams({
            variables: JSON.stringify({ media_id: String(mediaId) }),
            doc_id: "27130156389949648",
            server_timestamps: "true",
          }).toString(),
        },
      );
      result = parseInstagramQuery(
        JSON.parse(response.bytes.toString("utf8")),
        identity.canonicalUrl,
      );
    } catch {
      options.signal?.throwIfAborted();
      failures.push("Public logged-out query unavailable.");
    }
  }
  if (!result)
    throw new Error(
      "Instagram public content unavailable: login, private, deleted or blocked content cannot be read anonymously.",
    );
  result.submittedUrl = input.url;
  result.diagnostics.partialFailures.push(...failures);
  return result;
}
export async function safeImageFetch(
  url: string,
  options: { signal?: AbortSignal; maxBytes?: number } = {},
) {
  const response = await safeFetch(url, {
    ...options,
    kind: "media",
    maxBytes: Math.min(options.maxBytes ?? 20 * 1024 * 1024, 20 * 1024 * 1024),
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
      heif: "image/avif",
      avif: "image/avif",
    } as Record<string, string>
  )[metadata.format || ""];
  if (!mime || mime !== response.mime)
    throw new Error("Image signature does not match its MIME type.");
  return {
    bytes: response.bytes,
    mime,
    width: metadata.width ?? null,
    height: metadata.height ?? null,
  };
}
