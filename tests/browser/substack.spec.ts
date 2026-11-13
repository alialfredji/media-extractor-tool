import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
import { fixture } from "../../packages/contracts/src/fixtures";
for (const width of [320, 375, 1440])
  test(`Substack article retains text, selected media and comments at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    const result = fixture("post", 2);
    result.platform = "substack";
    result.kind = "article";
    result.title = "Public article fixture";
    result.subtitle = "Separate subtitle";
    result.features = {
      text: { state: "partial", reason: "Public paid preview only" },
    };
    result.canonicalUrl = "https://writer.example/p/story";
    result.body = "Public article body";
    result.description = result.body;
    result.links = [
      {
        url: "https://example.com/reference",
        kind: "citation",
        title: "Source reference",
      },
    ];
    result.assets.push(
      ...(["audio", "video"] as const).map((kind) => ({
        id: kind,
        kind,
        url: null,
        width: null,
        height: null,
        alt: null,
        mime: kind === "audio" ? "audio/mpeg" : "video/mp4",
        actions: ["download" as const],
        source: { id: kind, owner: "root" as const },
        duration: 60,
      })),
    );
    result.assets.splice(3, 0, { ...result.assets[0], id: "later-image" });
    await page.route("**/api/deployment", (r) => r.fulfill({ json: null }));
    await page.route("**/api/health", (r) =>
      r.fulfill({ json: { status: "ok", dependencies: {} } }),
    );
    await page.route("**/api/speech/settings", (r) =>
      r.fulfill({ json: { concurrency: 5 } }),
    );
    await page.route("**/api/assets/**", (r) =>
      r.fulfill({
        body: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/l8AAAAASUVORK5CYII=",
          "base64",
        ),
        contentType: "image/png",
      }),
    );
    await page.route("**/api/extractions", (r) => r.fulfill({ json: result }));
    await page.route("**/comments?start=0", (r) =>
      r.fulfill({
        json: {
          items: [
            { id: "reply", body: "Public reply", author: "Public reader" },
          ],
          reason: "Public response only",
          nextStart: null,
        },
      }),
    );
    const audioBytes = readFileSync("apps/server/src/speech/fixtures/jfk.wav");
    await page.route("**/api/assets/ready-audio**", (route) =>
      route.fulfill({ body: audioBytes, contentType: "audio/wav" }),
    );
    await page.route("**/api/downloads", (route) =>
      route.fulfill({
        json: {
          id: "audio-job",
          extractionId: result.id,
          assetId: "audio",
          quality: "best",
          state: "completed",
          progress: 100,
          error: null,
          fileAssetId: "ready-audio",
          mime: "audio/wav",
          size: audioBytes.length,
          width: null,
          height: null,
          codecs: "pcm_s16le",
          createdAt: new Date().toISOString(),
        },
      }),
    );
    await page.goto("/");
    await page
      .getByLabel("Media URL", { exact: true })
      .fill(result.canonicalUrl);
    await page.getByRole("button", { name: "Extract", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: result.title! }),
    ).toBeVisible();
    await expect(page.getByText("Separate subtitle")).toBeVisible();
    await expect(
      page.getByText("Public paid preview only", { exact: true }),
    ).toBeVisible();
    await expect(page.locator("iframe")).toHaveCount(0);
    await expect(page.getByLabel("Video quality")).toHaveCount(0);
    await expect(page.getByText("Podcast audio · 60s")).toBeVisible();
    await expect(page.getByText("Video · 60s")).toBeVisible();
    expect(
      await page
        .locator('button[aria-label^="Preview image"], p')
        .evaluateAll((nodes) =>
          nodes
            .map(
              (node) =>
                node.getAttribute("aria-label") ?? node.textContent?.trim(),
            )
            .filter(
              (text) =>
                text && /^(Preview image|Podcast audio ·|Video ·)/.test(text),
            ),
        ),
    ).toEqual([
      "Preview image 1",
      "Preview image 2",
      "Podcast audio · 60s",
      "Preview image 3",
      "Video · 60s",
    ]);
    await page.getByText("Public comments", { exact: true }).click();
    await page
      .getByRole("button", { name: "Load comments", exact: true })
      .click();
    await expect(page.getByText("Public reply", { exact: true })).toBeVisible();
    await expect(
      page.getByText("Public response only", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Description", exact: true })
      .click();
    await expect(page.getByText(result.body, { exact: true })).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page
      .getByText("Podcast audio · 60s", { exact: true })
      .locator("..")
      .getByRole("button", { name: "Download audio", exact: true })
      .click();
    await expect(page.locator("audio")).toBeVisible();
    await expect
      .poll(() =>
        page
          .locator("audio")
          .evaluate((element: HTMLAudioElement) => element.readyState),
      )
      .toBeGreaterThan(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await expect(
      page.getByText("Best available public MP4 within the download limit."),
    ).toBeVisible();
    await expect(
      page.getByText(
        "Available public embed rendition; uploaded original is unavailable.",
      ),
    ).toHaveCount(0);
    await expect(page.locator(".media-speech")).toHaveCount(0);
    await page.screenshot({
      path: `test-results/substack-media-${width}.png`,
      fullPage: true,
    });
  });
