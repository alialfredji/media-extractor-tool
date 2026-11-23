/**
 * Live check of MCP file transfer (read_asset mode "download" + read_asset_chunk)
 * against real providers. Usage:
 *   npx tsx scripts/qa/verify-mcp-file-transfer.ts <url> [quality] [outDir]
 * Writes the received file to outDir and prints JSON evidence (sizes, SHA-256).
 */
import { createHash } from "node:crypto";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createHttpApp } from "../../apps/server/src/http";
import { ExtractionService } from "../../apps/server/src/service";

const [url, quality = "1080p", outDir] = process.argv.slice(2);
if (!url)
  throw new Error(
    "Usage: verify-mcp-file-transfer.ts <url> [quality] [outDir]",
  );
type Block = { type: string; resource?: { blob?: string; mimeType?: string } };
const blobOf = (content: unknown) => {
  const block = (content as Block[]).find((item) => item.type === "resource");
  return block?.resource?.blob
    ? Buffer.from(block.resource.blob, "base64")
    : undefined;
};
const service = new ExtractionService({
  dataDir: await mkdtemp(resolve(tmpdir(), "mcp-transfer-")),
  speech: { provider: null as never },
});
await service.ready;
const server = createHttpApp(service, {}).listen(0, "127.0.0.1");
await new Promise((ok) => server.once("listening", ok));
const port = (server.address() as { port: number }).port;
const client = new Client({ name: "mcp-file-transfer-check", version: "1" });
await client.connect(
  new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`)),
);
try {
  const extraction = (
    await client.callTool({ name: "extract_media", arguments: { url } })
  ).structuredContent as {
    id: string;
    platform: string;
    assets: Array<{
      id: string;
      kind: string;
      width: number | null;
      height: number | null;
      duration: number | null;
    }>;
  };
  const asset =
    extraction.assets.find((item) => item.kind === "video") ??
    extraction.assets[0];
  const started = (
    await client.callTool({
      name: "download_asset",
      arguments: { extractionId: extraction.id, assetId: asset.id, quality },
    })
  ).structuredContent as { id: string };
  let job:
    | {
        state: string;
        fileAssetId: string;
        size: number;
        width: number;
        height: number;
        error: string | null;
      }
    | undefined;
  for (let i = 0; i < 600; i++) {
    job = (
      await client.callTool({
        name: "get_download",
        arguments: { id: started.id },
      })
    ).structuredContent as typeof job;
    if (!["queued", "running"].includes(job!.state)) break;
    await new Promise((ok) => setTimeout(ok, 1000));
  }
  if (job?.state !== "completed")
    throw new Error(`download ${job?.state}: ${job?.error}`);
  const read = await client.callTool({
    name: "read_asset",
    arguments: { id: job.fileAssetId, mode: "download" },
  });
  if (read.isError) throw new Error(JSON.stringify(read.content));
  const meta = read.structuredContent as {
    delivery: string;
    size: number;
    sha256: string;
    media?: unknown;
    filename: string;
    chunks?: { totalChunks: number };
  };
  let bytes = blobOf(read.content);
  const chunkEvidence: Array<{ index: number; size: number; shaOk: boolean }> =
    [];
  if (meta.delivery === "chunks") {
    const parts: Buffer[] = [];
    for (let index = 0; index < meta.chunks!.totalChunks; index++) {
      const chunk = await client.callTool({
        name: "read_asset_chunk",
        arguments: { id: job.fileAssetId, index },
      });
      const part = blobOf(chunk.content)!;
      const info = chunk.structuredContent as { sha256: string };
      chunkEvidence.push({
        index,
        size: part.length,
        shaOk: createHash("sha256").update(part).digest("hex") === info.sha256,
      });
      parts.push(part);
    }
    bytes = Buffer.concat(parts);
  }
  const received = bytes
    ? createHash("sha256").update(bytes).digest("hex")
    : null;
  const out = resolve(outDir ?? tmpdir(), meta.filename);
  if (bytes) await writeFile(out, bytes);
  const largestResult = JSON.stringify(read).length;
  console.log(
    JSON.stringify(
      {
        url,
        platform: extraction.platform,
        quality,
        declared: {
          width: asset.width,
          height: asset.height,
          duration: asset.duration,
        },
        download: { size: job.size, width: job.width, height: job.height },
        readAsset: {
          delivery: meta.delivery,
          size: meta.size,
          sha256: meta.sha256,
          media: meta.media,
          resultChars: largestResult,
        },
        chunks: chunkEvidence,
        received: {
          bytes: bytes?.length ?? 0,
          sha256: received,
          matches: received === meta.sha256 && bytes?.length === meta.size,
          savedTo: bytes ? out : null,
        },
      },
      null,
      2,
    ),
  );
} finally {
  await client.close();
  server.close();
  await service.close();
}
