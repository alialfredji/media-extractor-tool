import { afterEach, beforeAll, expect, it } from "vitest";
import express from "express";
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type JWTPayload,
} from "jose";
import {
  cloudflareAccess,
  validateCloudflareAccess,
  type CloudflareAccessConfig,
} from "./cloudflare-access";
import { runtimeConfig } from "./runtime";
import { createHttpApp } from "./http";
import type { ExtractionService } from "./service";
import { request } from "node:http";

const config: CloudflareAccessConfig = {
  publicOrigin: "https://extractor.example.com",
  issuer: "https://owner-team.cloudflareaccess.com",
  audience: "a".repeat(64),
  ownerEmail: "owner@example.com",
  egressProxy: "http://127.0.0.1:3128",
};
let pair: Awaited<ReturnType<typeof generateKeyPair>>;
let keys: ReturnType<typeof createLocalJWKSet>;
const cleanup: (() => Promise<void>)[] = [];
beforeAll(async () => {
  pair = await generateKeyPair("RS256");
  keys = createLocalJWKSet({
    keys: [{ ...(await exportJWK(pair.publicKey)), kid: "fixture" }],
  });
});
afterEach(async () => {
  await Promise.all(cleanup.splice(0).map((fn) => fn()));
});
async function token(changes: JWTPayload = {}, privateKey = pair.privateKey) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    iss: config.issuer,
    aud: config.audience,
    sub: "synthetic-owner",
    email: config.ownerEmail,
    type: "app",
    iat: now,
    exp: now + 900,
    ...changes,
  })
    .setProtectedHeader({ alg: "RS256", kid: "fixture" })
    .sign(privateKey);
}
async function endpoint(supplied?: express.Express) {
  const app = supplied ?? express();
  if (!supplied) {
    app.use(cloudflareAccess(config, keys));
    app.use((_req, res) => res.json({ protected: true }));
  }
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((done) => server.once("listening", done));
  cleanup.push(
    () =>
      new Promise<void>((done) => {
        server.close(() => done());
        server.closeAllConnections();
      }),
  );
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No listener");
  return `http://127.0.0.1:${address.port}`;
}
it("requires a signed owner assertion before browser, API, MCP or media bytes", async () => {
  const url = await endpoint(),
    valid = await token();
  for (const path of [
    "/",
    "/app.js",
    "/api/health",
    "/mcp",
    "/api/assets/example?mode=download",
  ]) {
    const attempts: Record<string, string>[] = [
      {},
      { Authorization: `Bearer ${valid}` },
      { "Cf-Access-Authenticated-User-Email": config.ownerEmail },
    ];
    for (const headers of attempts) {
      const denied = await fetch(url + path, { headers });
      expect(denied.status).toBe(401);
      expect(denied.headers.get("www-authenticate")).toContain(
        "/.well-known/oauth-protected-resource/mcp",
      );
      expect(await denied.text()).not.toContain("protected");
    }
    const allowed = await fetch(url + path, {
      headers: { "Cf-Access-Jwt-Assertion": valid },
    });
    expect(allowed.status).toBe(200);
    expect(await allowed.json()).toEqual({ protected: true });
  }
});

