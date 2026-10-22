import { createServer, type Server } from "node:http";
import { randomBytes } from "node:crypto";
import { afterEach, expect, it } from "vitest";
import { previewGateway } from "../scripts/preview";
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
  const address = server.address();
  if (!address || typeof address === "string") throw Error("No port");
  return address.port;
}
it("requires an expiring sign-in link, rejects foreign origins, and keeps MCP private", async () => {
  const upstreamPort = await listen(
    createServer((req, res) => {
      res.setHeader("content-type", "application/json");
      res.end(
        JSON.stringify({
          host: req.headers.host,
          origin: req.headers.origin,
          path: req.url,
        }),
      );
    }),
  );
  const token = randomBytes(32).toString("hex");
  const options = {
    token,
    expiresAt: Date.now() + 60000,
    hostname: "tunnel-4311.alfredji.com",
    upstreamPort,
  };
  const port = await listen(previewGateway(options));
  const base = `http://127.0.0.1:${port}`;
  expect((await fetch(base)).status).toBe(200);
  expect((await fetch(base + "/api/health")).status).toBe(401);
  expect((await fetch(base + "/unlock/wrong")).status).toBe(404);
  const login = await fetch(base + "/unlock/" + token, { redirect: "manual" });
  expect(login.status).toBe(303);
  expect(login.headers.get("set-cookie")).toContain(
    "HttpOnly; Secure; SameSite=Strict",
  );
  const cookie = `extractor_preview=${token}`;
  expect(
    (
      await fetch(base + "/api/health", {
        headers: { Cookie: cookie, Origin: "https://evil.example" },
      })
    ).status,
  ).toBe(403);
  expect(
    (await fetch(base + "/mcp", { headers: { Cookie: cookie } })).status,
  ).toBe(404);
  const response = await fetch(base + "/api/health", {
    headers: { Cookie: cookie, Origin: `https://${options.hostname}` },
  });
  expect(await response.json()).toEqual({
    host: `127.0.0.1:${upstreamPort}`,
    origin: `http://127.0.0.1:${upstreamPort}`,
    path: "/api/health",
  });
  options.expiresAt = Date.now() - 1;
  expect((await fetch(base, { headers: { Cookie: cookie } })).status).toBe(410);
});
