import { fetchBounded } from "@extractor/transport";

const pages = new Set([
  "instagram.com",
  "www.instagram.com",
  "m.instagram.com",
  "instagr.am",
  "www.instagr.am",
  "ig.me",
]);
export function validateHost(value: string, kind: "page" | "media" = "page") {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.port)
    throw new Error("Only credential-free HTTPS on port 443 is allowed.");
  const host = url.hostname.toLowerCase();
  if (
    !(kind === "page"
      ? pages.has(host)
      : ["cdninstagram.com", "fbcdn.net"].some((base) =>
          host.endsWith(`.${base}`),
        ))
  )
    throw new Error("Unexpected Instagram destination.");
  return url;
}
export function safeFetch(
  value: string,
  options: {
    kind?: "page" | "media";
    method?: "GET" | "POST";
    body?: string;
    headers?: Record<string, string>;
    signal?: AbortSignal;
    maxBytes?: number;
  } = {},
) {
  return fetchBounded(value, {
    ...options,
    validateUrl: (url) => validateHost(url, options.kind),
  });
}
