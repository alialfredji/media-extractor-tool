import { fetchBounded } from "@extractor/transport";
export function validateXUrl(
  value: string,
  purpose: "provider" | "image" | "video" | "receipt",
) {
  const u = new URL(value);
  const hosts = {
    provider: ["api.fxtwitter.com", "cdn.syndication.twimg.com"],
    image: ["pbs.twimg.com"],
    video: ["video.twimg.com"],
    receipt: [
      "t.co",
      "x.com",
      "twitter.com",
      "www.x.com",
      "www.twitter.com",
      "mobile.twitter.com",
    ],
  };
  if (
    u.protocol !== "https:" ||
    u.username ||
    u.password ||
    u.port ||
    !hosts[purpose].includes(u.hostname)
  )
    throw new Error("Unsafe X destination.");
  return u;
}
export function xFetch(
  url: string,
  purpose: Parameters<typeof validateXUrl>[1],
  signal?: AbortSignal,
  maxBytes?: number,
) {
  return fetchBounded(url, {
    validateUrl: (v) => validateXUrl(v, purpose),
    signal,
    maxBytes,
  });
}
