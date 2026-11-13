import { randomUUID } from "node:crypto";
import type { Asset, Extraction } from "@extractor/contracts";

type Row = Record<string, unknown>;
const obj = (v: unknown): Row =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {};
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown, max = 20000): string | null =>
  typeof v === "string" ? v.slice(0, max) : null;
const number = (v: unknown): number | null => {
  const value =
    typeof v === "string" && /^[0-9]+(?:\.[0-9]+)?$/.test(v) ? Number(v) : v;
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : null;
};
const key = (v: unknown): string | null =>
  typeof v === "string" || typeof v === "number"
    ? String(v).slice(0, 512)
    : null;
function publicLink(value: unknown): URL | null {
  try {
    const url = new URL(String(value));
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.port ||
      !url.hostname.includes(".") ||
      url.hostname.endsWith(".local") ||
      url.hostname.endsWith(".localhost") ||
      /^[\d.]+$/.test(url.hostname) ||
      url.hostname.includes(":")
    )
      return null;
    return url;
  } catch {
    return null;
  }
}
export function embeddedThreadsNodes(html: string) {
  const nodes: Row[] = [];
  let visited = 0;
  let truncated = false;
  const walk = (v: unknown, depth = 0) => {
    if (!v || typeof v !== "object") return;
    if (depth > 35 || ++visited > 50000) {
      truncated = true;
      return;
    }
    if (!Array.isArray(v)) nodes.push(obj(v));
    for (const child of Object.values(v)) walk(child, depth + 1);
  };
  for (const match of html.matchAll(
    /<script\b[^>]{0,4096}>([\s\S]*?)<\/script>/gi,
  )) {
    try {
      walk(JSON.parse(match[1]));
    } catch {
      /* Never execute scripts. */
    }
  }
  return { nodes, visited, truncated };
}

export function hasThreadsStructuredContent(
  html: string,
  id: string,
  kind: string,
) {
  return embeddedThreadsNodes(html).nodes.some(
    (n) =>
      (kind === "profile" &&
        n.username === id &&
        (n.biography !== undefined || n.full_name !== undefined)) ||
      (n.code === id &&
        n.user &&
        (n.caption ||
          n.text_post_app_info ||
          n.carousel_media ||
          n.image_versions2 ||
          n.video_versions)) ||
      (["SocialMediaPosting", "VideoObject", "Article"].includes(
        String(n["@type"]),
      ) &&
        (n.articleBody || n.description || n.headline || n.name)),
  );
}

