import { afterEach, beforeEach, expect, it, vi } from "vitest";
import express from "express";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { cloudflareAccess } from "./cloudflare-access";

const transport = vi.hoisted(() => ({
  fetch: vi.fn(),
  close: vi.fn(),
  proxies: [] as string[],
}));
vi.mock("undici", () => ({
  fetch: transport.fetch,
  ProxyAgent: class {
    constructor(proxy: string) {
      transport.proxies.push(proxy);
    }
    close() {
      return transport.close();
    }
  },
}));
const config = {
  publicOrigin: "https://extractor.example.com",
  issuer: "https://owner-team.cloudflareaccess.com",
  audience: "a".repeat(64),
  ownerEmail: "owner@example.com",
  egressProxy: "http://127.0.0.1:3128",
};
const cleanup: (() => Promise<void>)[] = [];
beforeEach(() => {
  transport.fetch.mockReset();
  transport.close.mockReset();
  transport.proxies.length = 0;
});
afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(cleanup.splice(0).map((f) => f()));
});
async function endpoint() {
  const app = express();
  app.use(cloudflareAccess(config));
  app.get("/mcp", (_req, res) => res.send("authorized"));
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
  return `http://127.0.0.1:${address.port}/mcp`;
}
async function identity(kid: string) {
  const pair = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(pair.publicKey)), kid };
  return {
    jwk,
    assertion: () =>
      new SignJWT({ email: config.ownerEmail, type: "app" })
        .setProtectedHeader({ alg: "RS256", kid })
        .setSubject("synthetic-owner")
        .setIssuer(config.issuer)
        .setAudience(config.audience)
        .setIssuedAt()
        .setExpirationTime("15m")
        .sign(pair.privateKey),
  };
}
it("fetches only configured signing keys through the proxy, caches them and supports bounded rotation", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const first = await identity("first"),
    second = await identity("second");
  transport.fetch.mockImplementation(
    async () => new Response(JSON.stringify({ keys: [first.jwk, second.jwk] })),
  );
  const url = await endpoint();
  const get = async (assertion: string) =>
    fetch(url, { headers: { "Cf-Access-Jwt-Assertion": assertion } });
  expect((await get(await first.assertion())).status).toBe(200);
  expect((await get(await second.assertion())).status).toBe(200);
  expect(transport.fetch).toHaveBeenCalledTimes(1);
  const [target, options] = transport.fetch.mock.calls[0];
  expect(target).toBe(config.issuer + "/cdn-cgi/access/certs");
  expect(options.redirect).toBe("manual");
  expect(options.method).toBe("GET");
  expect(transport.proxies).toEqual([config.egressProxy]);
  expect(transport.close).toHaveBeenCalledTimes(1);
  const rotated = await identity("rotated");
  transport.fetch.mockImplementation(
    async () => new Response(JSON.stringify({ keys: [rotated.jwk] })),
  );
  expect((await get(await rotated.assertion())).status).toBe(401);
  expect(transport.fetch).toHaveBeenCalledTimes(1);
  vi.setSystemTime(Date.now() + 31_000);
  expect((await get(await rotated.assertion())).status).toBe(200);
  expect(transport.fetch).toHaveBeenCalledTimes(2);
});
it("denies access when key fetching redirects, fails, returns malformed data or exceeds the response budget", async () => {
  const signer = await identity("fixture");
  for (const response of [
    () =>
      new Response(null, {
        status: 302,
        headers: { Location: "https://untrusted.example" },
      }),
    () => new Response("unavailable", { status: 503 }),
    () => new Response("malformed"),
    () => new Response(" ".repeat(65_537)),
  ]) {
    transport.fetch.mockImplementation(async () => response());
    const result = await fetch(await endpoint(), {
      headers: { "Cf-Access-Jwt-Assertion": await signer.assertion() },
    });
    expect(result.status).toBe(401);
    expect(await result.text()).not.toContain("untrusted.example");
  }
  expect(transport.close).toHaveBeenCalledTimes(4);
});
