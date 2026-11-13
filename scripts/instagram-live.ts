/** Dated anonymous-provider probe; emits sanitized metadata only, never CDN URLs. */
import { mkdir, writeFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ExtractionService } from "../apps/server/src/service";
import { createHttpApp } from "../apps/server/src/http";
const cases = [
  ["IG01", "https://www.instagram.com/reel/DdCYVC5Bjca/"],
  ["IG02", "https://www.instagram.com/p/Dc8Fq8OElf3/"],
  ["IG03", "https://www.instagram.com/p/DcnChHjqVxl/"],
  ["IG04", "https://www.instagram.com/p/DaMjBWeqGuV/"],
  ["IG05", "https://www.instagram.com/zuck/"],
  ["IG06", "https://www.instagram.com/_u/zuck/"],
  ["IG07", "https://www.instagram.com/tv/DaMjBWeqGuV/"],
  ["IG08", "https://www.instagram.com/instagram/"],
  ["IG09", "https://www.instagram.com/nasa/"],
  ["IG10", "https://www.instagram.com/reel/DfhpCg0Jdba/"],
];
const directory = await mkdtemp(join(tmpdir(), "instagram-live-"));
const service = new ExtractionService({ dataDir: directory });
const server = createHttpApp(service).listen(0, "127.0.0.1");
await new Promise<void>((r) => server.once("listening", r));
const address = server.address() as { port: number };
const origin = `http://127.0.0.1:${address.port}`;
const client = new Client({ name: "instagram-live-sdk-probe", version: "1" });
await client.connect(
  new StreamableHTTPClientTransport(new URL(origin + "/mcp")),
);
const results: unknown[] = [];
try {
  // One provider case at a time; transports run sequentially to avoid request bursts.
  for (const [id, url] of cases) {
    for (const transport of ["HTTP", "MCP"]) {
      let row;
      if (transport === "HTTP") {
        const response = await fetch(origin + "/api/extractions", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ url }),
        });
        const body = await response.json();
        row = response.ok
          ? {
              outcome: "partial",
              objectId: body.objectId,
              kind: body.kind,
              assets: body.assets.map((a: any) => ({
                kind: a.kind,
                position: a.position,
              })),
              note: "Metadata only; actual media and client acceptance pending",
            }
          : { outcome: "blocked", status: response.status, error: body.error };
      } else {
        const response = await client.callTool({
          name: "extract_media",
          arguments: { url },
        });
        const body = response.structuredContent as any;
        row = response.isError
          ? { outcome: "blocked", error: response.content }
          : {
              outcome: "partial",
              objectId: body?.objectId,
              kind: body?.kind,
              assets: body?.assets?.map((a: any) => ({
                kind: a.kind,
                position: a.position,
              })),
              note: "Metadata only; actual media and client acceptance pending",
            };
      }
      const record = { id, url, transport, ...row };
      results.push(record);
      console.log(JSON.stringify(record));
    }
  }
} finally {
  await client.close();
  server.closeAllConnections();
  await new Promise<void>((r) => server.close(() => r()));
  await service.close();
  await rm(directory, { recursive: true, force: true });
}
await mkdir("docs/verification", { recursive: true });
await writeFile(
  "docs/verification/instagram-live-latest.json",
  JSON.stringify(
    {
      at: new Date().toISOString(),
      revision: execFileSync("git", ["rev-parse", "HEAD"], {
        encoding: "utf8",
      }).trim(),
      dirty: !!execFileSync("git", ["status", "--porcelain"], {
        encoding: "utf8",
      }).trim(),
      node: process.version,
      cases: results,
    },
    null,
    2,
  ) + "\n",
);