export function structuredThreads(
  html: string,
  base: Extraction,
  validate: (v: string, kind: "image" | "video" | "audio") => URL,
): Extraction {
  const {
    nodes,
    visited,
    truncated: traversalTruncated,
  } = embeddedThreadsNodes(html);
  const postsById = new Map<string, Row>();
  for (const n of nodes)
    if (n.code && n.user) {
      for (const id of [key(n.id), key(n.pk)])
        if (
          id &&
          Object.keys(n).length > Object.keys(postsById.get(id) ?? {}).length
        )
          postsById.set(id, n);
    }
  const hydrate = (n: Row): Row =>
    n.code ? n : (postsById.get(key(n.id) ?? key(n.pk) ?? "") ?? n);
  const roots = nodes.filter(
    (n) =>
      n.code === base.objectId &&
      n.user &&
      (n.caption ||
        n.text_post_app_info ||
        n.carousel_media ||
        n.image_versions2 ||
        n.video_versions),
  );
  const root = roots.sort(
    (a, b) => Object.keys(b).length - Object.keys(a).length,
  )[0];
  const profile =
    base.kind === "profile"
      ? nodes
          .filter((n) => n.username === base.author.handle)
          .sort((a, b) => Object.keys(b).length - Object.keys(a).length)[0]
      : undefined;
  const result = structuredClone(base);
  result.schemaVersion = "2";
  result.author.channelId = null;
  result.author.handle ??=
    new URL(base.canonicalUrl).pathname.match(/^\/@([^/]+)/)?.[1] ?? null;
  result.context = [];
  const items: NonNullable<Extraction["context"]> = [];
  let truncated = traversalTruncated;
  let observedConnection = false;
  const timestamp = (value: unknown) => {
    if (typeof value !== "string" && typeof value !== "number") return null;
    const date = new Date(typeof value === "number" ? value * 1000 : value);
    return Number.isFinite(date.getTime()) ? date.toISOString() : null;
  };
  const body = (n: Row) => {
    if (
      typeof obj(n.caption).text === "string" &&
      String(obj(n.caption).text).length > 20000
    )
      truncated = true;
    const caption = text(obj(n.caption).text);
    const extra = arr(obj(n.text_post_app_info).text_fragments)
      .map((p) => text(obj(p).plaintext) ?? text(obj(p).text))
      .filter(Boolean)
      .join("\n");
    if ((caption?.length ?? 0) + extra.length > 20000) truncated = true;
    return [caption, extra !== caption ? extra : null]
      .filter(Boolean)
      .join("\n\n")
      .slice(0, 20000);
  };
  const author = (n: Row) => text(obj(n.user).username, 30);
  const postUrl = (n: Row) =>
    typeof n.code === "string" &&
    /^[A-Za-z0-9_-]{5,30}$/.test(n.code) &&
    author(n) &&
    /^[A-Za-z0-9._]{1,30}$/.test(author(n)!)
      ? "https://www.threads.com/@" + author(n) + "/post/" + n.code
      : null;
  const captions = (n: Row): Asset["captions"] => {
    const data = obj(n.transcription_data);
    const rawSegments = arr(data.segments).slice(0, 1000);
    const segments = rawSegments.slice(0, 1000).flatMap((v) => {
      const p = obj(v),
        start = number(p.start_time ?? p.start),
        end = number(p.end_time ?? p.end),
        value = text(p.text, 2000);
      return value && start !== null && end !== null && end > start
        ? [{ start, duration: end - start, text: value }]
        : [];
    });
    const value =
      text(data.text)?.trim() ||
      text(data.transcript)?.trim() ||
      rawSegments
        .map((p) => text(obj(p).text, 2000))
        .filter(Boolean)
        .join(" ")
        .slice(0, 20000) ||
      null;
    const allTimed =
      segments.length ===
      rawSegments.filter((p) => text(obj(p).text)?.trim()).length;
    return value
      ? {
          state: "available",
          reason:
            allTimed && segments.length
              ? null
              : "Public transcript text has no complete valid timing.",
          language: text(data.language, 20),
          label: "Threads public captions",
          autogenerated: null,
          text: value,
          segments: allTimed ? segments : [],
        }
      : undefined;
  };
  const assets = (post: Row, owner: "root" | "related") => {
    const owned: Asset[] = [];
    const postId = key(post.code) ?? key(post.pk) ?? key(post.id);
    if (!postId) return owned;
    const media = Array.isArray(post.carousel_media)
      ? arr(post.carousel_media)
      : [post];
    if (media.length > 50) truncated = true;
    const add = (
      n: Row,
      kind: "image" | "video" | "audio" | "audio",
      url: unknown,
      position: number,
    ) => {
      if (
        typeof url !== "string" ||
        owned.length >= 50 ||
        result.assets.length + owned.length >= 150
      ) {
        truncated = true;
        return;
      }
      try {
        const checked = validate(url, kind).href;
        owned.push({
          id: randomUUID(),
          kind,
          source: {
            id: postId + ":" + position,
            owner,
            postId,
            mediaId: key(n.pk ?? n.id),
          },
          position,
          url: checked,
          width: number(n.original_width),
          height: number(n.original_height),
          duration: number(n.video_duration ?? n.duration),
          alt: text(n.accessibility_caption, 2000),
          mime: null,
          actions: kind === "image" ? ["preview", "download"] : ["download"],
          captions: kind === "image" ? undefined : captions(n),
        });
      } catch {
        /* Unsafe source is not actionable. */
      }
    };
    media.slice(0, 50).forEach((v, i) => {
      const n = obj(v),
        video = obj(arr(n.video_versions)[0]).url ?? n.video_url;
      const image =
        obj(arr(obj(n.image_versions2).candidates)[0]).url ?? n.display_url;
      if (video) {
        add(n, "video", video, i);
        const original = owned.at(-1);
        if (
          original?.kind === "video" &&
          typeof image === "string" &&
          owned.length < 50 &&
          result.assets.length + owned.length < 150
        ) {
          try {
            const url = validate(image, "image").href,
              id = randomUUID();
            original.thumbnailId = id;
            owned.push({
              id,
              kind: "thumbnail",
              position: i,
              source: {
                id: postId + ":" + i + ":thumbnail",
                owner,
                postId,
                mediaId: key(n.pk ?? n.id),
              },
              url,
              width: number(n.original_width),
              height: number(n.original_height),
              alt: "Video preview",
              duration: null,
              mime: null,
              actions: ["preview", "download"],
            });
          } catch {
            /* A missing/unsafe thumbnail does not discard the video. */
          }
        }
      } else if (image) add(n, "image", image, i);
    });
    const audio = obj(post.audio);
    if (audio.audio_src || audio.url)
      add(audio, "audio", audio.audio_src ?? audio.url, media.length);
    const speech = owned.filter(
      (a) => a.kind === "video" || a.kind === "audio",
    );
    // Post-level captions are safe only with a single owned speech source.
    if (speech.length === 1 && !speech[0].captions)
      speech[0].captions = captions(post);
    return owned;
  };
  const addContext = (
    n: Row,
    kind: NonNullable<Extraction["context"]>[number]["kind"],
    parentId: string | null,
    target = items,
    ownerPostId: string | null = null,
    position?: { threadIndex: number; positionInThread: number },
  ) => {
    const id = key(n.code) ?? key(n.pk) ?? key(n.id);
    if (!id || id === base.objectId || target.some((p) => p.id === id)) return;
    if (target.length >= 50) {
      truncated = true;
      return;
    }
    const media = assets(n, "related");
    result.assets.push(...media);
    const itemBody = body(n);
    if (itemBody.length > 4000) truncated = true;
    target.push({
      id,
      kind:
        kind === "reply" && author(n) === author(root ?? {})
          ? "continuation"
          : kind,
      parentId,
      ownerPostId,
      url: postUrl(n),
      text: itemBody.slice(0, 4000),
      author: author(n),
      assetIds: media.map((a) => a.id),
      providerId: key(n.pk ?? n.id),
      authorName: text(obj(n.user).full_name, 512),
      authorId: key(obj(n.user).pk ?? obj(n.user).id),
      authorUrl: author(n) ? "https://www.threads.com/@" + author(n) : null,
      publishedAt: timestamp(n.taken_at),
      language: text(
        n.detected_language ?? n.original_lang_for_translations,
        30,
      ),
      duration: number(n.video_duration),
      likes: number(n.like_count),
      reportedReplyCount: number(obj(n.text_post_app_info).direct_reply_count),
      reposts: number(obj(n.text_post_app_info).repost_count),
      quotes: number(obj(n.text_post_app_info).quote_count),
      views: number(obj(n.text_post_app_info).impression_count),
      replyToAuthor: text(
        obj(obj(n.text_post_app_info).reply_to_author).username,
        30,
      ),
      relationshipEvidence: "Observed in root-connected public connection",
      transcript: captions(n),
      ...position,
    });
    if (target === items)
      target[target.length - 1].contextIds = relationsFor(n, id);
  };
  const relationsFor = (post: Row, ownerId: string): string[] => {
    const ids: string[] = [];
    const info = obj(post.text_post_app_info),
      share = obj(info.share_info);
    for (const [kind, value] of [
      ["quoted_post", share.quoted_post ?? share.quoted_attachment_post],
      ["reposted_post", share.reposted_post],
    ] as const) {
      const quoted = obj(value),
        id = key(quoted.code) ?? key(quoted.pk) ?? key(quoted.id);
      if (!id || id === base.objectId) continue;
      addContext(quoted, kind, null, result.context, ownerId);
      if (result.context!.some((item) => item.id === id)) ids.push(id);
    }
    const link = obj(
      info.link_preview_attachment ?? info.link_preview_response,
    );
    const urls = [
      link.url,
      ...(body(post).match(/https?:\/\/[^\s<>"']+/g) ?? []),
    ];
    for (const value of [...new Set(urls)].slice(0, 20)) {
      try {
        const u = publicLink(String(value).replace(/[),.!]+$/, ""));
        if (!u) continue;
        const existing = result.context!.find(
          (item) => item.kind === "linked_page" && item.url === u.href,
        );
        if (existing) {
          ids.push(existing.id);
          continue;
        }
        if (result.context!.length >= 50) {
          truncated = true;
          break;
        }
        const id = "link:" + result.context!.length;
        result.context!.push({
          id,
          kind: "linked_page",
          url: u.href,
          parentId: null,
          ownerPostId: ownerId,
          text: u.href === link.url ? text(link.title, 2000) : null,
          description:
            u.href === link.url
              ? text(link.summary ?? link.description, 4000)
              : null,
          author: null,
          assetIds: [],
        });
        ids.push(id);
      } catch {
        /* Invalid external links are not fetched. */
      }
    }
    return ids;
  };
  if (root) {
    result.assets = [];
    result.assets = assets(root, "root");
    result.description = body(root);
    result.title = result.description.slice(0, 120) || null;
    result.titleOrigin = result.title ? "derived" : "unavailable";
    result.author = {
      name: text(obj(root.user).full_name),
      handle: author(root),
      providerId: key(obj(root.user).pk ?? obj(root.user).id),
      channelId: null,
      url: author(root) ? "https://www.threads.com/@" + author(root) : null,
    };
    result.publishedAt = timestamp(root.taken_at);
    result.postTranscript = captions(root);
    const unassigned = text(root.seo_transcript_for_related_post);
    if (unassigned)
      result.unassignedTranscript = {
        text: unassigned,
        source: "seo_transcript_for_related_post",
        reason:
          "Provider did not establish root asset ownership; not assigned to media.",
      };
    result.language = text(
      root.detected_language ?? root.original_lang_for_translations,
      30,
    );
    const info = obj(root.text_post_app_info);
    result.providerId = key(root.pk ?? root.id);
    result.isReply = typeof info.is_reply === "boolean" ? info.is_reply : null;
    result.replyToAuthor = text(obj(info.reply_to_author).username, 30);
    result.counts = {
      views: number(info.impression_count),
      likes: number(root.like_count),
      comments: number(info.direct_reply_count),
      reposts: number(info.repost_count),
      quotes: number(info.quote_count),
      approximate: false,
    };
    result.duration = number(root.video_duration);
    relationsFor(root, base.objectId);
    const rootId = key(root.pk ?? root.id)?.split("_")[0];
    for (const n of nodes) {
      if (rootId && key(n.id ?? n.pk)?.split("_")[0] === rootId) {
        const data = obj(n.text_post_app_info);
        const containing = arr(
          obj(obj(data.containing_thread).posts).edges,
        ).map((e) => hydrate(obj(obj(e).node)));
        const rootPosition = containing.findIndex(
          (post) => post.code === base.objectId,
        );
        if (rootPosition >= 0) {
          observedConnection = true;
          containing.forEach((post, index) =>
            addContext(
              post,
              index < rootPosition ? "parent" : "context",
              null,
              items,
              null,
              { threadIndex: 0, positionInThread: index },
            ),
          );
        }
        for (const [kind, value] of [
          ["continuation", obj(data.self_thread).posts],
          ["reply", data.direct_replies],
          ["pinned", data.pinned_replies],
        ] as const) {
          const connection = obj(value);
          if (Array.isArray(connection.edges)) observedConnection = true;
          if (
            obj(connection.page_info).has_next_page !== false &&
            arr(connection.edges).length
          )
            truncated = true;
          for (const [threadIndex, edge] of arr(connection.edges).entries()) {
            const node = obj(obj(edge).node);
            // Current Threads connections contain a thread view, then posts.edges.
            // Older connections contain a post directly. Only traverse connections
            // attached to this exact root, never recommendation threads.
            const posts = obj(node.posts);
            if (Array.isArray(posts.edges)) {
              if (obj(posts.page_info).has_next_page === true) truncated = true;
              for (const [position, entry] of arr(posts.edges).entries()) {
                const post = hydrate(obj(obj(entry).node));
                addContext(
                  hydrate(obj(post.post ?? post)),
                  kind,
                  position === 0 ? base.objectId : null,
                  items,
                  null,
                  { threadIndex, positionInThread: position },
                );
              }
            } else
              addContext(
                hydrate(obj(node.post ?? node)),
                kind,
                base.objectId,
                items,
                null,
                { threadIndex, positionInThread: 0 },
              );
          }
        }
      }
      const edges = arr(n.edges);
      if (
        !edges.some((e) =>
          arr(obj(obj(e).node).thread_items).some(
            (v) => obj(obj(v).post).code === base.objectId,
          ),
        )
      )
        continue;
      observedConnection = true;
      if (obj(n.page_info).has_next_page !== false) truncated = true;
      for (const [threadIndex, edge] of edges.entries()) {
        const thread = arr(obj(obj(edge).node).thread_items).map((v) =>
          obj(obj(v).post),
        );
        const rootIndex = thread.findIndex((v) => v.code === base.objectId);
        thread.forEach((post, i) =>
          addContext(
            post,
            rootIndex >= 0 && i < rootIndex ? "parent" : "context",
            i > 0 && thread[i - 1].code === base.objectId
              ? base.objectId
              : null,
            items,
            null,
            { threadIndex, positionInThread: i },
          ),
        );
      }
    }
    result.diagnostics.sources.push("embedded_public_json");
    result.diagnostics.warnings = [];
  } else if (profile) {
    result.description = text(profile.biography);
    result.title = text(profile.full_name) ?? text(profile.username);
    result.titleOrigin = "provider";
    result.author.name = text(profile.full_name);
    result.author.providerId = key(profile.pk ?? profile.id);
    result.providerId = result.author.providerId;
    result.author.followers = number(profile.follower_count);
    result.assets = [];
    const avatar =
      text(profile.profile_pic_url_hd) ??
      text(obj(profile.hd_profile_pic_url_info).url) ??
      text(profile.profile_pic_url) ??
      base.assets.find((a) => a.kind === "thumbnail")?.url;
    if (avatar) {
      try {
        result.assets.push({
          id: randomUUID(),
          kind: "thumbnail",
          source: {
            id: base.objectId + ":profile",
            owner: "root",
            postId: base.objectId,
          },
          position: 0,
          url: validate(avatar, "image").href,
          width: null,
          height: null,
          duration: null,
          alt: "Profile picture",
          mime: null,
          actions: ["preview", "download"],
        });
        result.diagnostics.fieldAvailability.originalMedia = "profile_picture";
      } catch {
        /* Invalid avatar is omitted. */
      }
    }
    for (const link of arr(profile.bio_links).slice(0, 20)) {
      const n = obj(link);
      try {
        const u = publicLink(n.url);
        if (u)
          result.context.push({
            id: "bio:" + result.context.length,
            kind: "linked_page",
            url: u.href,
            parentId: null,
            text: text(n.title),
            author: null,
            assetIds: [],
          });
      } catch {
        /* Invalid link. */
      }
    }
  } else {
    const candidates = nodes.filter((n) =>
      ["SocialMediaPosting", "VideoObject", "Article"].includes(
        String(n["@type"]),
      ),
    );
    const structured = candidates.find((n) => {
      const identity =
        text(n.url) ?? text(n["@id"]) ?? text(obj(n.mainEntityOfPage)["@id"]);
      if (!identity) return candidates.length === 1;
      try {
        const u = new URL(identity);
        return (
          [
            "threads.com",
            "www.threads.com",
            "threads.net",
            "www.threads.net",
          ].includes(u.hostname) &&
          u.pathname.replace(/\/embed\/?$/, "").replace(/\/$/, "") ===
            new URL(base.canonicalUrl).pathname
        );
      } catch {
        return false;
      }
    });
    if (structured) {
      result.description =
        text(structured.articleBody) ??
        text(structured.description) ??
        result.description;
      result.title =
        text(structured.headline, 180) ??
        text(structured.name, 180) ??
        result.title;
      result.titleOrigin = result.title ? "provider" : "unavailable";
      result.publishedAt = timestamp(
        structured.datePublished ?? structured.uploadDate,
      );
      result.author.name =
        text(obj(structured.author).name, 512) ?? result.author.name;
      const video = text(structured.contentUrl);
      if (video && result.kind === "post") {
        const fallback = assets(
          { code: base.objectId, video_url: video },
          "root",
        );
        if (fallback.length) result.assets = fallback;
      }
      const value = text(structured.transcript);
      if (value)
        result.postTranscript = {
          state: "available",
          reason:
            "Post-scoped JSON-LD text; no timing or asset ownership established.",
          text: value,
          language: null,
          label: "Threads public JSON-LD transcript",
          autogenerated: null,
          segments: [],
        };
      result.diagnostics.sources.push("public_json_ld");
    }
  }
  result.conversation = {
    scope: "public_snapshot",
    state:
      base.kind !== "post"
        ? "not_applicable"
        : items.length || observedConnection
          ? "partial"
          : "unavailable",
    reason:
      "A snapshot of publicly visible replies and thread context. More replies may exist.",
    capturedCount: items.length,
    reportedReplyCount: result.counts.comments,
    truncated,
    items,
  };
  result.diagnostics.fieldAvailability.conversationContext =
    result.conversation.state;
  result.diagnostics.fieldAvailability.originalMedia = root
    ? "embedded_public_json"
    : result.diagnostics.fieldAvailability.originalMedia;
  if (!root && !profile)
    result.diagnostics.warnings.push(
      "Structured root identity was not exposed; metadata/embed fallback only.",
    );
  if (truncated)
    result.diagnostics.warnings.push(
      "Capture limits reached; context/media may be truncated.",
    );
  result.providerData = {
    capture: {
      structuredRoot: !!root,
      structuredProfile: !!profile,
      visitedNodes: Math.min(visited, 50000),
      truncated,
    },
  };
  return result;
}
