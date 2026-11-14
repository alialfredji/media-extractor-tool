import { afterEach, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, request, type Server } from "node:http";
import { fixture } from "../packages/contracts/src/fixtures";
import { ExtractionService } from "../apps/server/src/service";
import { createHttpApp } from "../apps/server/src/http";
import { youtubeAdapter } from "../apps/server/src/platforms";
import { previewGateway } from "../scripts/preview/gateway";
import { createGateway } from "../scripts/production/gateway";

const servers: Server[] = [];
const cleanup: Array<() => Promise<void>> = [];
async function listen(server: Server) {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return (server.address() as { port: number }).port;
}
afterEach(async () => {
  for (const server of servers.splice(0).reverse()) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  for (const close of cleanup.splice(0)) await close();
});

it.each(["production", "preview"])(
  "delegates only signed media reads through the %s gateway",
  async (kind) => {
    const dataDir = await mkdtemp(join(tmpdir(), "media-gateway-"));
    const bytes = Buffer.from("actual fixture image bytes");
    const service = new ExtractionService({
      dataDir,
      dependencies: {
        ...youtubeAdapter,
        extract: async () => fixture(),
        image: async () => ({ bytes, mime: "image/png", width: 1, height: 1 }),
      },
    });
    cleanup.push(async () => {
      await service.close();
      await rm(dataDir, { recursive: true, force: true });
    });
    const backend = createHttpApp(
      service,
      kind === "production" ? { publicOrigin: "http://127.0.0.1:4310" } : {},
    );
    const apiPort = await listen(createServer(backend));
    const origin = "https://media.example.test";
    const options = {
      origin,
      token: "private-preview-token",
      expiresAt: Date.now() + 60000,
      apiPort,
      uiPort: apiPort,
    };
    const server =
      kind === "production"
        ? createGateway(
            {
              origin,
              issuer: "https://auth.example.test/realms/personal",
              jwksUri:
                "https://auth.example.test/realms/personal/protocol/openid-connect/certs",
              ownerSub: "owner",
              scope: "media:extract",
              proxy: "http://egress:3128",
            },
            async () => {
              throw Error("No OAuth credential provided");
            },
            apiPort,
          )
        : previewGateway(options).server;
    const port = await listen(server);
    const call = (path: string, method = "GET") =>
      new Promise<{
        status: number;
        bytes: Buffer;
        allowOrigin?: string | string[];
      }>((resolve, reject) => {
        const req = request(
          {
            host: "127.0.0.1",
            port,
            path,
            method,
            headers: {
              Host: "media.example.test",
              Origin: "https://ai-client.example",
            },
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on("data", (chunk) => chunks.push(chunk));
            res.on("end", () =>
              resolve({
                status: res.statusCode!,
                allowOrigin: res.headers["access-control-allow-origin"],
                bytes: Buffer.concat(chunks),
              }),
            );
          },
        );
        req.on("error", reject);
        req.end();
      });
    const extraction = await service.extract({
      url: "https://youtu.be/jNQXAC9IVRw",
    });
    const link = service.mediaLink(extraction.assets[0].id, "preview").path;
    const result = await call(link);
    expect(result.status).toBe(200);
    expect(result.allowOrigin).toBe("*");
    expect(result.bytes).toEqual(bytes);
    for (const path of [
      "/mcp",
      "/api/health",
      "/api/assets/" + extraction.assets[0].id,
      link.replace("mode=preview", "mode=download"),
      link + "&extra=1",
    ])
      expect([401, 403]).toContain((await call(path)).status);
    expect((await call(link, "POST")).status).toBe(403);
    if (kind === "preview") {
      options.expiresAt = Date.now() - 1;
      expect((await call(link)).status).toBe(410);
    }
  },
);
