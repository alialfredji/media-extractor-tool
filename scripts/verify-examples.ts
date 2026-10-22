import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdir, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { videoQualitySchema } from "@extractor/contracts";

const requestedQuality = videoQualitySchema.parse(
  process.argv.find((value) => value.startsWith("--quality="))?.split("=")[1] ??
    "720p",
);
const qualityLabel = requestedQuality === "best" ? "Best" : requestedQuality;

const output = resolve(
  import.meta.dirname,
  `../data/verification/revision-browser/${requestedQuality}`,
);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const reports: Record<string, unknown>[] = [];
try {
  for (const [name, url] of [
    ["short", "https://www.youtube.com/shorts/9ltVH8RQYFk"],
    ["video", "https://www.youtube.com/watch?v=bls8ZJ_INMQ"],
  ]) {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 900 },
    });
    const startedAt = Date.now();
    try {
      await page.goto("http://127.0.0.1:5173");
      await page.getByLabel("YouTube URL", { exact: true }).fill(url);
      await page.getByRole("button", { name: "Extract", exact: true }).click();
      await page
        .getByRole("region", { name: "Extraction result" })
        .waitFor({ timeout: 65000 });
      const title = await page
        .getByRole("region", { name: "Extraction result" })
        .getByRole("heading", { level: 2 })
        .textContent();
      const quality = page.getByRole("combobox", { name: "Video quality" });
      if ((await quality.textContent())?.trim() !== qualityLabel) {
        await quality.click();
        await page
          .getByRole("option", { name: qualityLabel, exact: true })
          .click();
      }
      const downloading = page.waitForEvent("download", { timeout: 240000 });
      await page
        .getByRole("button", { name: "Download MP4", exact: true })
        .click();
      const download = await downloading;
      const path = resolve(output, `${name}-${requestedQuality}.mp4`);
      await download.saveAs(path);
      const failure = await download.failure();
      if (failure) throw new Error("Browser file download failed.");
      const probe = JSON.parse(
        execFileSync(
          "ffprobe",
          ["-v", "error", "-show_streams", "-show_format", "-of", "json", path],
          { encoding: "utf8" },
        ),
      );
      const stream = probe.streams.find(
        (s: { codec_type: string }) => s.codec_type === "video",
      );
      await page.getByRole("button", { name: "Details", exact: true }).click();
      const video = page.locator("video").first();
      await video.waitFor();
      await video.evaluate(async (element) => {
        const media = element as HTMLVideoElement;
        media.muted = true;
        await media.play();
      });
      await page.waitForFunction(
        () => {
          const v = document.querySelector("video");
          return v !== null && v.currentTime > 0.2;
        },
        undefined,
        { timeout: 30000 },
      );
      const playback = await video.evaluate((element) => {
        const v = element as HTMLVideoElement;
        v.pause();
        return {
          readyState: v.readyState,
          error: v.error?.code ?? null,
          currentTime: v.currentTime,
          duration: v.duration,
        };
      });
      const report = {
        name,
        url,
        ok: true,
        title,
        quality: requestedQuality,
        bytes: (await stat(path)).size,
        width: stream.width,
        height: stream.height,
        codecs: probe.streams
          .map((s: { codec_name: string }) => s.codec_name)
          .join(","),
        playback,
        elapsedMs: Date.now() - startedAt,
      };
      reports.push(report);
      console.log(JSON.stringify(report));
    } catch (error) {
      const report = {
        name,
        url,
        ok: false,
        error:
          error instanceof Error
            ? error.message.split("\n")[0]
            : "Verification failed",
        elapsedMs: Date.now() - startedAt,
      };
      reports.push(report);
      console.log(JSON.stringify(report));
      process.exitCode = 1;
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
await writeFile(
  resolve(output, "results.json"),
  JSON.stringify({ verifiedAt: new Date().toISOString(), reports }, null, 2),
);
