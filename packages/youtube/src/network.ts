import { fetchBounded } from "@extractor/transport";
export {
  egressProxy,
  proxyTunnel,
  isPublicAddress,
  resolvePublic,
} from "@extractor/transport";

export type HostKind = "page" | "image" | "download";
export function validateHost(value: string, kind: HostKind): URL {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    (url.port && url.port !== "443")
  )
    throw new Error("Only credential-free HTTPS on port 443 is allowed.");
  const host = url.hostname.toLowerCase();
  const page = [
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtu.be",
    "www.youtube-nocookie.com",
    "youtube-nocookie.com",
  ].includes(host);
  const image =
    ["ytimg.com", "ggpht.com", "googleusercontent.com"].some(
      (base) => host === base || host.endsWith(`.${base}`),
    ) || host === "img.youtube.com";
  const video = host.endsWith(".googlevideo.com");
  if (
    !(kind === "page"
      ? page
      : kind === "image"
        ? image
        : page || image || video)
  )
    throw new Error("Unexpected YouTube media host.");
  return url;
}

export function safeFetch(
  value: string,
  options: {
    kind?: HostKind;
    signal?: AbortSignal;
    maxBytes?: number;
    method?: "GET" | "POST";
    body?: string;
    userAgent?: string;
    anonymousConsent?: boolean;
  } = {},
) {
  return fetchBounded(value, {
    ...options,
    validateUrl: (url) => validateHost(url, options.kind ?? "page"),
    headers: options.anonymousConsent ? { cookie: "SOCS=CAI" } : undefined,
  });
}
