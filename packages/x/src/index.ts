import sharp from "sharp";
import type { Extraction } from "@extractor/contracts";
import { identifyXUrl } from "./identify";
import { normalizeX } from "./parse";
import { xFetch } from "./network";
import { attachCaptions } from "./captions";
export { identifyXUrl } from "./identify";
export { downloadXVideo, acquireXAudio, checkXDependencies } from "./media";
export async function extractX(
  input: { url: string; debug?: boolean },
  options: { signal?: AbortSignal } = {},
): Promise<Extraction> {
  let identity = identifyXUrl(input.url);
  let url = input.url;
  if (identity.family === "receipt") {
    const response = await xFetch(
      identity.canonicalUrl,
      "receipt",
      options.signal,
      256_000,
    );
    url = response.url;
    identity = identifyXUrl(url);
  }
  if (!["post", "profile"].includes(identity.family))
    throw new Error(
      "Unsupported X content: standalone Articles, Spaces and pages have no public extractor.",
    );
  const failures: string[] = [];
  let syndication: any;
  let fx: any;
  if (identity.family === "post")
    try {
      const r = await xFetch(
        `https://cdn.syndication.twimg.com/tweet-result?id=${identity.objectId}&lang=en&token=0`,
        "provider",
        options.signal,
        2_000_000,
      );
      syndication = JSON.parse(r.bytes.toString());
    } catch {
      options.signal?.throwIfAborted();
      failures.push("X syndication unavailable.");
    }
  if (process.env.X_FXTWITTER_ENABLED !== "false")
    try {
      const path =
        identity.family === "profile"
          ? identity.objectId
          : `status/${identity.objectId}`;
      const r = await xFetch(
        `https://api.fxtwitter.com/${path}`,
        "provider",
        options.signal,
        2_000_000,
      );
      fx = JSON.parse(r.bytes.toString());
      if (fx.code !== 200) {
        fx = null;
        failures.push("FxTwitter reported unavailable content.");
      }
    } catch {
      options.signal?.throwIfAborted();
      failures.push("FxTwitter unavailable.");
    }
  let result: Extraction | undefined;
  if (fx)
    try {
      result = normalizeX(url, fx, "fxtwitter");
    } catch {
      failures.push("FxTwitter content identity invalid.");
    }
  if (!result && syndication?.text)
    result = normalizeX(url, syndication, "x_syndication");
  if (!result) throw new Error("Public X content unavailable.");
  result.submittedUrl = input.url;
  if (
    result.diagnostics.sources.includes("fxtwitter") &&
    fx &&
    syndication?.text &&
    String(syndication.id_str) === identity.objectId
  ) {
    result.diagnostics.sources.push("x_syndication");
    if (syndication.text !== fx.tweet?.text)
      result.diagnostics.warnings.push(
        "Provider texts differ; FxTwitter full text preferred.",
      );
  }
  result.diagnostics.partialFailures.push(...failures);
  for (const asset of result.assets.filter((a) => a.kind === "video"))
    await attachCaptions(asset, options.signal);
  return result;
}
export async function safeXImage(
  url: string,
  options: { signal?: AbortSignal; maxBytes?: number } = {},
) {
  const r = await xFetch(
    url,
    "image",
    options.signal,
    options.maxBytes ?? 16 * 1024 * 1024,
  );
  const m = await sharp(r.bytes, { limitInputPixels: 40_000_000 }).metadata();
  if (!["jpeg", "png", "webp", "gif"].includes(m.format ?? ""))
    throw new Error("Unsupported image format.");
  return {
    bytes: r.bytes,
    mime: `image/${m.format === "jpeg" ? "jpeg" : m.format}`,
    width: m.width ?? null,
    height: m.height ?? null,
  };
}
