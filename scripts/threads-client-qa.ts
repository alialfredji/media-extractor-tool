import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { extractionSchema, downloadSchema } from "@extractor/contracts";
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
const link = new URL((await readFile(process.argv[2], "utf8")).trim());
const origin = link.origin;
const token =
  new URLSearchParams(link.hash.slice(1)).get("access") ?? link.hash.slice(1);
const headers = { Authorization: "Bearer " + token };
const report: Record<string, unknown> = {
  at: new Date().toISOString(),
  origin,
};
const client = new Client({ name: "threads-live-review", version: "1" });
const hash = (b: Buffer) => createHash("sha256").update(b).digest("hex");
try {
  report.anonymous = (await fetch(origin + "/api/health")).status;
  await client.connect(
    new StreamableHTTPClientTransport(new URL(origin + "/mcp"), {
      requestInit: { headers },
    }),
  );
  report.tools = (await client.listTools()).tools.map((t) => t.name);
  const extraction = extractionSchema.parse(
    (
      await client.callTool({
        name: "extract_media",
        arguments: { url: "https://www.threads.com/share/FHnK37wq5/" },
      })
    ).structuredContent,
  );
  const conversation = await client.callTool({
    name: "get_extraction",
    arguments: {
      id: extraction.id,
      section: "conversation",
      start: 0,
      limit: 2,
    },
  });
  const conversationHttp = await fetch(
    origin +
      "/api/extractions/" +
      extraction.id +
      "?section=conversation&start=0&limit=2",
    { headers },
  );
  const page = await conversationHttp.json();
  report.conversation = {
    captured: extraction.conversation?.capturedCount,
    reported: extraction.conversation?.reportedReplyCount,
    state: extraction.conversation?.state,
    truncated: extraction.conversation?.truncated,
    pageParity:
      JSON.stringify(page) === JSON.stringify(conversation.structuredContent),
    allReferencesValid: extraction.conversation?.items.every((item) =>
      item.assetIds.every((id) =>
        extraction.assets.some((asset) => asset.id === id),
      ),
    ),
    replyFields: extraction.conversation?.items[0]
      ? Object.keys(extraction.conversation.items[0])
      : [],
  };
  const asset = extraction.assets.find((a) => a.kind === "image")!;
  const read = await client.callTool({
    name: "read_asset",
    arguments: { id: asset.id },
  });
  const image = read.content as Array<{ type: string; data?: string }>;
  const inline = Buffer.from(
    image.find((c) => c.type === "image")!.data!,
    "base64",
  );
  const uri = (read.structuredContent as { url: string }).url;
  const http = await fetch(uri, { headers });
  const bytes = Buffer.from(await http.arrayBuffer());
  await writeFile("/tmp/threads-live-image.jpg", inline);
  report.image = {
    source: extraction.canonicalUrl,
    status: http.status,
    size: bytes.length,
    sha256: hash(bytes),
    inlineParity: hash(bytes) === hash(inline),
    unauthorized: (await fetch(uri)).status,
  };
  const stored = await fetch(origin + "/api/extractions/" + extraction.id, {
    headers,
  });
  report.httpMcpParity =
    extractionSchema.parse(await stored.json()).id === extraction.id;
  const e = extractionSchema.parse(
    (
      await client.callTool({
        name: "extract_media",
        arguments: {
          url: "https://www.threads.com/@jpbuilds.dev/post/DdDd_qmDChI",
        },
      })
    ).structuredContent,
  );
  const v = e.assets.find((a) => a.kind === "video")!;
  let job = downloadSchema.parse(
    (
      await client.callTool({
        name: "download_asset",
        arguments: { extractionId: e.id, assetId: v.id },
      })
    ).structuredContent,
  );
  for (let i = 0; i < 90 && ["queued", "running"].includes(job.state); i++) {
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
  report.video = {
    source: e.canonicalUrl,
    selected: v.source,
    state: job.state,
    error: job.error,
  };
  if (job.fileAssetId) {
    const media = await client.callTool({
      name: "read_asset",
      arguments: { id: job.fileAssetId },
    });
    const uri = (media.structuredContent as { url: string }).url;
    const res = await fetch(uri, { headers });
    const b = Buffer.from(await res.arrayBuffer());
    await writeFile("/tmp/threads-live-video.mp4", b);
    execFileSync(
      "ffmpeg",
      ["-v", "error", "-i", "/tmp/threads-live-video.mp4", "-f", "null", "-"],
      { timeout: 120000 },
    );
    report.video = {
      ...(report.video as object),
      status: res.status,
      size: b.length,
      sha256: hash(b),
      fullDecode: true,
      unauthorized: (await fetch(uri)).status,
    };
  }
  report.legacyRejectsThreads =
    (
      await client.callTool({
        name: "extract_youtube",
        arguments: { url: e.canonicalUrl },
      })
    ).isError === true;
} catch (error) {
  report.error = String(error).replace(/https?:\/\/\S+/g, "[URL]");
} finally {
  await client.close();
  await writeFile(
    process.argv[3] ?? "docs/verification/threads-client-live.json",
    JSON.stringify(report, null, 2),
  );
  console.log(report);
}
