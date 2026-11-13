import { test, expect } from "@playwright/test";
import { parseInstagramPage } from "../../packages/instagram/src/index";
const url = "https://www.instagram.com/p/Example123/?img_index=4";
const result = parseInstagramPage(
  `<script type="application/json">${JSON.stringify({
    shortcode: "Example123",
    caption: { text: "Written caption distinct from spoken words" },
    owner: { username: "example", full_name: "Example" },
    carousel_media: [
      {
        id: "image-a",
        display_url: "https://scontent.cdninstagram.com/a.png",
        accessibility_caption: "Original image",
      },
      { id: "video-a", video_url: "https://video.cdninstagram.com/a.mp4" },
      { id: "image-b", display_url: "https://scontent.cdninstagram.com/b.png" },
      { id: "video-b", video_url: "https://video.cdninstagram.com/b.mp4" },
    ],
  })}</script>`,
  url,
);
for (const width of [375, 1440])
  for (const colorScheme of ["light", "dark"] as const) {
    test(`Instagram mixed carousel ${width} ${colorScheme}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.emulateMedia({ colorScheme });
      await page.route("**/api/deployment", (route) =>
        route.fulfill({ json: null }),
      );
      await page.route("**/api/speech/settings", (route) =>
        route.fulfill({ json: { concurrency: 5 } }),
      );
      await page.route("**/api/health", (route) =>
        route.fulfill({ json: { status: "ok", dependencies: {} } }),
      );
      await page.route("**/api/extractions", (route) =>
        route.fulfill({ json: result }),
      );
      await page.route("**/api/assets/**", (route) =>
        route.fulfill({
          body: Buffer.from(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/l8AAAAASUVORK5CYII=",
            "base64",
          ),
          contentType: "image/png",
        }),
      );
      await page.goto("/");
      await page.getByRole("textbox").fill(url);
      await page.getByRole("button", { name: "Extract", exact: true }).click();
      await expect(page.getByText("Slide 4 · video")).toBeVisible();
      await page
        .getByRole("button", { name: "Transcript for slide 4" })
        .click();
      await expect(page.locator("iframe")).toHaveCount(0);
      await expect(
        page.getByRole("link", { name: /Open on Instagram/ }),
      ).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: `data/verification/instagram-${width}-${colorScheme}.png`,
        fullPage: true,
      });
    });
  }
