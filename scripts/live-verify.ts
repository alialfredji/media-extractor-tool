import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  extractYoutube,
  safeImageFetch,
  downloadVideo,
  checkDependencies,
} from "@extractor/youtube";

const root = resolve(import.meta.dirname, "..");
const cases = [
  ["video", "https://www.youtube.com/watch?v=jNQXAC9IVRw"],
  ["short", "https://www.youtube.com/shorts/GolBkTYpHJo"],
  [
    "post-a",
    "https://www.youtube.com/post/Ugkxa-p54YTQ_wRftrCOOUSYSMwGjwElnXi1",
  ],
  [
    "post-b",
    "https://www.youtube.com/post/Ugkxx4vJhYTliHKiz3XG2JAqfixLxOnqVIa6",
  ],
  [
    "post-c",
    "https://www.youtube.com/post/UgkxTP-STltACBYAWt6jwFUIvENJGfN93yha",
  ],
] as const;
const results: Record<string, unknown>[] = [];
console.log("Dependencies:", JSON.stringify(await checkDependencies()));
for (const [name, url] of cases) {
  const started = Date.now();
  try {
    const value = await extractYoutube(
      { url },
      { signal: AbortSignal.timeout(60000) },
    );
    const row: Record<string, unknown> = {
      name,
      url,
      ok: true,
      kind: value.kind,
      title: value.title,
      imageCount: value.assets.filter((a) => a.kind === "image").length,
      transcript: value.transcript.state,
      transcriptReason: value.transcript.reason,
      transcriptCharacters: value.transcript.text?.length ?? null,
      warnings: value.diagnostics.warnings,
      partialFailures: value.diagnostics.partialFailures,
    };
    const image = value.assets.find((a) => a.kind !== "video" && a.url);
    if (image?.url) {
      try {
        const media = await safeImageFetch(image.url);
        row.imageRead = {
          ok: true,
          mime: media.mime,
          bytes: media.bytes.length,
          width: media.width,
          height: media.height,
        };
      } catch (error) {
        row.imageRead = {
          ok: false,
          error: error instanceof Error ? error.message : "Failed",
        };
      }
    }
    if (process.argv.includes("--downloads") && value.kind !== "post") {
      try {
        const file = await downloadVideo({
          url,
          outputDir: resolve(root, "data/verification", name),
          maxBytes: 64 * 1024 * 1024,
          signal: AbortSignal.timeout(90000),
        });
        row.videoDownload = {
          ok: true,
          mime: file.mime,
          size: file.size,
          width: file.width,
          height: file.height,
          codecs: file.codecs,
        };
      } catch (error) {
        row.videoDownload = {
          ok: false,
          error: error instanceof Error ? error.message : "Failed",
        };
      }
    }
    row.elapsedMs = Date.now() - started;
    results.push(row);
    console.log(JSON.stringify(row));
  } catch (error) {
    const row = {
      name,
      url,
      ok: false,
      error: error instanceof Error ? error.message : "Failed",
      elapsedMs: Date.now() - started,
    };
    results.push(row);
    console.log(JSON.stringify(row));
  }
}
await mkdir(resolve(root, "data/verification"), { recursive: true });
await writeFile(
  resolve(root, "data/verification/live-results.json"),
  JSON.stringify({ verifiedAt: new Date().toISOString(), results }, null, 2),
);
