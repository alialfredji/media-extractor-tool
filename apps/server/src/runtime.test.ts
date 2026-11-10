import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runtimeConfig } from "./runtime";
import { previewAccess } from "./access";
import express from "express";
import { createHttpApp } from "./http";
import { get } from "node:http";
import type { ExtractionService } from "./service";

const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  await Promise.all(cleanup.splice(0).map((fn) => fn()));
});
const token = "a".repeat(43);
function rawStatus(url: string, headers: Record<string, string>) {
  return new Promise<number | undefined>((resolve, reject) => {
    get(url, { headers }, (response) => {
      response.resume();
      resolve(response.statusCode);
    }).on("error", reject);
  });
}
async function endpoint(app: express.Express) {
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  cleanup.push(
    () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  );
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No listener");
  return `http://127.0.0.1:${address.port}`;
}

describe("preview configuration and authentication", () => {
  it("retains local defaults and refuses incomplete public operation", async () => {
    expect(runtimeConfig({}, "/app")).toMatchObject({
      host: "127.0.0.1",
      port: 4310,
      dataDir: "/app/data/artifacts",
      access: undefined,
    });
    for (const env of [
      { EXTRACTOR_HOST: "0.0.0.0" },
      { EXTRACTOR_PORT: "0" },
      { EXTRACTOR_DATA_DIR: "relative" },
      { EXTRACTOR_PUBLIC_ORIGIN: "https://a.example/path" },
      { EXTRACTOR_PUBLIC_ORIGIN: "http://a.example" },
      { EXTRACTOR_EXPIRES_AT: "not a date" },
    ])
      expect(() => runtimeConfig(env, "/app")).toThrow();
    const dir = await mkdtemp(join(tmpdir(), "preview-runtime-"));
    cleanup.push(() => rm(dir, { recursive: true, force: true }));
    const file = join(dir, "token");
    await writeFile(file, token);
    expect(
      runtimeConfig(
        {
          EXTRACTOR_HOST: "0.0.0.0",
          EXTRACTOR_PUBLIC_ORIGIN: "https://extractor.example",
          EXTRACTOR_TOKEN_FILE: file,
          EXTRACTOR_EXPIRES_AT: new Date(Date.now() + 60000).toISOString(),
          EXTRACTOR_EGRESS_PROXY: "http://egress:3128",
          EXTRACTOR_REVISION: "a".repeat(40),
          EXTRACTOR_PR: "12",
        },
        "/app",
      ).deployment,
    ).toMatchObject({ platform: "YouTube", pr: 12 });
    expect(
      runtimeConfig(
        {
          EXTRACTOR_REVISION: "a".repeat(40),
          EXTRACTOR_PR: "17",
          EXTRACTOR_PREVIEW_PLATFORM: "LinkedIn",
        },
        "/app",
      ).deployment,
    ).toMatchObject({ platform: "LinkedIn", pr: 17 });
    expect(() =>
      runtimeConfig({ EXTRACTOR_PREVIEW_PLATFORM: "invalid\nlabel" }, "/app"),
    ).toThrow(/platform/);
  });

  it("protects UI, API, MCP and bytes with Basic or Bearer; rejects URL tokens and expiry", async () => {
    const app = express();
    app.use(previewAccess({ token }));
    app.use((_req, res) => res.send("protected bytes"));
    const url = await endpoint(app);
    for (const path of [
      "/",
      "/api/health",
      "/mcp",
      "/api/assets/file?token=" + token,
    ]) {
      const response = await fetch(url + path);
      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toContain("Basic");
    }
    for (const authorization of [
      "Bearer " + token,
      "Basic " + Buffer.from("preview:" + token).toString("base64"),
    ])
      expect(
        await (await fetch(url, { headers: { authorization } })).text(),
      ).toBe("protected bytes");
    expect(
      (await fetch(url, { headers: { authorization: "Bearer wrong" } })).status,
    ).toBe(401);
    const expired = express();
    expired.use(previewAccess({ token, expiresAt: Date.now() - 1 }));
    expect(
      (
        await fetch(await endpoint(expired), {
          headers: { authorization: "Bearer " + token },
        })
      ).status,
    ).toBe(410);
  });

  it("uses an explicit HTTPS origin without trusting forwarded headers or localhost", async () => {
    const service = {
      health: async () => ({ ok: true }),
    } as unknown as ExtractionService;
    const origin = "https://extractor.example";
    const url = await endpoint(
      createHttpApp(service, {
        publicOrigin: origin,
        access: { token },
        allowDevOrigins: false,
        deployment: { platform: "YouTube", pr: 12, sha: "a".repeat(40) },
      }),
    );
    const headers = {
      Host: "extractor.example",
      Authorization: "Bearer " + token,
      Origin: origin,
    };
    expect(await rawStatus(url + "/api/deployment", headers)).toBe(200);
    expect(
      await rawStatus(url + "/api/health", {
        ...headers,
        Origin: "http://127.0.0.1:5173",
      }),
    ).toBe(403);
    expect(
      await rawStatus(url + "/api/health", {
        Authorization: "Bearer " + token,
        "X-Forwarded-Host": "extractor.example",
      }),
    ).toBe(403);
    expect(
      await rawStatus(url + "/api/health", { Host: "extractor.example" }),
    ).toBe(401);
  });
});
