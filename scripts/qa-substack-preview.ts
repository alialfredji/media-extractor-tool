import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Extraction, Download } from "@extractor/contracts";
const privateFile = process.env.PREVIEW_PRIVATE_LINK_FILE;
if (!privateFile)
  throw new Error(
    "Set PREVIEW_PRIVATE_LINK_FILE to the private access file; never pass a grant on the command line.",
  );
const link = new URL(readFileSync(privateFile, "utf8").trim());
const token = new URLSearchParams(link.hash.slice(1)).get("access")!;
const origin = link.origin;
const headers = { Authorization: "Bearer " + token };
const client = new Client({
  name: "assistant-preview-acceptance-bridge",
  version: "1",
});
const report: Record<string, unknown> = {
  date: new Date().toISOString(),
  source: execSync("git rev-parse HEAD", { encoding: "utf8" }).trim(),
  dirty: !!execSync("git status --porcelain", { encoding: "utf8" }).trim(),
  origin,
  client:
    "MCP SDK bridge operated by assistant; target native AI-client installation remains untested",
  anonymous: {},
  files: [],
};
try {
  for (const path of ["/", "/api/health", "/mcp", "/api/assets/invalid"]) {
    const r = await fetch(origin + path, {
      signal: AbortSignal.timeout(15000),
    });
    (report.anonymous as Record<string, number>)[path] = r.status;
    const body = await r.text();
    if (
      path === "/" &&
      r.status === 200 &&
      /<title>Private preview<\/title>/.test(body)
    )
      continue;
    if (r.status !== 401 && r.status !== 403)
      throw new Error("Anonymous access was not denied");
  }
  await client.connect(
    new StreamableHTTPClientTransport(new URL(origin + "/mcp"), {
      requestInit: { headers },
    }),
  );
  const tool = async (name: string, args: Record<string, unknown>) => {
    const r = await client.callTool({ name, arguments: args });
    if (r.isError) throw new Error("Tool failed: " + name);
    return r;
  };
  const extract = async (url: string) =>
    (await tool("extract_media", { url }))
      .structuredContent as unknown as Extraction;
  const carousel = await extract(
    "https://substack.com/@marketersnotes/note/c-333837840",
  );
  const images = carousel.assets.filter((a) => a.kind === "image");
  if (images.length !== 7) throw new Error("Expected seven images");
  const image = (await tool("read_asset", {
    id: images[2].id,
  })) as CallToolResult;
  const inline = image.content.find((c) => c.type === "image");
  if (inline?.type !== "image")
    throw new Error("Third image was not delivered inline");
  const bytes = Buffer.from(inline.data, "base64");
  writeFileSync("/tmp/substack-third-reference.png", bytes, { mode: 0o600 });
  (report.files as unknown[]).push({
    kind: "third carousel reference",
    size: bytes.length,
    mime: inline.mimeType,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    delivery: "MCP image content; decoded for assistant visual inspection",
  });
  report.carousel = {
    count: images.length,
    order: images.map((a) => a.source?.id),
  };
  const article = await extract("https://dwarkesh.substack.com/p/robert-caro");
  report.article = {
    objectId: article.objectId,
    bodyLength: article.bodyLength ?? article.body?.length,
    links: article.linkCount ?? article.links?.length,
    summaryBytes: Buffer.byteLength(JSON.stringify(article)),
    inlineTruncated: article.inlineTruncated,
  };
  const captions = article.mediaTranscripts?.find(
    (t) => t.method === "captions",
  );
  if (captions) {
    const transcript = await tool("get_transcription", {
      id: captions.id,
      format: "vtt",
    });
    const exported = transcript.structuredContent as { url: string };
    if (new URL(exported.url).origin !== origin)
      throw new Error("Caption resource must use the protected public origin");
    const anonymousCaption = await fetch(exported.url);
    await anonymousCaption.body?.cancel();
    if (anonymousCaption.status !== 401)
      throw new Error("Anonymous caption export was not denied");
    const response = await fetch(exported.url, {
      headers,
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error("Timed caption resource unavailable");
    const vtt = await response.text();
    report.captions = {
      state: captions.state,
      segments: captions.totalSegments ?? captions.segments.length,
      exportAnonymousStatus: anonymousCaption.status,
      retrievedTimingSegments: (vtt.match(/ --> /g) ?? []).length,
      method: captions.method,
      retrieved: !!transcript.structuredContent,
    };
  } else report.captions = { state: "unavailable" };
  const acquire = async (
    extraction: Extraction,
    kind: "audio" | "video",
    label: string,
  ) => {
    const video = extraction;
    const media = video.assets.find((a) => a.kind === kind)!;
    let job = (
      await tool("download_asset", {
        extractionId: video.id,
        assetId: media.id,
      })
    ).structuredContent as unknown as Download;
    for (let n = 0; n < 240 && ["queued", "running"].includes(job.state); n++) {
      await new Promise((r) => setTimeout(r, 500));
      job = (await tool("get_download", { id: job.id }))
        .structuredContent as unknown as Download;
    }
    if (!job.fileAssetId) throw new Error("Protected video download failed");
    const resource = (await tool("read_asset", { id: job.fileAssetId }))
      .structuredContent as {
      url: string;
      expiresAt: string;
      filename: string;
      mime: string;
      size: number;
    };
    if (new URL(resource.url).origin !== origin)
      throw new Error("Media resource must use the protected public origin");
    const anonymousFile = await fetch(resource.url);
    await anonymousFile.body?.cancel();
    if (anonymousFile.status !== 401)
      throw new Error("Anonymous media resource was not denied");
    const file = await fetch(resource.url, {
      headers,
      signal: AbortSignal.timeout(30000),
    });
    if (!file.ok)
      throw new Error("Protected media resource could not be retrieved");
    const content = Buffer.from(await file.arrayBuffer());
    (report.files as unknown[]).push({
      kind: label,
      anonymousStatus: anonymousFile.status,
      resourceOrigin: new URL(resource.url).origin,
      size: content.length,
      mime: resource.mime,
      sha256: createHash("sha256").update(content).digest("hex"),
      expiresAt: resource.expiresAt,
      filename: resource.filename,
    });
  };
  await acquire(article, "audio", "public podcast audio");
  const video = await extract(
    "https://substack.com/@mdebaugh/note/c-334702421",
  );
  await acquire(video, "video", "Note video");
  report.status = "passed";
} catch (error) {
  report.status = "failed";
  report.reason = String(error).replace(/https?:\S+/g, "[redacted URL]");
} finally {
  await client.close();
  writeFileSync(
    "docs/verification/substack/protected-client.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log({
    status: report.status,
    files: (report.files as unknown[]).length,
    captions: report.captions,
  });
}
