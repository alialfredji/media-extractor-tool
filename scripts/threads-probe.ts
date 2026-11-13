import {
  extractThreads,
  safeThreadsImageFetch,
} from "../packages/threads/src/index.js";
import { readFile, writeFile } from "node:fs/promises";
const source = await readFile(
  process.argv[2] ?? "../save-for-later/docs/links.md",
  "utf8",
);
const urls = [
  ...new Set(
    source.match(/https:\/\/(?:www\.)?threads\.(?:com|net)\/[^\s)]+/g),
  ),
];
const rows = [];
for (const url of urls) {
  try {
    const e = await extractThreads({ url });
    let bytes = null;
    const a = e.assets.find((a) => a.kind === "image");
    if (a?.url) {
      try {
        const image = await safeThreadsImageFetch(a.url);
        bytes = {
          size: image.bytes.length,
          mime: image.mime,
          width: image.width,
          height: image.height,
        };
      } catch (error) {
        bytes = { error: String(error).replace(/https?:\/\/\S+/g, "[URL]") };
      }
    }
    rows.push({
      url,
      status: "extracted",
      kind: e.kind,
      textLength: e.description?.length,
      assets: e.assets.map((a) => ({ kind: a.kind, source: a.source })),
      conversation: e.conversation,
      image: bytes,
    });
  } catch (error) {
    rows.push({
      url,
      status: "blocked",
      error: String(error).replace(/https?:\/\/\S+/g, "[URL]"),
    });
  }
}
await writeFile(
  process.argv[3] ?? "docs/verification/threads-live.json",
  JSON.stringify({ at: new Date().toISOString(), rows }, null, 2),
);
console.log(
  rows.map((r) => ({ url: r.url, status: r.status, error: r.error })),
);
