import { afterEach, expect, it } from "vitest";
import express from "express";
import { previewAccess } from "./access";
const token = "a".repeat(43);
const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  await Promise.all(cleanup.splice(0).map((fn) => fn()));
});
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

it("exchanges a bounded same-origin link for an opaque rebuild-stable cookie", async () => {
  const origin = "https://extractor.example";
  const access = { token, expiresAt: Date.now() + 60000 };
  const make = async () => {
    const app = express();
    app.use(previewAccess({ ...access, origin }));
    app.use((_req, res) => res.send("protected bytes"));
    return endpoint(app);
  };
  const url = await make();
  const exchange = (body: string, headers = {}) =>
    fetch(url + "/api/preview/access", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: origin,
        ...headers,
      },
      body,
    });
  const landing = await fetch(url);
  expect(landing.status).toBe(200);
  expect(landing.headers.get("www-authenticate")).toBeNull();
  expect(landing.headers.get("referrer-policy")).toBe("no-referrer");
  expect(landing.headers.get("cache-control")).toBe("no-store");
  expect(landing.headers.get("content-security-policy")).toContain(
    "default-src 'none'",
  );
  const html = await landing.text();
  expect(html.includes("protected bytes")).toBe(false);
  expect(html.includes("history.replaceState")).toBe(true);
  for (const path of [
    "/app.js",
    "/api/health",
    "/mcp",
    "/api/assets/file?token=ignored",
  ]) {
    const response = await fetch(url + path);
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBeNull();
  }
  for (const body of [
    "{}",
    "{",
    JSON.stringify({ token: "wrong" }),
    JSON.stringify({ token: [] }),
    JSON.stringify({ token, extra: true }),
  ]) {
    const response = await exchange(body);
    expect(response.status >= 400 && response.status < 500).toBe(true);
    expect(response.headers.get("set-cookie")).toBeNull();
  }
  expect(
    (
      await exchange(JSON.stringify({ token }), {
        Origin: "https://evil.example",
      })
    ).status,
  ).toBe(403);
  expect(
    (await exchange(JSON.stringify({ token }), { Origin: "" })).status,
  ).toBe(403);
  expect(
    (
      await exchange(JSON.stringify({ token }), {
        "Content-Type": "text/plain",
      })
    ).status,
  ).toBe(415);
  expect(
    (await exchange(JSON.stringify({ token: "x".repeat(2048) }))).status,
  ).toBe(413);
  const response = await exchange(JSON.stringify({ token }));
  expect(response.status).toBe(204);
  const setCookie = response.headers.get("set-cookie")!;
  expect(setCookie.includes(token)).toBe(false);
  for (const flag of [
    "Secure",
    "HttpOnly",
    "SameSite=Strict",
    "Path=/",
    "Expires=",
  ])
    expect(setCookie.includes(flag)).toBe(true);
  const cookie = setCookie.split(";")[0]!;
  for (const base of [url, await make()]) {
    for (const path of ["/", "/api/health", "/api/assets/file?mode=download"]) {
      expect(
        await (
          await fetch(base + path, { headers: { Cookie: cookie } })
        ).text(),
      ).toBe("protected bytes");
    }
    expect(
      (
        await fetch(base + "/api/health", {
          headers: { Cookie: "__Host-extractor_preview=" + token },
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await fetch(base + "/mcp", {
          headers: { Authorization: "Bearer " + token },
        })
      ).status,
    ).toBe(200);
  }
  // Browser credentials never authorize Bearer clients, and renewal invalidates old cookies.
  expect(
    (
      await fetch(url + "/mcp", {
        headers: { Authorization: "Bearer " + cookie.split("=")[1] },
      })
    ).status,
  ).toBe(401);
  expect(
    (
      await fetch(url + "/api/health", {
        headers: {
          Authorization:
            "Basic " + Buffer.from("preview:" + token).toString("base64"),
        },
      })
    ).status,
  ).toBe(401);
  access.expiresAt += 60000;
  const renewed = await make();
  expect(
    (await fetch(renewed + "/api/health", { headers: { Cookie: cookie } }))
      .status,
  ).toBe(401);
  expect(
    (
      await fetch(renewed + "/api/preview/access", {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      })
    ).status,
  ).toBe(204);
  access.expiresAt = Date.now() - 1;
  const expired = await make();
  expect((await fetch(expired, { headers: { Cookie: cookie } })).status).toBe(
    410,
  );
  expect(
    (
      await fetch(expired + "/api/preview/access", {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      })
    ).status,
  ).toBe(410);
});
