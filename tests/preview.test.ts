import { createServer, request, type Server } from "node:http";
import { randomBytes } from "node:crypto";
import { afterEach, expect, it } from "vitest";
import { previewGateway } from "../scripts/preview";
import { parse } from "../scripts/preview/cli";
import { ttl } from "../scripts/preview/state";
import { freePorts, processIdentity } from "../scripts/preview/runtime";
const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
          server.closeAllConnections();
        }),
    ),
  );
});
async function listen(server: Server) {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return (server.address() as { port: number }).port;
}
it("validates CLI defaults, combinations and TTL", () => {
  expect(parse(["up"])).toMatchObject({ mode: "dev", ttl: 48 * 3600000 });
  expect(parse(["up", "--mode", "build", "--ttl", "3s"]).ttl).toBe(3000);
  for (const args of [
    ["stop", "--ttl", "1h"],
    ["up", "--mode", "bad"],
    ["status", "--note", "x"],
    ["up", "--ttl"],
  ])
    expect(() => parse(args)).toThrow();
  for (const value of ["0s", "169h", "-1h", "48", "1.5h"])
    expect(() => ttl(value)).toThrow();
  expect(processIdentity(99999999)).toBe("");
});
it("allocates distinct available ports without taking an occupied listener", async () => {
  const occupied = await listen(createServer());
  const ports = await freePorts(3);
  expect(new Set(ports).size).toBe(3);
  expect(ports).not.toContain(occupied);
});
it("protects assets, API, MCP, origin, expiry and independent grants", async () => {
  const upstreamPort = await listen(
    createServer((req, res) =>
      res.end(
        JSON.stringify({
          path: req.url,
          host: req.headers.host,
          origin: req.headers.origin,
        }),
      ),
    ),
  );
  const options = {
    token: randomBytes(32).toString("base64url"),
    expiresAt: Date.now() + 60000,
    origin: "https://preview.example",
    apiPort: upstreamPort,
    uiPort: upstreamPort,
  };
  const gateway = previewGateway(options);
  const port = await listen(gateway.server);
  const base = `http://127.0.0.1:${port}`;
  const headers = { Host: "preview.example", Origin: options.origin };
  expect((await fetch(base, { headers })).status).toBe(200);
  for (const path of [
    "/src/main.tsx",
    "/api/health",
    "/api/artifacts/a",
    "/mcp",
  ])
    expect((await fetch(base + path, { headers })).status).toBe(401);
  expect((await fetch(base + "/unlock/anything", { headers })).status).toBe(
    404,
  );
  const exchange = (origin: string, token: string) =>
    fetch(base + "/api/preview/access", {
      method: "POST",
      headers: {
        ...headers,
        Origin: origin,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ token }),
    });
  expect((await exchange("https://evil.example", options.token)).status).toBe(
    403,
  );
  expect(
    (await exchange(options.origin, randomBytes(32).toString("base64url")))
      .status,
  ).toBe(401);
  const login = await exchange(options.origin, options.token);
  expect(login.status).toBe(204);
  const cookie = login.headers.get("set-cookie")!;
  expect(cookie).toContain("Secure; HttpOnly; SameSite=Strict");
  for (const path of ["/src/main.tsx", "/api/health", "/mcp"]) {
    const result = await fetch(base + path, {
      headers: { ...headers, Cookie: cookie.split(";")[0]! },
    });
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({
      path,
      host: `127.0.0.1:${upstreamPort}`,
    });
  }
  options.expiresAt += 1000;
  expect(
    (
      await fetch(base + "/mcp", {
        headers: { ...headers, Cookie: cookie.split(";")[0]! },
      })
    ).status,
  ).toBe(401);
  options.expiresAt = Date.now() - 1;
  expect(
    (
      await fetch(base + "/api/health", {
        headers: { ...headers, Authorization: `Bearer ${options.token}` },
      })
    ).status,
  ).toBe(410);
});
it("rejects anonymous and wrong-origin WebSocket upgrades; authenticated HMR upgrades pass", async () => {
  const upstream = createServer();
  upstream.on("upgrade", (_req, socket) => {
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n",
    );
    socket.on("data", (chunk) => socket.write(chunk));
    socket.on("end", () => socket.end());
  });
  const upstreamPort = await listen(upstream);
  const token = randomBytes(32).toString("base64url");
  const gateway = previewGateway({
    token,
    expiresAt: Date.now() + 10000,
    origin: "https://preview.example",
    apiPort: upstreamPort,
    uiPort: upstreamPort,
  });
  const port = await listen(gateway.server);
  const upgrade = (authorization: string, origin = "https://preview.example") =>
    new Promise<number>((resolve, reject) => {
      const req = request({
        hostname: "127.0.0.1",
        port,
        path: "/",
        headers: {
          Host: "preview.example",
          Origin: origin,
          Upgrade: "websocket",
          Connection: "Upgrade",
          Authorization: authorization,
        },
      });
      req.on("upgrade", (res, socket) => {
        resolve(res.statusCode!);
        socket.destroy();
        setTimeout(() => gateway.revokeConnections(), 10);
      });
      req.on("response", (res) => {
        res.resume();
        resolve(res.statusCode!);
      });
      req.on("error", reject);
      req.end();
    });
  expect(await upgrade("")).not.toBe(101);
  expect(await upgrade(`Bearer ${token}`, "https://other.example")).toBe(403);
  expect(await upgrade(`Bearer ${token}`)).toBe(101);
});

it("clears reopened fragments before HTML modules while retaining streamed non-HTML", async () => {
  const port = await listen(
    createServer((_req, res) => {
      res.setHeader("Content-Type", "text/html");
      res.end(
        '<html><head><script type="module">window.fixture=true</script></head></html>',
      );
    }),
  );
  const token = randomBytes(32).toString("base64url");
  const gateway = previewGateway({
    token,
    expiresAt: Date.now() + 10000,
    origin: "https://preview.example",
    apiPort: port,
    uiPort: port,
  });
  const gatewayPort = await listen(gateway.server);
  for (const path of ["/", "/index.html", "/%69ndex%2ehtml"]) {
    const response = await fetch(`http://127.0.0.1:${gatewayPort}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(html.indexOf("history.replaceState")).toBeGreaterThan(0);
    expect(html.indexOf("history.replaceState")).toBeLessThan(
      html.indexOf('type="module"'),
    );
  }
});
