import { fetchBounded } from "@extractor/transport";
import {
  identifyThreadsUrl,
  validateThreadsUrl,
  parseThreadsPage,
  threadsExtraction,
  parseThreadsEmbed,
} from "../packages/threads/src/index.js";
import { mkdir, writeFile, readFile } from "node:fs/promises";
const reference = await import(
  process.env.THREADS_REFERENCE ??
    "../save-for-later/mobile/lib/capture/threads/index.mjs"
);
const inventory = await readFile(
  process.argv[2] ?? "../save-for-later/docs/links.md",
  "utf8",
);
const urls = [
  ...new Set(
    inventory.match(/https:\/\/(?:www\.)?threads\.(?:com|net)\/[^\s)]+/g),
  ),
];
await mkdir("/tmp/threads-parity-captures", { recursive: true, mode: 0o700 });
const rows = [];
for (const [i, url] of urls.entries()) {
  const attempts = [];
  for (const [label, target] of [
    ["page", identifyThreadsUrl(url).canonicalUrl],
    [
      "embed",
      identifyThreadsUrl(url).kind === "post"
        ? identifyThreadsUrl(url).canonicalUrl + "/embed"
        : null,
    ],
  ]) {
    if (!target) continue;
    try {
      const response = await fetchBounded(target, {
        validateUrl: (v) =>
          validateThreadsUrl(v, label === "embed" ? "embed" : "page"),
        headers: { Accept: "text/html" },
        maxBytes: 5 * 1024 * 1024,
      });
      const html = response.bytes.toString("utf8");
      await writeFile(
        "/tmp/threads-parity-captures/" + i + "-" + label + ".html",
        html,
        { mode: 0o600 },
      );
      const identity = reference.identifyThreadsUrl(response.url);
      const old = reference.parseThreadsPage(html, identity);
      let current;
      try {
        const e = threadsExtraction(
          parseThreadsPage(html, response.url),
          url,
          parseThreadsEmbed(html),
        );
        current = {
          text: e.description?.length,
          comments: e.conversation?.capturedCount,
          assets: e.assets.length,
          provider: e.providerData,
        };
      } catch (error) {
        current = { error: String(error) };
      }
      attempts.push({
        label,
        resolved: identifyThreadsUrl(response.url).canonicalUrl,
        bytes: response.bytes.length,
        jsonScripts: [
          ...html.matchAll(/<script[^>]*type=["']application\/json["']/g),
        ].length,
        reference: {
          useful: old.useful,
          text: old.content.body.length,
          comments: old.conversation.capturedCount,
          root: !!old.raw.postId,
          media: old.media.length,
          relations: old.relations.length,
        },
        current,
      });
    } catch (error) {
      attempts.push({
        label,
        error: String(error).replace(/https?:\/\/\S+/g, "[URL]"),
      });
    }
  }
  rows.push({ url, attempts });
  console.log(JSON.stringify(rows.at(-1)));
}
await writeFile(
  "/tmp/threads-parity-probe.json",
  JSON.stringify(rows, null, 2),
);
