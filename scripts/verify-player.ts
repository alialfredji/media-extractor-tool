import { chromium } from "@playwright/test";
import sharp from "sharp";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const base = "http://127.0.0.1:4310";
const directory = resolve(import.meta.dirname, "../data/verification/player");
await mkdir(directory, { recursive: true });
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
let embedReferer: string | undefined;
page.on("request", (request) => {
  if (request.url().startsWith("https://www.youtube-nocookie.com/embed/"))
    embedReferer = request.headers().referer;
});
try {
  await page.goto(base);
  await page
    .getByLabel("YouTube URL", { exact: true })
    .fill("https://www.youtube.com/watch?v=bls8ZJ_INMQ");
  await page.getByRole("button", { name: "Extract", exact: true }).click();
  await page
    .getByRole("region", { name: "Extraction result" })
    .waitFor({ timeout: 65000 });
  const transcriptCollapsed =
    (await page
      .getByRole("button", { name: "Transcript", exact: true })
      .getAttribute("aria-expanded")) === "false";
  const downloaded = page.waitForEvent("download", { timeout: 30000 });
  await page
    .getByRole("button", { name: "Download thumbnail", exact: true })
    .click();
  const image = await downloaded;
  const path = await image.path();
  if (!path || (await image.failure()))
    throw new Error("Thumbnail save failed.");
  const metadata = await sharp(path).metadata();
  await page.screenshot({
    path: resolve(directory, "light.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await page.screenshot({
    path: resolve(directory, "dark.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Play video", exact: true }).click();
  const iframe = page.getByTitle("YouTube video preview");
  await iframe.waitFor();
  const frame = await (await iframe.elementHandle())!.contentFrame();
  if (!frame) throw new Error("No embedded player frame.");
  await frame.waitForLoadState("domcontentloaded", { timeout: 30000 });
  await frame.waitForFunction(
    () =>
      document.querySelector("video") ||
      /Error 153|configuration error/i.test(document.body.innerText),
    undefined,
    { timeout: 30000 },
  );
  const play = frame
    .locator(".ytmCuedOverlayPlayButton, .ytp-large-play-button")
    .filter({ visible: true })
    .first();
  await play.click({ timeout: 20000 });
  try {
    await frame.waitForFunction(
      () => {
        const video = document.querySelector("video");
        return video !== null && !video.paused && video.currentTime > 0.1;
      },
      undefined,
      { timeout: 20000 },
    );
  } catch {
    // The overlay may render before YouTube attaches its interaction handler.
    if (await play.isVisible()) {
      await play.click();
      await frame
        .waitForFunction(
          () => {
            const video = document.querySelector("video");
            return video !== null && !video.paused && video.currentTime > 0.1;
          },
          undefined,
          { timeout: 20000 },
        )
        .catch(() => undefined);
    }
  }
  const player = await frame.evaluate(() => {
    const video = document.querySelector("video");
    return {
      error153: /Error 153|configuration error/i.test(document.body.innerText),
      readyState: video?.readyState ?? null,
      paused: video?.paused ?? null,
      currentTime: video?.currentTime ?? null,
      mediaError: video?.error?.code ?? null,
      message:
        document.querySelector(".ytp-error-content-wrap")?.textContent ?? null,
    };
  });
  const report = {
    verifiedAt: new Date().toISOString(),
    documentPolicy: (await page.request.get(base)).headers()["referrer-policy"],
    embedReferer,
    transcriptCollapsed,
    thumbnail: {
      format: metadata.format,
      width: metadata.width,
      height: metadata.height,
    },
    player,
  };
  await writeFile(
    resolve(directory, "results.json"),
    JSON.stringify(report, null, 2),
  );
  await page.screenshot({ path: resolve(directory, "player.png") });
  console.log(JSON.stringify(report));
  if (player.error153 || embedReferer !== base + "/") process.exitCode = 1;
} finally {
  await browser.close();
}
