import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// Gateways only delegate this exact read-only path. The extractor verifies the
// signature and asset lifetime; matching this shape alone never grants access.
const pattern =
  /^\/api\/media\/([a-f0-9-]{36})\?expires=(\d{13})&signature=([A-Za-z0-9_-]{43})&mode=(preview|download)$/;
export function isMediaLinkRequest(method = "", url = "") {
  return ["GET", "HEAD"].includes(method) && pattern.test(url);
}

export class MediaLinks {
  private readonly key = randomBytes(32);
  private sign(id: string, expires: number, mode: string) {
    return createHmac("sha256", this.key)
      .update(JSON.stringify(["media-v1", id, expires, mode]))
      .digest("base64url");
  }
  issue(
    id: string,
    mode: "preview" | "download",
    assetExpiry: string,
    now: number,
  ) {
    const expires = Math.min(now + 10 * 60_000, Date.parse(assetExpiry));
    return {
      path: `/api/media/${id}?expires=${expires}&signature=${this.sign(id, expires, mode)}&mode=${mode}`,
      expiresAt: new Date(expires).toISOString(),
    };
  }
  verify(method: string, url: string, now: number) {
    const match = pattern.exec(url);
    if (!isMediaLinkRequest(method, url) || !match) return false;
    const [, id, expiry, signature, mode] = match;
    const expires = Number(expiry);
    if (expires <= now || expires > now + 10 * 60_000) return false;
    return timingSafeEqual(
      Buffer.from(signature),
      Buffer.from(this.sign(id, expires, mode)),
    );
  }
}
