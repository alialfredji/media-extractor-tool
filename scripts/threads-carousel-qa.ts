import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { extractionSchema, downloadSchema } from "@extractor/contracts";
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import sharp from "sharp";
const link = new URL((await readFile(process.argv[2], "utf8")).trim());
const origin = link.origin,
  token =
    new URLSearchParams(link.hash.slice(1)).get("access") ?? link.hash.slice(1);
const headers = { Authorization: "Bearer " + token };
const client = new Client({ name: "threads-carousel-review", version: "1" });
const report: Record<string, unknown> = {
  at: new Date().toISOString(),
  source: "https://www.threads.com/@zuck/post/Ddt7cL5EfUG",
  items: [],
};
const items = report.items as Record<string, unknown>[];
try {
  await client.connect(
    new StreamableHTTPClientTransport(new URL(origin + "/mcp"), {
      requestInit: { headers },
    }),
  );
  const e = extractionSchema.parse(
    (
      await client.callTool({
        name: "extract_media",
        arguments: { url: report.source },
      })
    ).structuredContent,
  );
  const originals = e.assets.filter(
    (a) => a.source?.owner === "root" && a.kind !== "thumbnail",
  );
  report.order = originals.map((a) => ({
    kind: a.kind,
    source: a.source?.id,
    position: a.position,
  }));
  report.conversation = {
    captured: e.conversation?.capturedCount,
    reported: e.conversation?.reportedReplyCount,
    state: e.conversation?.state,
  };
  for (const a of originals) {
    try {
      let id = a.id;
      if (a.kind === "video" || a.kind === "audio") {
        let job = downloadSchema.parse(
          (
            await client.callTool({
              name: "download_asset",
              arguments: { extractionId: e.id, assetId: id },
            })
          ).structuredContent,
        );
        for (
          let i = 0;
          i < 120 && ["queued", "running"].includes(job.state);
          i++
        ) {
          await new Promise((r) => setTimeout(r, 1000));
          job = downloadSchema.parse(
            (
              await client.callTool({
                name: "get_download",
                arguments: { id: job.id },
              })
            ).structuredContent,
          );
        }
        if (job.state !== "completed" || !job.fileAssetId)
          throw new Error(job.error ?? job.state);
        id = job.fileAssetId;
      }
      const read = await client.callTool({
        name: "read_asset",
        arguments: { id },
      });
      if (read.isError) throw new Error("MCP read failed");
      const image = (read.content as { type: string; data?: string }[]).find(
        (c) => c.type === "image",
      );
      let bytes: Buffer;
      if (image?.data) bytes = Buffer.from(image.data, "base64");
      else {
        const uri = (read.structuredContent as { url: string }).url;
        const res = await fetch(uri, { headers });
        if (res.status !== 200) throw new Error("Artifact HTTP " + res.status);
        bytes = Buffer.from(await res.arrayBuffer());
      }
      const row: Record<string, unknown> = {
        kind: a.kind,
        position: a.position,
        source: a.source?.id,
        size: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        status: "pass",
      };
      if (a.kind === "image") {
        const metadata = await sharp(bytes).metadata();
        row.width = metadata.width;
        row.height = metadata.height;
        row.format = metadata.format;
      } else {
        const path = "/tmp/threads-carousel-" + a.position + ".mp4";
        await writeFile(path, bytes);
        execFileSync("ffmpeg", ["-v", "error", "-i", path, "-f", "null", "-"], {
          timeout: 120000,
        });
        row.fullDecode = true;
      }
      items.push(row);
    } catch (error) {
      items.push({
        kind: a.kind,
        position: a.position,
        status: "failed",
        error: String(error).replace(/https?:\/\/\S+/g, "[URL]"),
      });
      break;
    }
  }
} catch (error) {
  report.error = String(error).replace(/https?:\/\/\S+/g, "[URL]");
} finally {
  await client.close();
  await writeFile(
    process.argv[3] ?? "docs/verification/threads-carousel-live.json",
    JSON.stringify(report, null, 2),
  );
  console.log(report);
}
