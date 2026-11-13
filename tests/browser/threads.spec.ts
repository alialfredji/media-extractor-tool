import { test, expect } from "@playwright/test";
import { fixture } from "../../packages/contracts/src/fixtures";

test("Threads post uses its native source and preview without a YouTube player", async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  page.on("console", (entry) => {
    if (entry.type() === "error") consoleErrors.push(entry.text());
  });
  const result = fixture();
  result.platform = "threads";
  result.kind = "post";
  result.objectId = "DeZtp-TkQHh";
  result.canonicalUrl = "https://www.threads.com/@zuck/post/DeZtp-TkQHh";
  result.description = "A public Threads post";
  result.title = "A public Threads post";
  result.assets = [
    {
      id: "preview",
      kind: "thumbnail",
      url: "https://scontent.cdninstagram.com/preview.webp",
      width: null,
      height: null,
      alt: "Threads preview image; original media unavailable",
      mime: null,
      actions: ["preview"],
    },
  ];
  result.assets.push({
    id: "video-one",
    kind: "video",
    source: { id: "DeZtp-TkQHh:1", owner: "root" },
    url: "https://instagram.fbcdn.net/o1/v/t16/one.mp4",
    width: null,
    height: null,
    alt: null,
    mime: null,
    actions: ["download"],
  });
  result.mediaTranscripts = ["video-one", "video-two"].map((assetId, i) => ({
    id: `speech-${i}`,
    extractionId: result.id,
    assetId,
    state: "unavailable" as const,
    phase: "done" as const,
    captionState: "unavailable" as const,
    audioState: "unknown" as const,
    method: null,
    provider: null,
    model: null,
    language: null,
    text: null,
    segments: [],
    completedChunks: 0,
    totalChunks: 0,
    reason: `Speech disabled for video ${i + 1}`,
    errorCode: "provider_unavailable",
    createdAt: "2026-10-22T12:00:00.000Z",
    capturedAt: null,
  }));
  result.assets.push({
    id: "video-two",
    kind: "video",
    source: { id: "DeZtp-TkQHh:2", owner: "root" },
    url: "https://instagram.fbcdn.net/o1/v/t16/two.mp4",
    width: null,
    height: null,
    alt: null,
    mime: null,
    actions: ["download"],
  });
  await page.route("**/api/deployment", (route) =>
    route.fulfill({ json: null }),
  );
  await page.route("**/api/speech/settings", (route) =>
    route.fulfill({ json: { concurrency: 5 } }),
  );
  await page.route("**/api/health", (route) =>
    route.fulfill({ json: { status: "ok", dependencies: {} } }),
  );
  await page.route("**/api/assets/**", (route) =>
    route.fulfill({
      body: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/l8=",
        "base64",
      ),
      contentType: "image/png",
    }),
  );
  await page.route("**/api/extractions", (route) =>
    route.fulfill({ json: result }),
  );
  await page.route("**/api/extractions/**", (route) =>
    route.fulfill({ json: result }),
  );
  const requested: string[] = [];
  await page.route("**/api/transcriptions", async (route) => {
    const input = route.request().postDataJSON() as { assetId: string };
    requested.push(input.assetId);
    await route.fulfill({
      json: result.mediaTranscripts?.find(
        (job) => job.assetId === input.assetId,
      ),
    });
  });
  await page.goto("/");
  await page
    .getByRole("textbox", { name: "Media URL" })
    .fill(result.canonicalUrl);
  await page.getByRole("button", { name: "Extract", exact: true }).click();
  await expect(
    page.getByRole("link", { name: /Open on Threads/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Preview thumbnail 1" }),
  ).toBeVisible();
  await expect(page.getByTitle("YouTube video preview")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /Download thumbnail/ }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Download MP4" })).toHaveCount(
    2,
  );
  await expect(page.getByRole("button", { name: "Video quality" })).toHaveCount(
    0,
  );
  await expect(page.getByText("Speech disabled for video 1")).toBeVisible();
  await expect(page.getByText("Speech disabled for video 2")).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry speech" })).toHaveCount(
    2,
  );
  await page
    .getByRole("region", { name: "Video 2 transcript" })
    .getByRole("button", { name: "Retry speech" })
    .click();
  expect(requested).toEqual(["video-two"]);
  await page.screenshot({
    path: ".task-evidence/threads-correction-fixture-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await expect(
    page.getByRole("region", { name: "Video 2 transcript" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: ".task-evidence/threads-correction-fixture-phone-dark.png",
    fullPage: true,
  });
  expect(consoleErrors).toEqual([]);
});