it("mounts production authentication before the real HTTP/MCP handlers and preserves Host checks", async () => {
  // No service methods exist: any anonymous dispatch into them fails this test.
  const service = {} as ExtractionService;
  const settings = {
    publicOrigin: config.publicOrigin,
    allowDevOrigins: false,
    cloudflareAccess: config,
  };
  expect(() =>
    createHttpApp(service, { ...settings, allowDevOrigins: true }),
  ).toThrow();
  expect(() =>
    createHttpApp(service, { ...settings, access: { token: "a".repeat(43) } }),
  ).toThrow();
  const url = await endpoint(createHttpApp(service, settings));
  const get = (path: string, host: string) =>
    new Promise<number | undefined>((done, reject) => {
      request(url + path, { headers: { Host: host } }, (res) => {
        res.resume();
        done(res.statusCode);
      })
        .on("error", reject)
        .end();
    });
  for (const path of [
    "/",
    "/api/health",
    "/api/extractions/example",
    "/api/assets/example",
    "/mcp",
    "/app.js",
  ])
    expect(await get(path, "extractor.example.com")).toBe(401);
  expect(
    await get(
      "/.well-known/oauth-protected-resource/mcp",
      "extractor.example.com",
    ),
  ).toBe(200);
  expect(
    await get("/.well-known/oauth-protected-resource/mcp", "untrusted.example"),
  ).toBe(403);
});
it("rejects forged, missing, expired, future and wrong identity/audience/issuer assertions", async () => {
  const url = await endpoint(),
    now = Math.floor(Date.now() / 1000);
  const forged = await generateKeyPair("RS256");
  const invalid = [
    await token({}, forged.privateKey),
    "not-a-jwt",
    "",
    ...(await Promise.all(
      [
        { iss: "https://other.cloudflareaccess.com" },
        { aud: "b".repeat(64) },
        { email: "intruder@example.com" },
        { email: undefined },
        { sub: "" },
        { type: "service" },
        { exp: undefined },
        { iat: undefined },
        { iat: now - 1000, exp: now - 100 },
        { iat: now + 60, exp: now + 900 },
        { nbf: now + 60 },
        { exp: now + 901 },
      ].map((claims) => token(claims)),
    )),
  ];
  for (const assertion of invalid) {
    const denied = await fetch(url + "/mcp", {
      headers: { "Cf-Access-Jwt-Assertion": assertion },
    });
    expect(denied.status).toBe(401);
    const body = await denied.text();
    expect(body).not.toContain("synthetic-owner");
    expect(body).not.toContain("cloudflareaccess.com");
  }
});
it("exposes only non-secret discovery metadata without authenticating data routes", async () => {
  const url = await endpoint();
  for (const path of [
    "/.well-known/oauth-protected-resource",
    "/.well-known/oauth-protected-resource/mcp",
  ]) {
    const response = await fetch(url + path);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      resource: config.publicOrigin + "/mcp",
      authorization_servers: [config.publicOrigin],
      bearer_methods_supported: ["header"],
    });
    expect((await fetch(url + path, { method: "POST" })).status).toBe(401);
  }
});
const production = {
  NODE_ENV: "production",
  EXTRACTOR_AUTH_MODE: "cloudflare",
  EXTRACTOR_PUBLIC_ORIGIN: config.publicOrigin,
  EXTRACTOR_ACCESS_ISSUER: config.issuer,
  EXTRACTOR_ACCESS_AUDIENCE: config.audience,
  EXTRACTOR_ACCESS_OWNER_EMAIL: config.ownerEmail,
  EXTRACTOR_DATA_DIR: "/app/data/artifacts",
  EXTRACTOR_EGRESS_PROXY: config.egressProxy,
  EXTRACTOR_REVISION: "f".repeat(40),
};
it("requires deliberate permanent configuration while preserving preview constraints", () => {
  expect(runtimeConfig(production, "/app")).toMatchObject({
    host: "127.0.0.1",
    cloudflareAccess: config,
    access: undefined,
    deployment: undefined,
  });
  for (const changes of [
    { NODE_ENV: "development" },
    { EXTRACTOR_AUTH_MODE: "unknown" },
    { EXTRACTOR_EGRESS_PROXY: undefined },
    { EXTRACTOR_DATA_DIR: undefined },
    { EXTRACTOR_REVISION: undefined },
    { EXTRACTOR_REVISION: "short" },
    { EXTRACTOR_HOST: "0.0.0.0" },
    { EXTRACTOR_ACCESS_OWNER_EMAIL: undefined },
    { EXTRACTOR_ACCESS_ISSUER: "https://untrusted.example" },
    { EXTRACTOR_ACCESS_AUDIENCE: "" },
    { EXTRACTOR_PUBLIC_ORIGIN: "https://secret.internal" },
    { EXTRACTOR_TOKEN_FILE: "/must/not/be/read" },
    { EXTRACTOR_EXPIRES_AT: "2099-01-01" },
    { PREVIEW_PUBLIC_HOST: "preview.example.com" },
    { EXTRACTOR_PR: "38" },
  ])
    expect(() =>
      runtimeConfig({ ...production, ...changes }, "/app"),
    ).toThrow();
  expect(() =>
    runtimeConfig({ EXTRACTOR_ACCESS_ISSUER: config.issuer }, "/app"),
  ).toThrow();
});
it("rejects alternate key issuers, malformed origins and non-loopback proxies", () => {
  for (const changes of [
    { issuer: "https://owner-team.cloudflareaccess.com/path" },
    { issuer: "https://owner-team.cloudflareaccess.com.evil.example" },
    { publicOrigin: config.publicOrigin + "/" },
    { publicOrigin: "https://owner@extractor.example.com" },
    { ownerEmail: " owner@example.com" },
    { audience: "a".repeat(63) },
    { egressProxy: "http://127.0.0.1:3128/path" },
    { egressProxy: "http://proxy.example.com:3128" },
  ])
    expect(() => validateCloudflareAccess({ ...config, ...changes })).toThrow();
});
