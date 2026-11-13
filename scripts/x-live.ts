/** Live HTTP/MCP evidence. No paid speech is enabled by this runner. */
import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ExtractionService } from "../apps/server/src/service";
import { groqProvider } from "../apps/server/src/speech/provider";
import { createHttpApp } from "../apps/server/src/http";
import type { Extraction } from "@extractor/contracts";
import { runMediaCommand } from "@extractor/youtube";
const directory = await mkdtemp(join(tmpdir(), "x-live-"));
const service = new ExtractionService({
  dataDir: directory,
  // This metadata/media corpus must never upload audio or spend an inherited key.
  speech: { provider: groqProvider(undefined) },
});
await service.ready;
const server = createHttpApp(service).listen(0, "127.0.0.1");
await new Promise<void>((r) => server.once("listening", r));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const client = new Client({
  name: "x-live-sdk-qa-not-target-client",
  version: "1",
});
await client.connect(new StreamableHTTPClientTransport(new URL(base + "/mcp")));
const corpus = JSON.parse(
  await readFile("packages/x/test-data/live-links.json", "utf8"),
);
const evidence: any = {
  at: new Date().toISOString(),
  kind: "live HTTP and MCP SDK; actual target client unverified",
  entries: [],
  media: [],
};
try {
  // Sequential live extraction avoids amplifying public provider traffic.
  for (const entry of corpus.entries) {
    const row: any = { url: entry.url };
    try {
      const response = await fetch(base + "/api/extractions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: entry.url }),
      });
      const http = (await response.json()) as any;
      row.http = {
        status: response.status,
        platform: http.platform,
        kind: http.kind,
        images: http.assets?.filter((a: any) => a.kind === "image").length,
        videos: http.assets?.filter((a: any) => a.kind === "video").length,
        error: http.error,
      };
      const mcp = await client.callTool({
        name: "extract_media",
        arguments: { url: entry.url },
      });
      const mx = mcp.structuredContent as Extraction | undefined;
      row.mcp = {
        error: mcp.isError ?? false,
        platform: mx?.platform,
        kind: mx?.kind,
        assets: mx?.assets.length,
      };
      if (response.ok) {
        const get = await client.callTool({
          name: "get_extraction",
          arguments: { id: http.id },
        });
        const same = get.structuredContent as Extraction;
        row.sameRecordParity =
          same.objectId === http.objectId &&
          JSON.stringify(same.assets) === JSON.stringify(http.assets);
        row.sections = {};
        for (const section of [
          "text",
          "media",
          "related",
          "detail",
          "replies",
        ]) {
          const h = await fetch(
            `${base}/api/extractions/${http.id}?section=${section}`,
          ).then((r) => r.json());
          const m = await client.callTool({
            name: "get_extraction",
            arguments: { id: http.id, section },
          });
          row.sections[section] =
            JSON.stringify(h) === JSON.stringify(m.structuredContent);
        }
        row.replies = http.replies;
        row.speech = http.mediaTranscripts?.map((t: any) => ({
          state: t.state,
          reason: t.reason,
        }));
        if (evidence.media.length < 6)
          for (const asset of (http as Extraction).assets
            .filter((a) => a.kind === "image")
            .slice(0, 2)) {
            const r = await fetch(base + "/api/assets/" + asset.id);
            const bytes = Buffer.from(await r.arrayBuffer());
            const image = await sharp(bytes).metadata();
            const m = await client.callTool({
              name: "read_asset",
              arguments: { id: asset.id },
            });
            const block = m.content as any[];
            const inline = block.find((b) => b.type === "image");
            evidence.media.push({
              url: entry.url,
              source: asset.source,
              mime: r.headers.get("content-type"),
              size: bytes.length,
              width: image.width,
              height: image.height,
              sha256: createHash("sha256").update(bytes).digest("hex"),
              mcpInline: !!inline,
              mcpSameBytes: inline
                ? bytes.equals(Buffer.from(inline.data, "base64"))
                : false,
            });
          }
        if (
          (evidence.video?.length ?? 0) < 2 &&
          (http as Extraction).assets.some((a) => a.kind === "video")
        ) {
          const videos = (http as Extraction).assets
            .filter((a) => a.kind === "video")
            .slice(0, 2);
          evidence.video ??= [];
          for (const asset of videos) {
            let job = await service.download({
              extractionId: http.id,
              assetId: asset.id,
              quality: "480p",
            });
            for (
              let n = 0;
              n < 120 && ["queued", "running"].includes(job.state);
              n++
            ) {
              await new Promise((r) => setTimeout(r, 1000));
              job = service.getDownload(job.id);
            }
            const proof: any = {
              source: asset.source,
              state: job.state,
              error: job.error,
              width: job.width,
              height: job.height,
              codecs: job.codecs,
            };
            if (job.fileAssetId) {
              const stored = await service.readAsset({ id: job.fileAssetId });
              if (stored.kind === "file") {
                await runMediaCommand("ffmpeg", [
                  "-v",
                  "error",
                  "-protocol_whitelist",
                  "file,pipe",
                  "-i",
                  stored.file.path,
                  "-frames:v",
                  "1",
                  "-f",
                  "null",
                  "-",
                ]);
                proof.decodedFrame = true;
              }
              const r = await fetch(base + "/api/assets/" + job.fileAssetId);
              const b = Buffer.from(await r.arrayBuffer());
              proof.bytes = b.length;
              proof.sha256 = createHash("sha256").update(b).digest("hex");
              const m = await client.callTool({
                name: "read_asset",
                arguments: { id: job.fileAssetId },
              });
              proof.mcpResource = JSON.stringify(m.content).includes(
                "resource_link",
              );
            }
            evidence.video.push(proof);
          }
        }
      }
    } catch (e) {
      row.failure = e instanceof Error ? e.message : String(e);
    }
    evidence.entries.push(row);
    await writeFile(
      "/tmp/x-live-evidence.json",
      JSON.stringify(evidence, null, 2),
    );
  }
} finally {
  await client.close();
  server.closeAllConnections();
  await new Promise<void>((r) => server.close(() => r()));
  await service.close();
  await rm(directory, { recursive: true, force: true });
}
console.log(
  JSON.stringify({
    entries: evidence.entries.length,
    httpSuccess: evidence.entries.filter((r: any) => r.http?.status === 200)
      .length,
    mcpSuccess: evidence.entries.filter((r: any) => r.mcp?.platform === "x")
      .length,
    imageProofs: evidence.media.length,
    video: evidence.video,
    record: "/tmp/x-live-evidence.json",
  }),
);
