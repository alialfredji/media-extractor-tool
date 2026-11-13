import { readFile, writeFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import sharp from "sharp";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ExtractionService } from "../apps/server/src/service";
import { createHttpApp } from "../apps/server/src/http";
import type { Extraction } from "@extractor/contracts";

// Live evidence only. No credentials/provider response bodies or signed URLs are persisted.
const manifestPath = "docs/verification/tiktok-links.json";
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
const directory = await mkdtemp(join(tmpdir(), "tiktok-qa-"));
const service = new ExtractionService({ dataDir: directory });
await service.ready;
const server = createHttpApp(service).listen(0, "127.0.0.1");
await new Promise<void>((resolve) => server.once("listening", resolve));
const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const client = new Client({ name: "tiktok-verification-sdk", version: "1" });
await client.connect(
  new StreamableHTTPClientTransport(new URL(origin + "/mcp")),
);
const post = (path: string, body: unknown) =>
  fetch(origin + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
const tool = async (name: string, args: Record<string, unknown>) =>
  client.callTool({ name, arguments: args });
const pause = () => new Promise((r) => setTimeout(r, 100));
try {
  for (const row of manifest.links.filter((r: any) => !r.synthetic)) {
    row.testedAt = new Date().toISOString();
    row.frontend = "pending current revision inspection";
    const response = await post("/api/extractions", { url: row.url });
    const http = await response.json();
    row.http = { status: response.status, error: response.ok ? null : http };
    const mcp = await tool("extract_media", { url: row.url });
    row.mcp = {
      error: !!mcp.isError,
      ...(mcp.isError ? { message: mcp.content } : {}),
    };
    row.artifacts = [];
    if (response.ok) {
      const r = http as Extraction;
      const m = mcp.structuredContent as Extraction | undefined;
      row.metadata = {
        objectId: r.objectId,
        kind: r.kind,
        title: r.title,
        counts: r.counts,
        assetKinds: r.assets.map((a) => a.kind),
        transcript: r.transcript.state,
        comments: r.comments,
      };
      row.parity =
        !!m &&
        m.objectId === r.objectId &&
        m.kind === r.kind &&
        JSON.stringify(m.counts) === JSON.stringify(r.counts) &&
        m.assets.map((a) => a.kind).join() ===
          r.assets.map((a) => a.kind).join();
      for (const transport of ["http", "mcp"] as const) {
        const extraction = transport === "http" ? r : m;
        if (!extraction) continue;
        for (const asset of extraction.assets) {
          const evidence: any = {
            transport,
            kind: asset.kind,
            sourceId: asset.source?.id,
          };
          if (asset.kind !== "video") {
            try {
              let bytes: Buffer;
              if (transport === "http") {
                const res = await fetch(origin + "/api/assets/" + asset.id);
                if (!res.ok) throw new Error("HTTP " + res.status);
                bytes = Buffer.from(await res.arrayBuffer());
              } else {
                const res = await tool("read_asset", { id: asset.id });
                const img = (res.content as any[]).find(
                  (c) => c.type === "image",
                );
                if (!img) throw new Error("No inline image bytes");
                bytes = Buffer.from(img.data, "base64");
              }
              const info = await sharp(bytes).metadata();
              evidence.bytes = bytes.length;
              evidence.width = info.width;
              evidence.height = info.height;
              evidence.format = info.format;
            } catch (e) {
              evidence.error = (e as Error).message;
            }
          } else {
            const job =
              transport === "http"
                ? await (
                    await post("/api/downloads", {
                      extractionId: extraction.id,
                      assetId: asset.id,
                      quality: "best",
                    })
                  ).json()
                : (
                    await tool("download_asset", {
                      extractionId: extraction.id,
                      assetId: asset.id,
                      quality: "best",
                    })
                  ).structuredContent;
            if (job?.id) {
              let state: any = job;
              const until = Date.now() + 70_000;
              while (
                ["queued", "running"].includes(state.state) &&
                Date.now() < until
              ) {
                await pause();
                state =
                  transport === "http"
                    ? await (
                        await fetch(origin + "/api/downloads/" + job.id)
                      ).json()
                    : (await tool("get_download", { id: job.id }))
                        .structuredContent;
              }
              evidence.download = { state: state.state, error: state.error };
              if (state.state === "completed" && state.fileAssetId) {
                const asset =
                  transport === "mcp"
                    ? await tool("read_asset", { id: state.fileAssetId })
                    : null;
                const url =
                  transport === "http"
                    ? origin + "/api/assets/" + state.fileAssetId
                    : (asset?.structuredContent as { url: string }).url;
                if (new URL(url).origin !== origin)
                  throw new Error("Unexpected artifact origin");
                const response = await fetch(url);
                if (!response.ok)
                  throw new Error("Artifact HTTP " + response.status);
                const bytes = Buffer.from(await response.arrayBuffer());
                const path = join(directory, "retrieved.mp4");
                await writeFile(path, bytes);
                const probe = JSON.parse(
                  execFileSync(
                    "ffprobe",
                    [
                      "-v",
                      "error",
                      "-protocol_whitelist",
                      "file",
                      "-show_streams",
                      "-show_format",
                      "-of",
                      "json",
                      path,
                    ],
                    { encoding: "utf8", timeout: 20_000 },
                  ),
                );
                execFileSync(
                  "ffmpeg",
                  [
                    "-v",
                    "error",
                    "-protocol_whitelist",
                    "file",
                    "-i",
                    path,
                    "-f",
                    "null",
                    "-",
                  ],
                  { timeout: 60_000, stdio: ["ignore", "pipe", "pipe"] },
                );
                evidence.download = {
                  ...evidence.download,
                  bytes: bytes.length,
                  duration: probe.format.duration,
                  streams: probe.streams.map((s: any) => ({
                    type: s.codec_type,
                    codec: s.codec_name,
                    width: s.width,
                    height: s.height,
                  })),
                  decode: "passed",
                };
                await rm(path);
              }
            } else evidence.error = "No download job";
          }
          row.artifacts.push(evidence);
        }
      }
    }
    console.log(
      JSON.stringify({
        url: row.url,
        http: row.http.status,
        mcpError: row.mcp.error,
        parity: row.parity,
        artifacts: row.artifacts,
      }),
    );
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  }
} finally {
  await client.close();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await service.close();
  await rm(directory, { recursive: true, force: true });
}
await mkdir("docs/verification", { recursive: true });
