import { XMLParser, XMLValidator } from "fast-xml-parser";
import { randomUUID } from "node:crypto";
import type { Asset, Extraction } from "@extractor/contracts";
import { validateHost } from "./network";
export type Json = Record<string, any>;
export function text(value: any): string {
  return typeof value === "string"
    ? value
    : typeof value?.simpleText === "string"
      ? value.simpleText
      : Array.isArray(value?.runs)
        ? value.runs.map((r: any) => r.text ?? "").join("")
        : "";
}
export function number(value: any): number | null {
  const n = Number(value);
  return value !== undefined &&
    value !== null &&
    value !== "" &&
    Number.isFinite(n) &&
    n >= 0
    ? n
    : null;
}
export function count(value: any): number | null {
  const match = text(value)
    .replaceAll(",", "")
    .match(/(\d+(?:\.\d+)?)\s*([KMB])?/i);
  return match
    ? Math.round(
        Number(match[1]) *
          ({ K: 1e3, M: 1e6, B: 1e9 }[match[2]?.toUpperCase()] ?? 1),
      )
    : number(value);
}
export function walk(value: any, visit: (value: Json) => any): any {
  if (!value || typeof value !== "object") return null;
  const found = visit(value);
  if (found) return found;
  for (const child of Object.values(value)) {
    const found = walk(child, visit);
    if (found) return found;
  }
  return null;
}
export function inlineJson(html: string, name: string): Json | null {
  const markers = [
    `var ${name} =`,
    `window["${name}"] =`,
    `${name} =`,
    `"${name}":`,
  ];
  for (const marker of markers) {
    let from = 0;
    for (let attempt = 0; attempt < 10; attempt++) {
      const position = html.indexOf(marker, from);
      if (position < 0) break;
      from = position + marker.length;
      const tail = html.slice(from).trimStart();
      if (tail.startsWith("'")) {
        const end = tail.indexOf("';", 1);
        try {
          const encoded = tail
            .slice(1, end)
            .replace(/\\x([0-9a-f]{2})/gi, "\\u00$1")
            .replace(/\\'/g, "'")
            .replace(/"/g, '\\"');
          return JSON.parse(JSON.parse(`"${encoded}"`));
        } catch {
          /* Try plain object assignment. */
        }
      }
      const start = html.indexOf("{", from);
      if (start < 0) continue;
      let depth = 0,
        quoted = false,
        escaped = false;
      for (let i = start; i < html.length; i++) {
        const c = html[i];
        if (quoted) {
          if (escaped) escaped = false;
          else if (c === "\\") escaped = true;
          else if (c === '"') quoted = false;
        } else if (c === '"') quoted = true;
        else if (c === "{") depth++;
        else if (c === "}" && --depth === 0) {
          try {
            return JSON.parse(html.slice(start, i + 1));
          } catch {
            break;
          }
        }
      }
    }
  }
  return null;
}
export function chapters(description: string): Extraction["chapters"] {
  return description.split("\n").flatMap((line) => {
    const match = line.trim().match(/^((?:\d{1,3}:)?\d{1,2}:\d{2})\s+(.+)$/);
    if (!match) return [];
    const start = match[1]
      .split(":")
      .reduce((total, part) => total * 60 + Number(part), 0);
    return [{ start, title: match[2] }];
  });
}
export function image(
  thumbnails: any,
  kind: "image" | "thumbnail" = "thumbnail",
  alt: string | null = null,
): Asset | null {
  if (!Array.isArray(thumbnails)) return null;
  const candidates = thumbnails
    .filter((t) => {
      try {
        validateHost(t.url, "image");
        return true;
      } catch {
        return false;
      }
    })
    .sort(
      (a, b) =>
        (number(b.width) ?? 0) * (number(b.height) ?? number(b.width) ?? 0) -
        (number(a.width) ?? 0) * (number(a.height) ?? number(a.width) ?? 0),
    );
  const selected = candidates[0];
  return selected
    ? {
        id: randomUUID(),
        kind,
        url: selected.url,
        width: number(selected.width),
        height: number(selected.height),
        alt,
        mime: null,
        actions: ["preview", "download"],
      }
    : null;
}
export function parseCaptions(
  source: string,
  options: { deduplicateRolling?: boolean } = {},
): Extraction["transcript"]["segments"] {
  const trimmed = source.trim();
  let segments: Extraction["transcript"]["segments"];
  if (trimmed.startsWith("{")) {
    const parsed = JSON.parse(trimmed);
    if (!Array.isArray(parsed.events))
      throw new Error("Unsupported caption JSON.");
    segments = parsed.events
      .filter((e: Json) => Array.isArray(e.segs))
      .map((e: Json) => ({
        start: Number(e.tStartMs) / 1000,
        duration: Number(e.dDurationMs ?? 0) / 1000,
        text: e.segs
          .map((s: Json) => s.utf8 ?? "")
          .join("")
          .trim(),
      }));
  } else {
    if (
      XMLValidator.validate(trimmed) !== true ||
      /<!DOCTYPE|<!ENTITY/i.test(trimmed)
    )
      throw new Error("Invalid caption XML.");
    const parsed = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: "@",
      textNodeName: "#text",
      parseTagValue: false,
      trimValues: false,
      processEntities: true,
      isArray: (name) => name === "text" || name === "p" || name === "s",
    }).parse(trimmed);
    const extract = (v: any): string =>
      typeof v === "string"
        ? v
        : Array.isArray(v)
          ? v.map(extract).join("")
          : v && typeof v === "object"
            ? Object.entries(v)
                .filter(([k]) => !k.startsWith("@"))
                .map(([, child]) => extract(child))
                .join("")
            : "";
    if (parsed.transcript)
      segments = (parsed.transcript.text ?? []).map((t: Json) => ({
        start: Number(t["@start"] ?? 0),
        duration: Number(t["@dur"] ?? 0),
        text: extract(t).trim(),
      }));
    else if (parsed.timedtext?.body)
      segments = (parsed.timedtext.body.p ?? []).map((t: Json) => ({
        start: Number(t["@t"] ?? 0) / 1000,
        duration: Number(t["@d"] ?? 0) / 1000,
        text: extract(t).trim(),
      }));
    else throw new Error("Unsupported caption XML format.");
  }
  segments = segments
    .map((segment) => ({
      ...segment,
      text: normalizeCaptionText(segment.text),
    }))
    .filter((s) => s.text);
  if (
    segments.some(
      (s) =>
        !Number.isFinite(s.start) ||
        s.start < 0 ||
        !Number.isFinite(s.duration) ||
        s.duration < 0,
    )
  )
    throw new Error("Invalid caption timing.");
  if (options.deduplicateRolling) {
    const clean: typeof segments = [];
    let previous: (typeof segments)[number] | undefined;
    for (const segment of segments) {
      let value = segment.text;
      if (previous && previous.start + previous.duration > segment.start) {
        const before = previous.text.split(" "),
          after = value.split(" ");
        for (
          let count = Math.min(before.length, after.length);
          count > 0;
          count--
        ) {
          if (
            (count > 1 || previous.text === value) &&
            before.slice(-count).join(" ") === after.slice(0, count).join(" ")
          ) {
            value = after.slice(count).join(" ");
            break;
          }
        }
      }
      if (value) clean.push({ ...segment, text: value });
      previous = segment;
    }
    segments = clean;
  }
  if (!segments.length) throw new Error("Caption track contained no text.");
  return segments;
}
export function normalizeCaptionText(value: string): string {
  const named: Record<string, string> = {
    amp: "&",
    quot: '"',
    apos: "'",
    lt: "<",
    gt: ">",
    nbsp: " ",
    ndash: "–",
    mdash: "—",
    hellip: "…",
    lsquo: "‘",
    rsquo: "’",
    ldquo: "“",
    rdquo: "”",
  };
  let result = value;
  // Providers sometimes escape entities twice. Decode only inert characters,
  // with a fixed pass limit; this never interprets markup or executes HTML.
  for (let pass = 0; pass < 3; pass++) {
    const decoded = result.replace(
      /&(#x[\da-f]+|#\d+|[a-z]+);/gi,
      (entity, name: string) => {
        if (!name.startsWith("#")) return named[name.toLowerCase()] ?? entity;
        const point = /^#x/i.test(name)
          ? parseInt(name.slice(2), 16)
          : Number(name.slice(1));
        return point > 0 &&
          point <= 0x10ffff &&
          !(point >= 0xd800 && point <= 0xdfff)
          ? String.fromCodePoint(point)
          : entity;
      },
    );
    if (decoded === result) break;
    result = decoded;
  }
  return result
    .normalize("NFC")
    .replace(
      /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b\ufeff\u202a-\u202e\u2066-\u2069]/g,
      "",
    )
    .replace(/\s+/gu, " ")
    .trim();
}
export function sanitizeProvider(value: any, depth = 0): any {
  if (depth > 10) return "[depth limit]";
  if (typeof value === "string") return value.slice(0, 4000);
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value))
    return value.slice(0, 100).map((v) => sanitizeProvider(v, depth + 1));
  return Object.fromEntries(
    Object.entries(value)
      .slice(0, 100)
      .filter(
        ([k]) =>
          !/url|token|cookie|visitor|tracking|signature|streaming|header|playback/i.test(
            k,
          ),
      )
      .map(([k, v]) => [k, sanitizeProvider(v, depth + 1)]),
  );
}
