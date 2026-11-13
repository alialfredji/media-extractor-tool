import { parse, type DefaultTreeAdapterTypes as T } from "parse5";
type Node = T.Node;
const children = (n: Node): Node[] => ("childNodes" in n ? n.childNodes : []);
const attr = (n: Node, key: string) =>
  "attrs" in n ? n.attrs.find((a) => a.name === key)?.value : undefined;
const has = (n: Node, name: string) =>
  (attr(n, "class") ?? "").split(/\s+/).includes(name);
const tag = (n: Node) => ("tagName" in n ? n.tagName : "");
function insideContext(node: Node) {
  let parent = "parentNode" in node ? node.parentNode : null;
  for (let depth = 0; parent && depth < 100; depth++) {
    if (has(parent, "QuotePostContainer") || has(parent, "ParentPostContainer"))
      return true;
    parent = "parentNode" in parent ? parent.parentNode : null;
  }
  return false;
}
function descendants(root: Node, skipContext = false) {
  const found: Node[] = [];
  const queue: [Node, number][] = [[root, 0]];
  while (queue.length && found.length < 20000) {
    const [node, depth] = queue.pop()!;
    if (depth > 100) continue;
    if (
      skipContext &&
      node !== root &&
      ["QuotePostContainer", "ParentPostContainer"].some((c) => has(node, c))
    )
      continue;
    found.push(node);
    queue.push(
      ...children(node)
        .map((n) => [n, depth + 1] as [Node, number])
        .reverse(),
    );
  }
  return found;
}
function content(node: Node): string {
  return descendants(node)
    .filter((n) => n.nodeName === "#text" || tag(n) === "br")
    .map((n) => (n.nodeName === "#text" && "value" in n ? n.value : "\n"))
    .join("")
    .trim()
    .slice(0, 20000);
}
export function parsePublicEmbed(
  html: string,
  validate: (url: string, kind: "image" | "video" | "audio") => URL,
) {
  const nodes = descendants(parse(html));
  const candidates = nodes.filter(
    (n) => has(n, "BodyContainerNoThreadLine") && !insideContext(n),
  );
  const body = candidates.length === 1 ? candidates[0] : undefined;
  const direct = body ? descendants(body, true) : [];
  const bodyText = direct.find((n) => has(n, "BodyTextContainer"));
  const authorNode = nodes.find(
    (n) => has(n, "AuthorIdentity") && !insideContext(n),
  );
  const authorLink = authorNode
    ? descendants(authorNode).find(
        (n) => tag(n) === "a" && /\/@/.test(attr(n, "href") ?? ""),
      )
    : undefined;
  const rootLink = nodes.find(
    (n) =>
      tag(n) === "a" &&
      !insideContext(n) &&
      /\/post\//.test(attr(n, "href") ?? ""),
  );
  const media: Array<{
    kind: "image" | "video" | "audio" | "audio";
    url: string;
    position: number;
  }> = [];
  const region = direct.find(
    (n) => has(n, "MediaScrollContainer") || has(n, "SoloMediaContainer"),
  );
  if (region) {
    const seen = new Set<string>();
    for (const node of descendants(region, true)) {
      const t = tag(node);
      if (!["img", "video", "audio"].includes(t)) continue;
      if (
        t === "img" &&
        "parentNode" in node &&
        node.parentNode &&
        ["video", "audio"].includes(tag(node.parentNode))
      )
        continue;
      const kind = t === "img" ? "image" : (t as "video" | "audio");
      const src =
        attr(node, "src") ??
        (kind !== "image"
          ? attr(children(node).find((n) => tag(n) === "source") ?? node, "src")
          : undefined);
      if (!src) continue;
      try {
        const url = validate(src, kind).href;
        if (!seen.has(kind + url) && media.length < 50) {
          seen.add(kind + url);
          media.push({ kind, url, position: media.length });
        }
      } catch {
        /* No unsafe sources. */
      }
    }
  }
  const values = direct.filter((n) => has(n, "ActionBarCount")).map(content);
  const count = (value?: string) => {
    const m = /^([\d,.]+)([KMB])?$/i.exec(value ?? "");
    return m
      ? Math.round(
          Number(m[1].replaceAll(",", "")) *
            ({ K: 1e3, M: 1e6, B: 1e9 }[
              m[2]?.toUpperCase() as "K" | "M" | "B"
            ] ?? 1),
        )
      : null;
  };
  return {
    media,
    text: bodyText ? content(bodyText) : null,
    authorHandle: authorLink ? content(authorLink) : null,
    canonicalUrl: rootLink ? (attr(rootLink, "href") ?? null) : null,
    publishedText: direct.find((n) => has(n, "PostDateContainer"))
      ? content(direct.find((n) => has(n, "PostDateContainer"))!)
      : null,
    counts: {
      likes: count(values[0]),
      comments: count(values[1]),
      reposts: count(values[2]),
      quotes: count(values[3]),
      approximate: values.some((v) => /[KMB]/i.test(v)),
    },
  };
}
