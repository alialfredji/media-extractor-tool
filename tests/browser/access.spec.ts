import { test, expect } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { createHttpApp } from "../../apps/server/src/http";
import type { ExtractionService } from "../../apps/server/src/service";
import { resolve } from "node:path";
import { createServer } from "node:https";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

// Secrets exist only in memory. Disable automatic captures even on failure.
test.use({ trace: "off", screenshot: "off", video: "off" });

test("private link gates fresh browsers and survives refresh, navigation and download", async ({
  browser,
}) => {
  const token = randomBytes(32).toString("base64url");
  const certificates = mkdtempSync(join(tmpdir(), "preview-tls-"));
  const key = join(certificates, "key.pem"),
    cert = join(certificates, "cert.pem");
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      key,
      "-out",
      cert,
      "-subj",
      "/CN=localhost",
      "-days",
      "1",
    ],
    { stdio: "ignore" },
  );
  const server = createServer({
    key: readFileSync(key),
    cert: readFileSync(cert),
  });
  server.listen(0, "127.0.0.1");
  await new Promise<void>((done) => server.once("listening", done));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No listener");
  const origin = "https://localhost:" + address.port;
  const service = {
    health: async () => ({ ok: true }),
    readAsset: async () => ({
      kind: "bytes",
      mime: "image/jpeg",
      bytes: Buffer.from("fixture-image"),
      size: 13,
    }),
  } as unknown as ExtractionService;
  const options = {
    access: { token, expiresAt: Date.now() + 60000 },
    publicOrigin: origin,
    webDir: resolve("apps/web/dist"),
  };
  let app = createHttpApp(service, options);
  server.on("request", app);
  const context = await browser.newContext({
    acceptDownloads: true,
    ignoreHTTPSErrors: true,
  });
  try {
    const page = await context.newPage();
    await page.goto(origin);
    await expect(
      page.getByRole("heading", { name: "Private preview" }),
    ).toBeVisible();
    expect(
      await page.evaluate(async () => (await fetch("/api/deployment")).status),
    ).toBe(401);
    // Navigation arguments and post bodies must never enter traces or assertion output.
    await page.goto(origin + "/entry");
    await page.evaluate((value) => {
      location.replace("/#access=" + value);
    }, "bad");
    await expect(page.locator("#access-status")).toContainText(
      "invalid or expired",
    );
    expect(
      await page.evaluate(() => location.hash === "").catch(() => false),
    ).toBe(true);
    await page.goto(origin + "/entry");
    await page.evaluate((value) => {
      location.replace("/#access=" + value);
    }, token);
    await expect(
      page.getByRole("heading", { name: "Private preview" }),
    ).toHaveCount(0);
    expect(await page.evaluate(() => location.hash === "")).toBe(true);
    expect(
      await page.evaluate(async () => (await fetch("/api/deployment")).status),
    ).toBe(200);
    const cookies = await context.cookies();
    expect(cookies.length).toBe(1);
    expect(
      cookies.every(
        (c) =>
          c.httpOnly &&
          c.secure &&
          c.sameSite === "Strict" &&
          c.value !== token,
      ),
    ).toBe(true);
    app = createHttpApp(service, options);
    server.removeAllListeners("request");
    server.on("request", app);
    await page.reload();
    expect(
      await page.evaluate(async () => (await fetch("/api/deployment")).status),
    ).toBe(200);
    await page.goto(origin + "/review");
    expect(
      await page.evaluate(async () =>
        (await fetch("/api/assets/image?mode=download")).text(),
      ),
    ).toBe("fixture-image");
    // Instrument module execution with a boolean only; never capture the fragment.
    const moduleObservations: boolean[] = [];
    await page.exposeFunction(
      "recordModuleFragment",
      (sawFragment: boolean) => {
        moduleObservations.push(sawFragment);
      },
    );
    await page.route("**/assets/*.js", async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        body:
          'Reflect.set(window, "moduleSawAccessFragment", location.hash !== ""); await window.recordModuleFragment(location.hash !== "");\n' +
          (await response.text()),
      });
    });
    for (const entrypoint of ["/index.html", "/%69ndex%2ehtml"]) {
      await test.step(`existing cookie clears fragment before modules at ${entrypoint}`, async () => {
        await page.goto(origin + "/entry");
        moduleObservations.length = 0;
        await page.evaluate(
          ({ path, value }) => {
            location.replace(path + "#access=" + value);
          },
          { path: entrypoint, value: token },
        );
        await expect
          .poll(async () =>
            page
              .evaluate(
                (path) =>
                  (location.pathname === path || location.pathname === "/") &&
                  Reflect.has(window, "moduleSawAccessFragment"),
                entrypoint,
              )
              .catch(() => false),
          )
          .toBe(true);
        await expect(
          page.getByRole("heading", { name: "Media Extractor Tool" }),
        ).toBeVisible();
        expect.soft(await page.evaluate(() => location.hash === "")).toBe(true);
        expect
          .soft(
            moduleObservations.length > 0 &&
              moduleObservations.every((sawFragment) => !sawFragment),
          )
          .toBe(true);
      });
    }
    await page.goto(origin + "/entry");
    await page.evaluate((value) => {
      location.replace("/#access=" + value);
    }, token);
    await expect
      .poll(async () =>
        page.evaluate(() => location.hash === "").catch(() => false),
      )
      .toBe(true);
    await page.waitForLoadState("networkidle");
    const downloadEvent = page.waitForEvent("download");
    await page.evaluate(() => {
      const link = document.createElement("a");
      link.href = "/api/assets/image?mode=download";
      link.download = "fixture.jpg";
      link.click();
    });
    const download = await downloadEvent;
    expect(await download.failure()).toBeNull();
    await expect(
      page.getByRole("heading", { name: "Media Extractor Tool" }),
    ).toBeVisible();
    expect(await page.evaluate(() => location.hash === "")).toBe(true);
    // Only capture the authenticated, fragment-free application.
    await page.screenshot({ path: "test-results/private-access-desktop.png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: "test-results/private-access-phone.png" });
    await page.evaluate((value) => {
      location.hash = "access=" + value;
    }, token);
    await expect
      .poll(async () =>
        page.evaluate(() => location.hash === "").catch(() => false),
      )
      .toBe(true);
    const fresh = await browser.newContext({ ignoreHTTPSErrors: true });
    const freshPage = await fresh.newPage();
    await freshPage.goto(origin);
    await expect(
      freshPage.getByRole("heading", { name: "Private preview" }),
    ).toBeVisible();
    await freshPage.goto(origin + "/entry");
    await freshPage.evaluate((value) => {
      location.replace("/#access=" + value);
    }, "z".repeat(43));
    await expect(freshPage.locator("#access-status")).toContainText(
      "invalid or expired",
    );
    expect((await fresh.cookies()).length).toBe(0);
    options.access.expiresAt = Date.now() - 1;
    app = createHttpApp(service, options);
    server.removeAllListeners("request");
    server.on("request", app);
    await freshPage.goto(origin + "/entry");
    await freshPage.evaluate((value) => {
      location.replace("/#access=" + value);
    }, token);
    await expect
      .poll(async () =>
        freshPage.evaluate(() => location.hash === "").catch(() => false),
      )
      .toBe(true);
    await expect(freshPage.locator("#access-status")).toContainText(
      "invalid or expired",
    );
    await fresh.close();
  } finally {
    await context.close();
    rmSync(certificates, { recursive: true, force: true });
    await new Promise<void>((done) => {
      server.close(() => done());
      server.closeAllConnections();
    });
  }
});
