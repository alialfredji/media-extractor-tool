const hosts = new Set([
  "x.com",
  "www.x.com",
  "twitter.com",
  "www.twitter.com",
  "mobile.twitter.com",
  "mobile.x.com",
  "m.twitter.com",
  "fxtwitter.com",
  "www.fxtwitter.com",
  "fixupx.com",
  "www.fixupx.com",
]);
const reserved =
  /^(?:home|explore|search|settings|messages|notifications|compose|intent|share|i|jobs|tos|privacy|login|logout|signup|communities)$/i;
export function identifyXUrl(value: string) {
  if (typeof value !== "string" || value.length > 2048)
    throw new Error("Invalid X URL.");
  const u = new URL(value.trim());
  if (
    !["http:", "https:"].includes(u.protocol) ||
    u.username ||
    u.password ||
    u.port
  )
    throw new Error("Invalid X URL.");
  if (u.hostname === "t.co" && /^\/[A-Za-z0-9]{1,64}$/.test(u.pathname))
    return {
      canonicalUrl: `https://t.co${u.pathname}`,
      objectId: u.pathname.slice(1),
      family: "receipt" as const,
    };
  if (!hosts.has(u.hostname)) throw new Error("Invalid X host.");
  const post = u.pathname.match(
    /^\/(?:([A-Za-z0-9_]{1,15})\/status(?:es)?|i\/web\/status)\/(\d{1,30})(?:\/(photo|video)\/([1-9]\d?))?\/?$/i,
  );
  if (post && (!post[1] || !reserved.test(post[1])))
    return {
      canonicalUrl: `https://x.com/${post[1] ?? "i/web"}/status/${post[2]}`,
      objectId: post[2],
      family: "post" as const,
      selection: post[3]
        ? {
            kind: post[3].toLowerCase() as "photo" | "video",
            position: Number(post[4]),
          }
        : undefined,
    };
  const profile = u.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/?$/);
  if (profile && !reserved.test(profile[1]))
    return {
      canonicalUrl: `https://x.com/${profile[1]}`,
      objectId: profile[1],
      family: "profile" as const,
    };
  return {
    canonicalUrl: `https://x.com${u.pathname}`,
    objectId: u.pathname,
    family: "unsupported" as const,
  };
}
