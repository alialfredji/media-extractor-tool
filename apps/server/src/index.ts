import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { createHttpApp } from "./http";
import { ExtractionService } from "./service";
import { existsSync } from "node:fs";
import { speechConfig } from "./speech/config";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const envFile = resolve(root, ".env.local");
if (existsSync(envFile)) process.loadEnvFile(envFile);
const service = new ExtractionService({
  dataDir: resolve(root, "data/artifacts"),
  speech: speechConfig(process.env),
});
await service.ready;
const health = await service.health();
const missing = Object.entries(health.dependencies)
  .filter(([, dependency]) => !dependency.available)
  .map(([name]) => name);
if (missing.length)
  console.warn(
    `Video downloads unavailable: install ${missing.join(", ")}. Metadata extraction remains available.`,
  );
const app = createHttpApp(service, {
  webDir: resolve(root, "apps/web/dist"),
  allowDevOrigins: process.env.NODE_ENV !== "production",
});
const server = app.listen(4310, "127.0.0.1", () => {
  console.log("Media Extractor Tool server: http://127.0.0.1:4310 · MCP: /mcp");
});
server.on("error", () => {
  console.error(
    "Cannot start the local server on port 4310. Check whether another instance is running.",
  );
  void service.close().then(() => process.exit(1));
});
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    server.close(() => {
      void service.close().then(() => process.exit(0));
    });
    server.closeIdleConnections();
  });
}
