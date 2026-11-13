import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runtimeConfig } from "./runtime";
import express from "express";
import { createHttpApp } from "./http";
import { request } from "node:http";
import type { ExtractionService } from "./service";

const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  await Promise.all(cleanup.splice(0).map((fn) => fn()));
});
const token = "a".repeat(43);
function rawStatus(
  url: string,
  headers: Record<string, string>,
  body?: string,
) {
  return new Promise<number | undefined>((resolve, reject) => {
    const req = request(
      url,
      { headers, method: body === undefined ? "GET" : "POST" },
      (response) => {
        response.resume();
        resolve(response.statusCode);
      },
    ).on("error", reject);
    req.end(body);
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
  it("derives a separate HTTPS resource origin only from a valid trusted preview host", async () => {
    expect(
      runtimeConfig(
        { PREVIEW_PUBLIC_HOST: "preview.trycloudflare.com" },
        "/app",
      ),
    ).toMatchObject({
      host: "127.0.0.1",
      publicOrigin: undefined,
      resourceOrigin: "https://preview.trycloudflare.com",
      access: undefined,
    });
    for (const value of [
      "",
      "localhost",
      "127.0.0.1",
      "0.0.0.0",
      "private.local",
      "a.localhost",
      "http://preview.example",
      "preview.example:443",
      "preview.example:8443",
      "user@preview.example",
      "preview.example/path",
      "preview.example?x=1",
      "preview.example#fragment",
      "preview..example",
      "-bad.example",
      "preview.example.",
    ])
      expect(() =>
        runtimeConfig({ PREVIEW_PUBLIC_HOST: value }, "/app"),
      ).toThrow(/PREVIEW_PUBLIC_HOST/);
    expect(() =>
      runtimeConfig(
        {
          PREVIEW_PUBLIC_HOST: "preview.example",
          EXTRACTOR_PUBLIC_ORIGIN: "https://public.example",
        },
        "/app",
      ),
    ).toThrow(/Remote operation/);
    const service = {
      health: async () => ({ ok: true }),
    } as unknown as ExtractionService;
    expect(() =>
      createHttpApp(service, { resourceOrigin: "http://preview.example" }),
    ).toThrow(/resource origin/i);
    expect(() =>
      createHttpApp(service, { resourceOrigin: "https://127.0.0.1" }),
    ).toThrow(/resource origin/i);
    const local = await endpoint(
      createHttpApp(service, { resourceOrigin: "https://preview.example" }),
    );
    expect(
      await rawStatus(local + "/api/health", {
        Host: "preview.example",
        "X-Forwarded-Host": "127.0.0.1",
      }),
    ).toBe(403);
    expect(
      await rawStatus(local + "/api/health", {
        Host: new URL(local).host,
        "X-Forwarded-Host": "spoofed.example",
      }),
    ).toBe(200);
  });
  it("publishes gateway artifact URLs while keeping the API loopback-only", () => {
    expect(
      runtimeConfig({ PREVIEW_PUBLIC_HOST: "private-preview.example" }, "/app"),
    ).toMatchObject({
      host: "127.0.0.1",
      publicOrigin: undefined,
      resourceOrigin: "https://private-preview.example",
    });
    for (const value of [
      "localhost",
      "127.0.0.1",
      "user@preview.example",
      "preview.example/path",
      "preview.example:444",
      "preview.example?token=value",
    ]) {
      expect(() =>
        runtimeConfig({ PREVIEW_PUBLIC_HOST: value }, "/app"),
      ).toThrow();
    }
    expect(() =>
      runtimeConfig(
        { PREVIEW_PUBLIC_HOST: "preview.example", EXTRACTOR_HOST: "0.0.0.0" },
        "/app",
      ),
    ).toThrow(/Remote operation requires/);
  });
  it("validates server-only download limits and retains the local default", () => {
    expect(runtimeConfig({}, "/app")).toMatchObject({
      maxDownloadBytes: 512 * 1024 ** 2,
    });
    expect(
      runtimeConfig({ EXTRACTOR_MAX_DOWNLOAD_BYTES: "134217728" }, "/app"),
    ).toMatchObject({ maxDownloadBytes: 128 * 1024 ** 2 });
    for (const value of [
      "",
      "0",
      "-1",
      "NaN",
      "Infinity",
      "1.5",
      "536870913",
      "9007199254740992",
    ])
      expect(() =>
        runtimeConfig({ EXTRACTOR_MAX_DOWNLOAD_BYTES: value }, "/app"),
      ).toThrow(/EXTRACTOR_MAX_DOWNLOAD_BYTES/);
    expect(() =>
      runtimeConfig(
        {
          EXTRACTOR_MAX_ARTIFACT_BYTES: String(64 * 1024 ** 2),
          EXTRACTOR_MAX_DOWNLOAD_BYTES: String(32 * 1024 ** 2 + 1),
        },
        "/app",
      ),
    ).toThrow(/download|DOWNLOAD/);
    expect(
      runtimeConfig(
        {
          EXTRACTOR_MAX_ARTIFACT_BYTES: String(64 * 1024 ** 2),
          EXTRACTOR_MAX_DOWNLOAD_BYTES: String(32 * 1024 ** 2),
        },
        "/app",
      ).maxDownloadBytes,
    ).toBe(32 * 1024 ** 2);
  });
  it("bounds scratch reservations below the protected runtime tmpfs capacity", () => {
    expect(
      runtimeConfig({ EXTRACTOR_MAX_ARTIFACT_BYTES: "1073741824" }, "/app"),
    ).toMatchObject({ maxArtifactBytes: 1073741824 });
    for (const value of ["0", "NaN", "2147483649"])
      expect(() =>
        runtimeConfig({ EXTRACTOR_MAX_ARTIFACT_BYTES: value }, "/app"),
      ).toThrow();
  });
  it("labels a general preview with its configured repository and rejects unsafe PR links", () => {
    const env = {
      EXTRACTOR_REVISION: "b".repeat(40),
      EXTRACTOR_PR: "13",
      EXTRACTOR_PR_URL: "https://github.com/example/project/pull/13",
      EXTRACTOR_PREVIEW_LABEL: "Media Extractor",
    };
    expect(runtimeConfig(env, "/app").deployment).toMatchObject({
      label: "Media Extractor",
      prUrl: env.EXTRACTOR_PR_URL,
    });
    for (const prUrl of [
      "javascript:alert(1)",
      "https://github.com/example/project/pull/12",
      "https://github.com/example/project/pull/13#access=secret",
    ])
      expect(() =>
        runtimeConfig({ ...env, EXTRACTOR_PR_URL: prUrl }, "/app"),
      ).toThrow();
  });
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

  it("derives a separate public resource origin only from a valid preview host", () => {
    expect(runtimeConfig({}, "/app").resourceOrigin).toBeUndefined();
    expect(
      runtimeConfig({ PREVIEW_PUBLIC_HOST: "preview.example.com" }, "/app"),
    ).toMatchObject({
      host: "127.0.0.1",
      publicOrigin: undefined,
      resourceOrigin: "https://preview.example.com",
      access: undefined,
    });
    expect(
      runtimeConfig(
        { PREVIEW_PUBLIC_HOST: "https://preview.example.com" },
        "/app",
      ).resourceOrigin,
    ).toBe("https://preview.example.com");
    for (const value of [
      "",
      "http://preview.example.com",
      "preview.example.com:8443",
      "preview.example.com/path",
      "preview.example.com?x=1",
      "preview.example.com#x",
      "user@preview.example.com",
      "localhost",
      "127.0.0.1",
      "host.internal",
      "private.local",
      "bad..example.com",
    ])
      expect(() =>
        runtimeConfig({ PREVIEW_PUBLIC_HOST: value }, "/app"),
      ).toThrow(/PREVIEW_PUBLIC_HOST/);
  });

  it("uses an explicit HTTPS origin without trusting forwarded headers or localhost", async () => {
    const service = {
      health: async () => ({ ok: true }),
    } as unknown as ExtractionService;
    const origin = "https://extractor.example";
    const url = await endpoint(
      createHttpApp(service, {
        publicOrigin: origin,
        access: { token, expiresAt: Date.now() + 60000 },
        allowDevOrigins: false,
        deployment: { platform: "YouTube", pr: 12, sha: "a".repeat(40) },
      }),
    );
    const headers = {
      Host: "extractor.example",
      Authorization: "Bearer " + token,
      Origin: origin,
    };
    const payload = JSON.stringify({ token });
    const exchangeHeaders = { ...headers, "Content-Type": "application/json" };
    expect(
      await rawStatus(url + "/api/preview/access", exchangeHeaders, payload),
    ).toBe(204);
    for (const changed of [
      { Origin: "" },
      { Origin: origin + ".evil" },
      { Origin: "null" },
      { Host: "extractor.example:443" },
      { Host: "evil.example" },
    ]) {
      expect(
        await rawStatus(
          url + "/api/preview/access",
          { ...exchangeHeaders, ...changed },
          payload,
        ),
      ).toBe(403);
    }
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
