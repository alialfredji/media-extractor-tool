import { fetchBounded } from "@extractor/transport";

export function validateHost(value: string, kind: "page" | "media" = "page") {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    (url.port && url.port !== "443")
  )
    throw new Error("TikTok requires credential-free HTTPS.");
  const page = [
    "tiktok.com",
    "www.tiktok.com",
    "m.tiktok.com",
    "vm.tiktok.com",
    "vt.tiktok.com",
  ].includes(url.hostname);
  const media = [
    "tiktok.com",
    "tiktokcdn.com",
    "tiktokcdn-us.com",
    "tiktokcdn-eu.com",
    "byteoversea.com",
    "ibytedtos.com",
  ].some((base) => url.hostname === base || url.hostname.endsWith(`.${base}`));
  if (!(kind === "page" ? page : media))
    throw new Error("Unexpected TikTok source host.");
  return url;
}
export function safeFetch(
  value: string,
  options: {
    signal?: AbortSignal;
    maxBytes?: number;
    kind?: "page" | "media";
  } = {},
) {
  return fetchBounded(value, {
    ...options,
    validateUrl: (url) => validateHost(url, options.kind),
    userAgent: "Mozilla/5.0",
  });
}
