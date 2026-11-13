import { fetchBounded } from "@extractor/transport";

/** One operation's anonymous cookies; never persisted or exposed in results. */
export class TikTokSession {
  private cookies = new Map<string, { value: string; hostOnly: boolean }>();
  receive = (url: URL, cookies: string[]) => {
    if (url.hostname !== "www.tiktok.com") return;
    for (const line of cookies.slice(0, 20)) {
      if (line.length > 4096 || /[\r\n]/.test(line)) continue;
      const [pair, ...attributes] = line.split(";");
      const index = pair.indexOf("=");
      const name = pair.slice(0, index);
      if (
        !["ttwid", "tt_csrf_token", "tt_chain_token", "msToken"].includes(name)
      )
        continue;
      const attrs = new Map(
        attributes.map((a) => {
          const [key, ...value] = a.trim().split("=");
          return [key.toLowerCase(), value.join("=")];
        }),
      );
      const domain = attrs.get("domain")?.toLowerCase().replace(/^\./, "");
      if (
        (domain && domain !== "tiktok.com" && domain !== "www.tiktok.com") ||
        (attrs.get("path") && attrs.get("path") !== "/")
      )
        continue;
      if (!attrs.has("secure")) continue;
      if (attrs.get("max-age") === "0") {
        this.cookies.delete(name);
        continue;
      }
      const value = pair.slice(index + 1);
      if (!value || value.length > 1800) continue;
      this.cookies.set(name, { value, hostOnly: domain !== "tiktok.com" });
    }
  };
  headers = (url: URL): Record<string, string> => {
    if (
      url.protocol !== "https:" ||
      !(url.hostname === "tiktok.com" || url.hostname.endsWith(".tiktok.com"))
    )
      return {};
    const cookie = [...this.cookies]
      .filter(([, item]) => !item.hostOnly || url.hostname === "www.tiktok.com")
      .map(([name, item]) => `${name}=${item.value}`)
      .join("; ");
    return cookie ? { cookie } : {};
  };
}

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
    session?: TikTokSession;
    referer?: string;
  } = {},
) {
  return fetchBounded(value, {
    ...options,
    validateUrl: (url) => validateHost(url, options.kind),
    userAgent: "Mozilla/5.0",
    headersForUrl: options.session?.headers,
    onResponseCookies: options.session?.receive,
    headers: options.referer
      ? { referer: validateHost(options.referer).href }
      : undefined,
  });
}
