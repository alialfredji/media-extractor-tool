import { test, expect, type Page } from "@playwright/test";
import { fixture } from "../../packages/contracts/src/fixtures";
import {
  downloadSchema,
  transcriptionSchema,
  type Extraction,
} from "../../packages/contracts/src/index";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/l8AAAAASUVORK5CYII=",
  "base64",
);
async function setup(page: Page, result: Extraction) {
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
    route.fulfill({ body: png, contentType: "image/png" }),
  );
  await page.route("**/api/extractions", (route) =>
    route.fulfill({ json: result }),
  );
  await page.goto("/");
}

for (const width of [375, 1440]) {
  test(`automatic speech updates without an extra click at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.emulateMedia({ colorScheme: width === 375 ? "dark" : "light" });
    const result = fixture();
    result.transcript = {
      ...result.transcript,
      state: "unavailable",
      text: null,
      segments: [],
    };
    const job = transcriptionSchema.parse({
      id: "speech-job",
      extractionId: result.id,
      assetId: "fixture-video",
      state: "running",
      phase: "transcribing",
      captionState: "unavailable",
      audioState: "available",
      method: "speech",
      provider: "groq",
      model: "whisper-large-v3-turbo",
      language: "en",
      text: null,
      segments: [],
      completedChunks: 0,
      totalChunks: 1,
      reason: null,
      errorCode: null,
      createdAt: new Date().toISOString(),
      capturedAt: null,
    });
    result.mediaTranscripts = [job];
    await setup(page, result);
    let ready = false;
    await page.route(`**/api/extractions/${result.id}`, (route) =>
      route.fulfill({
        json: ready
          ? {
              ...result,
              mediaTranscripts: [
                {
                  ...job,
                  state: "complete",
                  phase: "done",
                  text: "Speech arrived automatically.",
                  segments: [
                    {
                      start: 1,
                      duration: 2,
                      text: "Speech arrived automatically.",
                    },
                  ],
                  completedChunks: 1,
                  capturedAt: new Date().toISOString(),
                },
              ],
            }
          : result,
      }),
    );
    await extract(page);
    await expect(
      page.getByRole("button", { name: "Cancel speech", exact: true }),
    ).toBeVisible();
    ready = true;
    await expect(
      page.getByRole("button", { name: "Cancel speech", exact: true }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Transcript", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Download SRT", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Speech arrived automatically.", { exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `data/verification/speech-${width}.png`,
      fullPage: true,
    });
  });
}

test("shows no audio without disabling metadata/downloads and lets the user choose concurrency", async ({
  page,
}) => {
  const result = fixture();
  result.transcript = {
    ...result.transcript,
    state: "unavailable",
    text: null,
    segments: [],
  };
  result.mediaTranscripts = [
    transcriptionSchema.parse({
      id: "no-audio",
      extractionId: result.id,
      assetId: "fixture-video",
      state: "no_audio",
      phase: "done",
      captionState: "unavailable",
      audioState: "no_audio",
      method: null,
      provider: null,
      model: null,
      language: null,
      text: null,
      segments: [],
      completedChunks: 0,
      totalChunks: 0,
      reason: "This media has no audio stream.",
      errorCode: null,
      createdAt: new Date().toISOString(),
      capturedAt: null,
    }),
  ];
  await setup(page, result);
  // A distinct fetched value proves initial settings have committed before edit.
  let selected = 3;
  await page.route("**/api/speech/settings", (route) => {
    if (route.request().method() === "POST")
      selected = route.request().postDataJSON().concurrency;
    return route.fulfill({ json: { concurrency: selected } });
  });
  await page.getByRole("button", { name: "Options", exact: true }).click();
  await expect(
    page.getByLabel("Speech jobs in parallel", { exact: true }),
  ).toHaveValue("3");
  await page.getByLabel("Speech jobs in parallel", { exact: true }).fill("8");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(
    page.getByText("Saved for this server session.", { exact: true }),
  ).toBeVisible();
  expect(selected).toBe(8);
  await extract(page);
  await expect(
    page.getByText("This media has no audio stream.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Download MP4", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Retry speech", exact: true }),
  ).toHaveCount(0);
});
async function extract(
  page: Page,
  url = "https://www.youtube.com/watch?v=jNQXAC9IVRw",
) {
  await page.getByLabel("Media URL", { exact: true }).fill(url);
  await page.getByRole("button", { name: "Extract", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Extraction result" }),
  ).toBeVisible();
}
test("shows the served revision at phone and desktop widths", async ({
  page,
}, testInfo) => {
  await setup(page, fixture());
  await page.route("**/api/deployment", (route) =>
    route.fulfill({
      json: {
        label: "Media Extractor",
        pr: 12,
        sha: "a".repeat(40),
        prUrl: "https://github.com/example/project/pull/12",
        expiresAt: "2026-11-12T12:00:00Z",
      },
    }),
  );
  await page.reload();
  await expect(
    page.getByRole("group", { name: "Preview revision" }),
  ).toBeVisible();
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByLabel("Preview revision")).toContainText(
      "Media Extractor preview",
    );
    await expect(page.getByLabel("Preview revision")).toContainText("aaaaaaaa");
    await expect(page.getByRole("link", { name: "PR #12" })).toHaveAttribute(
      "href",
      "https://github.com/example/project/pull/12",
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath(`general-preview-${width}.png`),
      fullPage: true,
    });
  }
});
test("uses a monochrome theme, respects the system and remembers the selected mode", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await setup(page, fixture());
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(
    page.getByRole("heading", { name: "Media Extractor Tool", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Switch to light mode" }).click();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  const paper = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d")!;
    context.fillStyle = getComputedStyle(document.body).backgroundColor;
    context.fillRect(0, 0, 1, 1);
    return Array.from(context.getImageData(0, 0, 1, 1).data);
  });
  expect(paper).toEqual([255, 255, 255, 255]);
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});
test("places the source above a long title and offers the exact thumbnail next to MP4", async ({
  page,
}) => {
  const result = fixture();
  result.title = "A long source title ".repeat(12);
  await setup(page, result);
  await extract(page);
  const source = page.getByRole("link", { name: "Open on YouTube" });
  await expect(source).toHaveAttribute("href", result.canonicalUrl);
  const sourceBox = await source.boundingBox();
  const headingBox = await page
    .getByRole("heading", { name: result.title.trim(), exact: true })
    .boundingBox();
  expect(sourceBox!.y + sourceBox!.height).toBeLessThanOrEqual(headingBox!.y);
  const thumbnail = page.getByRole("button", {
    name: "Download thumbnail",
    exact: true,
  });
  const thumbnailBox = await thumbnail.boundingBox();
  const mp4Box = await page
    .getByRole("button", { name: "Download MP4", exact: true })
    .boundingBox();
  expect(Math.abs(thumbnailBox!.y - mp4Box!.y)).toBeLessThan(5);
  let requested: Record<string, unknown> = {};
  const job = downloadSchema.parse({
    id: "thumbnail-job",
    extractionId: result.id,
    assetId: result.assets[0].id,
    quality: "best",
    state: "running",
    progress: null,
    error: null,
    fileAssetId: null,
    mime: null,
    size: null,
    width: null,
    height: null,
    codecs: null,
    createdAt: new Date().toISOString(),
  });
  await page.route("**/api/downloads", (route) => {
    requested = route.request().postDataJSON();
    return route.fulfill({ json: job });
  });
  await page.route("**/api/downloads/thumbnail-job", (route) =>
    route.fulfill({ json: job }),
  );
  await thumbnail.click();
  expect(requested).toEqual({
    extractionId: result.id,
    assetId: result.assets[0].id,
  });
  await expect(
    page.getByRole("button", { name: "Download MP4", exact: true }),
  ).toBeEnabled();
});
test("sends only the app origin as the embedded player referrer", async ({
  page,
  baseURL,
}) => {
  const origin = new URL(baseURL!).origin;
  await setup(page, fixture());
  await page.goto("/?private=never-send-this-path");
  let referer: string | undefined;
  await page.route(
    "https://www.youtube-nocookie.com/embed/**",
    async (route) => {
      referer = (await route.request().allHeaders()).referer;
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Player fixture</title>",
      });
    },
  );
  await extract(page);
  await page.getByRole("button", { name: "Play video", exact: true }).click();
  await expect.poll(() => referer).toBe(`${origin}/`);
  const frame = page.getByTitle("YouTube video preview");
  await expect(frame).toHaveAttribute(
    "referrerpolicy",
    "strict-origin-when-cross-origin",
  );
  expect(
    new URL((await frame.getAttribute("src"))!).searchParams.get("origin"),
  ).toBe(origin);
});
test("copies full text, expands timestamps, inspects every field and exports JSON", async ({
  page,
}) => {
  const result = fixture();
  result.description =
    "Beginning of the full description.\n" +
    "Long description content. ".repeat(150) +
    "\nFinal line retained.";
  result.providerData = {
    fixture: true,
    message: "<script>untrusted text</script>",
  };
  await setup(page, result);
  await page.getByRole("button", { name: "Options", exact: true }).click();
  await page
    .getByRole("checkbox", { name: "Include sanitized provider JSON" })
    .check();
  await extract(page);
  await expect(
    page.getByRole("button", { name: "Copy complete description" }),
  ).not.toBeVisible();
  await page.getByRole("button", { name: "Description", exact: true }).click();
  await page.getByRole("button", { name: "Copy complete description" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    result.description,
  );
  await expect(
    page.getByRole("button", { name: "Transcript", exact: true }),
  ).toHaveAttribute("aria-expanded", "false");
  await expect(
    page.getByRole("button", { name: "Copy complete transcript" }),
  ).not.toBeVisible();
  await page.getByRole("button", { name: "Transcript", exact: true }).click();
  await page.getByRole("button", { name: "Copy complete transcript" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    result.transcript.text,
  );
  await page.getByRole("button", { name: "Timestamps", exact: true }).click();
  await expect(page.getByText("0:10", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Details", exact: true }).click();
  await page.getByRole("button", { name: "All extracted fields" }).click();
  await expect(
    page.getByRole("cell", { name: "counts.views", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Provider JSON", exact: true })
    .click();
  await expect(page.locator("pre")).toContainText(
    "<script>untrusted text</script>",
  );
  await page.getByRole("button", { name: "Copy complete JSON" }).click();
  expect(
    JSON.parse(await page.evaluate(() => navigator.clipboard.readText())),
  ).toEqual(result);
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download JSON", exact: true })
    .click();
  expect((await download).suggestedFilename()).toMatch(/\.json$/);
});
test("rejects unsupported URLs before a network extraction", async ({
  page,
}) => {
  let requests = 0;
  await setup(page, fixture());
  await page.route("**/api/extractions", (route) => {
    requests++;
    return route.abort();
  });
  await page
    .getByLabel("Media URL", { exact: true })
    .fill("https://127.0.0.1/private");
  await page.getByRole("button", { name: "Extract", exact: true }).click();
  await expect(page.getByLabel("Media URL", { exact: true })).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  expect(requests).toBe(0);
});
test("accepts only the verified custom Substack publication in the browser", async ({
  page,
}) => {
  const result = fixture("post");
  await setup(page, result);
  let requests = 0;
  await page.route("**/api/extractions", (route) => {
    requests++;
    return route.fulfill({ json: result });
  });
  await extract(page, "https://www.thebulwark.com/p/join-me-on-notes");
  expect(requests).toBe(1);
  await page
    .getByLabel("Media URL", { exact: true })
    .fill("https://evil.thebulwark.com/p/join-me-on-notes");
  await page.getByRole("button", { name: "Extract", exact: true }).click();
  await expect(page.getByLabel("Media URL", { exact: true })).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  expect(requests).toBe(1);
});
test("labels publicly offered paid audio as a preview", async ({ page }) => {
  const result = fixture("post");
  result.platform = "substack";
  result.assets = [
    {
      id: "preview-audio",
      kind: "audio",
      source: {
        id: "audio:219474705:225045e8-2db5-4add-9e42-b2ab091bc740",
        owner: "root",
      },
      url: "https://api.substack.com/api/v1/audio/upload/225045e8-2db5-4add-9e42-b2ab091bc740/src",
      width: null,
      height: null,
      alt: "Public podcast preview audio",
      mime: null,
      actions: ["download"],
    },
  ];
  await setup(page, result);
  await extract(page, "https://substack.com/home/post/p-219474705");
  await expect(
    page.getByRole("button", { name: "Download public preview audio" }),
  ).toBeVisible();
});

test("shows separate video and audio speech failures and retries the selected owner", async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  page.on("console", (entry) => {
    if (entry.type() === "error") consoleErrors.push(entry.text());
  });
  const result = fixture("post");
  result.platform = "substack";
  result.assets = [
    {
      id: "video-one",
      kind: "video",
      source: {
        id: "video:1:4778846d-d0c9-49a1-9785-dfba2bd44e62",
        owner: "root",
      },
      url: null,
      width: null,
      height: null,
      alt: null,
      mime: "video/mp4",
      actions: ["download"],
    },
    {
      id: "audio-one",
      kind: "audio",
      source: {
        id: "audio:1:4778846d-d0c9-49a1-9785-dfba2bd44e62",
        owner: "root",
      },
      url: null,
      width: null,
      height: null,
      alt: null,
      mime: "audio/mpeg",
      actions: ["download"],
    },
  ];
  const job = (assetId: string) =>
    transcriptionSchema.parse({
      id: `job-${assetId}`,
      extractionId: result.id,
      assetId,
      state: "failed",
      phase: "done",
      captionState: "unavailable",
      audioState: "failed",
      method: "speech",
      provider: "groq",
      model: "whisper-large-v3-turbo",
      language: null,
      text: null,
      segments: [],
      completedChunks: 0,
      totalChunks: 0,
      reason: `${assetId} failed`,
      errorCode: "provider_failed",
      createdAt: new Date().toISOString(),
      capturedAt: null,
    });
  result.mediaTranscripts = [job("video-one"), job("audio-one")];
  await setup(page, result);
  let retried = "";
  await page.route("**/api/transcriptions", async (route) => {
    retried = (route.request().postDataJSON() as { assetId: string }).assetId;
    await route.fulfill({ json: job(retried) });
  });
  await page.route(`**/api/extractions/${result.id}`, (route) =>
    route.fulfill({ json: result }),
  );
  await extract(page, "https://example.substack.com/p/mixed");
  await expect(page.getByText("video-one failed")).toBeVisible();
  await expect(page.getByText("audio-one failed")).toBeVisible();
  await page.getByRole("button", { name: "Retry audio speech" }).click();
  expect(retried).toBe("audio-one");
  await page.route("**/api/transcriptions", (route) =>
    route.fulfill({ status: 503, json: { error: "Provider unavailable." } }),
  );
  await page.getByRole("button", { name: "Retry audio speech" }).click();
  await expect(page.getByRole("alert")).toContainText("Provider unavailable.");
  for (const [width, theme] of [
    [375, "dark"],
    [1440, "light"],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: theme });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `data/verification/substack-mixed-speech-${width}.png`,
      fullPage: true,
    });
  }
  expect(consoleErrors).toEqual([
    "Failed to load resource: the server responded with a status of 503 (Service Unavailable)",
  ]);
});
for (const audioState of ["queued", "unavailable", "cancelled"] as const) {
  test(`keeps video text out of selected ${audioState} audio`, async ({
    page,
  }) => {
    const result = fixture("post", 0);
    result.platform = "substack";
    result.transcript = {
      ...fixture().transcript,
      text: "Video-only source words.",
      segments: [],
    };
    result.assets = [
      {
        id: "video-one",
        kind: "video",
        source: { id: "video:1:one", owner: "root" },
        url: null,
        width: null,
        height: null,
        alt: null,
        mime: "video/mp4",
        actions: ["download"],
      },
      {
        id: "audio-one",
        kind: "audio",
        source: { id: "audio:1:one", owner: "root" },
        url: null,
        width: null,
        height: null,
        alt: null,
        mime: null,
        actions: ["download"],
      },
    ];
    const job = (
      assetId: string,
      state: typeof audioState | "complete",
      text: string | null,
    ) =>
      transcriptionSchema.parse({
        id: `job-${assetId}`,
        extractionId: result.id,
        assetId,
        state,
        phase: state === "queued" ? "queued" : "done",
        captionState: "unavailable",
        audioState: "available",
        method: "speech",
        provider: "groq",
        model: "whisper-large-v3-turbo",
        language: "en",
        text,
        segments: [],
        completedChunks: 0,
        totalChunks: 0,
        reason: null,
        errorCode: null,
        createdAt: new Date().toISOString(),
        capturedAt: null,
      });
    result.mediaTranscripts = [
      job("video-one", "complete", "Video-only source words."),
      job("audio-one", audioState, null),
    ];
    await setup(page, result);
    await page.route(`**/api/extractions/${result.id}`, (route) =>
      route.fulfill({ json: result }),
    );
    await extract(page, "https://example.substack.com/p/mixed");
    await page.getByRole("button", { name: "Transcript", exact: true }).click();
    await page.getByRole("button", { name: "Audio transcript" }).click();
    await expect(
      page.getByText("Video-only source words.", { exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Copy complete transcript" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Download text" }),
    ).toHaveCount(0);
    if (audioState === "unavailable")
      await page.screenshot({
        path: "data/verification/substack-audio-provenance-unavailable.png",
        fullPage: true,
      });
    await page.getByRole("button", { name: "Video transcript" }).click();
    await page.getByRole("button", { name: "Transcript", exact: true }).click();
    await expect(
      page.getByText("Video-only source words.", { exact: true }),
    ).toBeVisible();
    if (audioState === "queued") return;
    result.mediaTranscripts[1] = job(
      "audio-one",
      "complete",
      "Audio-own words.",
    );
    await page.route("**/api/transcriptions**", (route) =>
      route.fulfill({ json: result.mediaTranscripts![1] }),
    );
    await page.getByRole("button", { name: "Audio transcript" }).click();
    await page
      .getByRole("button", {
        name: "Retry audio speech",
      })
      .click();
    await page.getByRole("button", { name: "Transcript", exact: true }).click();
    await expect(
      page.getByText("Audio-own words.", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Video-only source words.", { exact: true }),
    ).toHaveCount(0);
  });
}
test("keeps successful metadata when the next extraction fails", async ({
  page,
}) => {
  await setup(page, fixture());
  await extract(page);
  await page.route("**/api/extractions", (route) =>
    route.fulfill({
      status: 502,
      json: { error: "Provider unavailable. Try another public link." },
    }),
  );
  await page.getByRole("button", { name: "Extract", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Provider unavailable");
  await expect(
    page.getByRole("heading", { name: "Fixture: extraction workspace" }),
  ).toBeVisible();
});
test("previews a carousel image and cancels only the selected image download", async ({
  page,
}) => {
  const result = fixture("post", 3);
  let selected = "";
  const job = downloadSchema.parse({
    id: "job-test",
    extractionId: result.id,
    assetId: result.assets[1].id,
    state: "running",
    progress: null,
    error: null,
    fileAssetId: null,
    mime: null,
    size: null,
    width: null,
    height: null,
    codecs: null,
    createdAt: new Date().toISOString(),
  });
  await setup(page, result);
  await page.route("**/api/downloads", (route) => {
    selected = route.request().postDataJSON().assetId;
    return route.fulfill({ json: job });
  });
  await page.route("**/api/downloads/job-test", (route) =>
    route.fulfill({ json: job }),
  );
  await page.route("**/api/downloads/job-test/cancel", (route) =>
    route.fulfill({ json: { ...job, state: "cancelled" } }),
  );
  await extract(page, result.canonicalUrl);
  await page
    .getByRole("button", { name: "Preview image 2", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("heading", { name: "Image preview" }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Download", exact: true }).click();
  expect(selected).toBe(result.assets[1].id);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog.getByText("Cancelled", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Fixture: extraction workspace" }),
  ).toBeVisible();
});
test("preserves text after download failure and displays partial-caption reasons", async ({
  page,
}) => {
  const result = fixture();
  result.transcript = {
    ...result.transcript,
    state: "failed",
    text: null,
    segments: [],
    reason: "Caption provider unavailable.",
  };
  result.diagnostics.partialFailures = ["Captions could not be read."];
  await setup(page, result);
  await page.route("**/api/downloads", (route) =>
    route.fulfill({
      status: 503,
      json: { error: "Video dependency unavailable." },
    }),
  );
  await extract(page);
  await page.getByRole("button", { name: "Transcript", exact: true }).click();
  await expect(
    page.getByText("Caption provider unavailable.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Download MP4", exact: true }).click();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "Video dependency unavailable." }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Description", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Copy complete description" }),
  ).toBeVisible();
});
for (const width of [320, 375, 414, 768, 1440]) {
  test(`fits ${width}px with long data and keyboard-accessible image preview`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const result = fixture("post", 3);
    result.title =
      "A very long extracted title " + "UnbrokenLongWord".repeat(15);
    await setup(page, result);
    await extract(page, result.canonicalUrl);
    await page.getByRole("button", { name: "Details", exact: true }).click();
    await page.getByRole("button", { name: "All extracted fields" }).click();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    const preview = page.getByRole("button", {
      name: "Preview image 1",
      exact: true,
    });
    await preview.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.keyboard.press("Escape");
    await expect(preview).toBeFocused();
  });
}

test("selects video quality and initiates the completed download automatically once", async ({
  page,
}) => {
  const result = fixture();
  let requestedQuality = "";
  let downloads = 0;
  page.on("download", () => {
    downloads++;
  });
  const job = downloadSchema.parse({
    id: "job-quality",
    extractionId: result.id,
    assetId: "fixture-video",
    quality: "720p",
    state: "running",
    progress: null,
    error: null,
    fileAssetId: null,
    mime: null,
    size: null,
    width: null,
    height: null,
    codecs: null,
    createdAt: new Date().toISOString(),
  });
  await setup(page, result);
  await page.route("**/api/downloads", (route) => {
    requestedQuality = route.request().postDataJSON().quality;
    return route.fulfill({ json: job });
  });
  await page.route("**/api/downloads/job-quality", (route) =>
    route.fulfill({
      json: {
        ...job,
        state: "completed",
        fileAssetId: "file-quality",
        mime: "video/mp4",
        size: 1000,
        width: 1280,
        height: 720,
        codecs: "h264,aac",
      },
    }),
  );
  await extract(page);
  await expect(
    page.getByRole("button", { name: "Details", exact: true }),
  ).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("combobox", { name: "Video quality" }).click();
  await page.getByRole("option", { name: "720p", exact: true }).click();
  const saved = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download MP4", exact: true }).click();
  expect(requestedQuality).toBe("720p");
  expect((await saved).url()).toContain(
    "/api/assets/file-quality?mode=download",
  );
  await expect(
    page.getByRole("button", { name: "Save again", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("720p · 1 KB", { exact: true })).toBeVisible();
  expect(downloads).toBe(1);
  await page.getByRole("button", { name: "Description", exact: true }).click();
  expect(downloads).toBe(1);
});

test("stops expired download polling and unlocks quality after an ordinary retry", async ({
  page,
}) => {
  const result = fixture();
  let polls = 0;
  const job = downloadSchema.parse({
    id: "job-expired",
    extractionId: result.id,
    assetId: "fixture-video",
    quality: "720p",
    state: "running",
    progress: null,
    error: null,
    fileAssetId: null,
    mime: null,
    size: null,
    width: null,
    height: null,
    codecs: null,
    createdAt: new Date().toISOString(),
  });
  await setup(page, result);
  await page.route("**/api/downloads", (route) => route.fulfill({ json: job }));
  await page.route("**/api/downloads/job-expired", (route) => {
    polls++;
    return route.fulfill({
      status: polls === 1 ? 503 : 404,
      json: {
        error: polls === 1 ? "Temporarily unavailable." : "Download not found.",
      },
    });
  });
  await extract(page);
  await expect(
    page.getByRole("combobox", { name: "Video quality" }),
  ).toContainText("720p");
  await page.getByRole("button", { name: "Download MP4", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Cancel", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Download expired. Extract the link again.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("combobox", { name: "Video quality" }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Retry download", exact: true }),
  ).toBeVisible();
  expect(polls).toBe(2);
});
