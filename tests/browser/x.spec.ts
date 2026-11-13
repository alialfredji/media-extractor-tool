import { test, expect } from "@playwright/test";
import { normalizeX } from "../../packages/x/src/parse";
for (const width of [375, 1440])
  test(`X ordered gallery, owned quote and explicit reply limits at ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.emulateMedia({ colorScheme: width === 375 ? "dark" : "light" });
    const result = normalizeX(
      "https://x.com/test/status/123",
      {
        tweet: {
          id: "123",
          text: "Full X source text",
          author: { name: "X Author", screen_name: "test" },
          replies: 5,
          media: {
            all: [
              {
                id: "image1",
                type: "photo",
                url: "https://pbs.twimg.com/media/a.jpg",
              },
              {
                id: "video1",
                type: "video",
                url: "https://video.twimg.com/a.mp4",
              },
            ],
          },
          quote: { id: "456", text: "Separate quoted text" },
          article: {
            id: "789",
            title: "Preview article",
            preview_text: "Article excerpt",
          },
        },
      },
      "browser fixture",
    );
    await page.route("**/api/deployment", (r) => r.fulfill({ json: null }));
    await page.route("**/api/extractions", (r) => r.fulfill({ json: result }));
    await page.route("**/api/assets/**", (r) =>
      r.fulfill({
        body: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/l8AAAAASUVORK5CYII=",
          "base64",
        ),
        contentType: "image/png",
      }),
    );
    await page.goto("/");
    await page
      .getByRole("textbox", { name: "Media URL" })
      .fill(result.canonicalUrl);
    await page.getByRole("button", { name: "Extract", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Full X source text" }),
    ).toBeVisible();
    await expect(
      page.getByText("Separate quoted text", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText(/Replies: 0 captured of 5 reported/),
    ).toBeVisible();
    await expect(page.locator("iframe")).toHaveCount(0);
    await expect(
      page.getByText("Article excerpt", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Article preview only.", { exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `test-results/x-${width}.png`,
      fullPage: true,
    });
  });
