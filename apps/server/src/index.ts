import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { createHttpApp } from "./http";
import { ExtractionService } from "./service";
import { runtimeConfig } from "./runtime";
import { existsSync } from "node:fs";
import { speechConfig } from "./speech/config";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const envFile = resolve(root, ".env.local");
if (existsSync(envFile)) process.loadEnvFile(envFile);
const runtime = runtimeConfig(process.env, root);
const service = new ExtractionService({
  dataDir: runtime.dataDir,
  maxArtifactBytes: runtime.maxArtifactBytes,
  maxDownloadBytes: runtime.maxDownloadBytes,
  maxInlineBytes: runtime.maxInlineBytes,
  chunkBytes: runtime.chunkBytes,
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
  devUiOrigin: process.env.EXTRACTOR_DEV_UI_ORIGIN,
  ...runtime,
});
const server = app.listen(runtime.port, runtime.host, () => {
  console.log(
    `Media Extractor Tool server: ${runtime.publicOrigin ?? `http://${runtime.host}:${runtime.port}`} · MCP: /mcp`,
  );
});
server.on("error", () => {
  console.error(
    "Cannot start the configured server. Check whether another instance is running.",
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