test("Threads v2 share URL exposes partial context and exact nested ownership", async ({
  page,
}) => {
  const result = fixture();
  result.schemaVersion = "2";
  result.platform = "threads";
  result.kind = "post";
  result.canonicalUrl = "https://www.threads.com/@builder/post/Abcdef123";
  result.assets = [];
  result.mediaTranscripts = [];
  result.conversation = {
    scope: "public_snapshot",
    state: "partial",
    reason: "Only public items exposed",
    capturedCount: 1,
    reportedReplyCount: 20,
    truncated: true,
    items: [
      {
        id: "reply",
        kind: "reply",
        url: null,
        parentId: null,
        text: "Captured reply body",
        author: "replyauthor",
        assetIds: [],
      },
    ],
  };
  result.context = [
    {
      id: "quote",
      kind: "quoted_post",
      url: null,
      parentId: null,
      text: "Distinct quoted body",
      author: "quoteauthor",
      assetIds: [],
    },
  ];
  for (const path of ["deployment", "health", "speech/settings"])
    await page.route("**/api/" + path, (route) =>
      route.fulfill({
        json: path === "deployment" ? null : { concurrency: 5 },
      }),
    );
  await page.route("**/api/extractions", (route) =>
    route.fulfill({ json: result }),
  );
  await page.goto("/");
  await page
    .getByRole("textbox", { name: "Media URL" })
    .fill("https://m.threads.net/share/abc123#tracking");
  await page.getByRole("button", { name: "Extract", exact: true }).click();
  await page.getByText("Public conversation · partial · 1 captured").click();
  await expect(page.getByText("Captured reply body")).toBeVisible();
  await expect(page.getByText(/Snapshot truncated/)).toBeVisible();
  await page.getByText("Quotes, reposts and links · 1").click();
  await expect(page.getByText("Distinct quoted body")).toBeVisible();
  await expect(page.getByTitle("YouTube video preview")).toHaveCount(0);
});

test("reply media, metadata and audio actions belong to the expanded reply", async ({
  page,
}) => {
  const result = fixture();
  result.platform = "threads";
  result.schemaVersion = "2";
  result.kind = "post";
  result.canonicalUrl = "https://www.threads.com/@builder/post/ROOT123";
  result.mediaTranscripts = [];
  result.assets = [
    {
      id: "reply-image",
      kind: "image",
      source: { id: "REPLY123:0", postId: "REPLY123", owner: "related" },
      url: null,
      width: 1,
      height: 1,
      alt: "Reply image",
      mime: "image/png",
      actions: ["preview", "download"],
    },
    {
      id: "reply-audio",
      kind: "audio",
      source: { id: "REPLY123:1", postId: "REPLY123", owner: "related" },
      url: null,
      width: null,
      height: null,
      alt: null,
      mime: "audio/mpeg",
      actions: ["download"],
    },
  ];
  result.conversation = {
    scope: "public_snapshot",
    state: "partial",
    reason: "Public snapshot",
    capturedCount: 1,
    reportedReplyCount: 7,
    truncated: true,
    items: [
      {
        id: "REPLY123",
        kind: "reply",
        url: null,
        parentId: "ROOT123",
        text: "Reply with media",
        author: "reader",
        authorName: "Reader",
        likes: 0,
        publishedAt: "2026-11-13T12:00:00Z",
        assetIds: ["reply-image", "reply-audio"],
      },
    ],
  };
  for (const path of ["deployment", "health", "speech/settings"])
    await page.route("**/api/" + path, (route) =>
      route.fulfill({
        json: path === "deployment" ? null : { concurrency: 5 },
      }),
    );
  await page.route("**/api/extractions", (route) =>
    route.fulfill({ json: result }),
  );
  await page.route("**/api/assets/**", (route) =>
    route.fulfill({
      contentType: "image/png",
      body: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/l8=",
        "base64",
      ),
    }),
  );
  await page.goto("/");
  await page
    .getByRole("textbox", { name: "Media URL" })
    .fill(result.canonicalUrl);
  await page.getByRole("button", { name: "Extract", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Download audio", exact: true }),
  ).not.toBeVisible();
  await page.getByText("Public conversation · partial · 1 captured").click();
  await expect(page.getByText("Reply with media")).toBeVisible();
  await expect(page.getByText("0 likes", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Download audio", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Preview image 1", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Copy complete captured conversation" }),
  ).toBeVisible();
});
