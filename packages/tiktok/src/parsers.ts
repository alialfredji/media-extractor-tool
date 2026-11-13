// Provider data is untrusted; traversal and exports have independent bounds.
export type Json = Record<string, any>;
export const text = (v: unknown): string | null =>
  typeof v === "string" && v.length ? v : null;
export function number(v: unknown): number | null {
  return (typeof v === "number" ||
    (typeof v === "string" && v.trim() !== "")) &&
    Number.isFinite(Number(v)) &&
    Number(v) >= 0
    ? Number(v)
    : null;
}
export function findItem(html: string, id: string): Json | null {
  const queue: unknown[] = [];
  for (const m of html.matchAll(
    /<script\b[^>]*\bid=["'](?:__UNIVERSAL_DATA_FOR_REHYDRATION__|SIGI_STATE|__NEXT_DATA__|__FRONTITY_CONNECT_STATE__)["'][^>]*>([\s\S]*?)<\/script>/g,
  )) {
    try {
      queue.push(JSON.parse(m[1]));
    } catch {
      /* Try next state. */
    }
  }
  for (let i = 0; i < queue.length && i < 30_000; i++) {
    const v = queue[i] as Json;
    if (!v || typeof v !== "object") continue;
    if (
      String(v.id) === id &&
      (v.video || v.imagePost) &&
      (v.desc !== undefined || v.author)
    )
      return v;
    if (String(v.itemInfos?.id) === id) {
      const info = v.itemInfos;
      return {
        ...info,
        desc: info.text,
        author: { ...v.authorInfos, nickname: v.authorInfos?.nickName },
        music: v.musicInfos,
        stats: info,
        video: {
          ...info.video,
          playAddr: info.video?.urls?.[0],
          cover: info.covers?.[0],
        },
        imagePost: v.imagePostInfo
          ? { images: v.imagePostInfo.displayImages ?? [] }
          : null,
      };
    }
    for (const child of Object.values(v))
      if (child && typeof child === "object" && queue.length < 30_000)
        queue.push(child);
  }
  return null;
}
export function mediaUrl(v: any): string | null {
  return text(
    typeof v === "string" ? v : (v?.urlList?.[0] ?? v?.UrlList?.[0] ?? v?.url),
  );
}
export function parseVtt(source: string) {
  const time = (s: string) =>
    s
      .replace(",", ".")
      .split(":")
      .reduce((n, part) => n * 60 + Number(part), 0);
  const segments = [
    ...source.matchAll(
      /(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3})\s+-->\s+(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3})[^\n]*\n([\s\S]*?)(?=\n\s*\n|$)/g,
    ),
  ]
    .map((m) => ({
      start: time(m[1]),
      duration: time(m[2]) - time(m[1]),
      text: m[3]
        .replace(/<[^>]*>/g, "")
        .replace(/\s+/g, " ")
        .trim(),
    }))
    .filter((s) => s.text);
  if (
    !segments.length ||
    segments.length > 20_000 ||
    segments.some((s) => !Number.isFinite(s.duration) || s.duration < 0)
  )
    throw new Error("Unsupported or invalid timed captions.");
  return segments;
}
export function providerExport(value: unknown) {
  let omitted = false;
  const clean = (v: any, depth: number): any => {
    if (depth > 8) {
      omitted = true;
      return "[depth limit]";
    }
    if (typeof v === "string") {
      if (v.length > 4000) omitted = true;
      return v
        .slice(0, 4000)
        .replace(/https?:\/\/[^\s"<>]+/gi, "[URL omitted]");
    }
    if (!v || typeof v !== "object") return v;
    if (Array.isArray(v)) {
      if (v.length > 100) omitted = true;
      return v.slice(0, 100).map((x) => clean(x, depth + 1));
    }
    const entries = Object.entries(v);
    if (entries.length > 100) omitted = true;
    return Object.fromEntries(
      entries
        .slice(0, 100)
        .filter(([k]) => {
          if (
            /url|addr|token|cookie|session|secret|password|authorization|csrf|secuid|signature|header/i.test(
              k,
            )
          ) {
            omitted = true;
            return false;
          }
          return true;
        })
        .map(([k, x]) => [k, clean(x, depth + 1)]),
    );
  };
  const data = clean(value, 0);
  if (Buffer.byteLength(JSON.stringify(data)) > 256_000)
    return {
      data: null,
      omissions: true,
      reason: "Provider export exceeded 256 KB.",
    };
  return { data, omissions: omitted };
}
