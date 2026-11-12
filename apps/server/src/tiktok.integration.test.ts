import { afterEach, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Download, Extraction } from "@extractor/contracts";
import { fetchBounded } from "@extractor/transport";
import sharp from "sharp";
import { createHttpApp } from "./http";
import { ExtractionService } from "./service";

vi.mock("@extractor/transport", async (original) => ({
  ...(await original<typeof import("@extractor/transport")>()),
  fetchBounded: vi.fn(),
}));

const ids = ["6718335390845095173", "6718335390845095174"];
const url = (id: string) => `https://www.tiktok.com/@maker/video/${id}`;
const media = (id: string) => `https://v16-webapp-prime.tiktok.com/video/${id}`;
const subtitle = `https://p16-common-sign.tiktokcdn-eu.com/own.vtt`;
let jpeg: Buffer<ArrayBuffer>;
let service: ExtractionService | undefined;
let server: Server | undefined;
let client: Client | undefined;
let directory: string | undefined;

afterEach(async () => {
  await client?.close();
  server?.closeAllConnections();
  if (server)
    await new Promise<void>((resolve) => server!.close(() => resolve()));
  await service?.close();
  if (directory) await rm(directory, { recursive: true, force: true });
  client = undefined;
  server = undefined;
  service = undefined;
  directory = undefined;
  vi.mocked(fetchBounded).mockReset();
});

function page(id: string, withCaption: boolean) {
  const item = {
    id,
    desc: `Own video ${id}`,
    author: { uniqueId: "maker" },
    video: {
      duration: 1,
      playAddr: media(id),
      cover: `https://p16-common-sign.tiktokcdn-eu.com/${id}.jpg`,
      subtitleInfos: withCaption
        ? [{ LanguageCodeName: "en", Url: subtitle }]
        : [],
    },
  };
  return `<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({ __DEFAULT_SCOPE__: { "webapp.video-detail": { statusCode: 0, itemInfo: { itemStruct: item } } } })}</script>`;
}

async function waitFor(id: string) {
  let job = service!.getDownload(id);
  for (
    let attempt = 0;
    attempt < 200 && ["queued", "running"].includes(job.state);
    attempt++
  ) {
    await new Promise((resolve) => setTimeout(resolve, 10));
    job = service!.getDownload(id);
  }
  return job;
}

it("keeps TikTok source IDs, owned captions, selected bytes and failures through HTTP and actual MCP", async () => {
  directory = await mkdtemp(join(tmpdir(), "tiktok-service-"));
  const sample = join(directory, "sample.mp4");
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=c=black:s=16x16:r=5:d=1",
    "-c:v",
    "mpeg4",
    "-y",
    sample,
  ]);
  const videoBytes = readFileSync(sample);
  jpeg = Buffer.from(
    await sharp({
      create: { width: 2, height: 2, channels: 3, background: "black" },
    })
      .jpeg()
      .toBuffer(),
  );
  const fetched: string[] = [];
  vi.mocked(fetchBounded).mockImplementation(async (input) => {
    const value = String(input);
    fetched.push(value);
    if (value === url(ids[0]) || value === url(ids[1]))
      return {
        bytes: Buffer.from(page(value.slice(-19), value === url(ids[0]))),
        mime: "text/html" as const,
        url: value,
      };
    if (value === subtitle)
      return {
        bytes: Buffer.from(
          "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nOWN CAPTION",
        ),
        mime: "text/vtt" as const,
        url: value,
      };
    if (value === media(ids[0]))
      return { bytes: videoBytes, mime: "video/mp4" as const, url: value };
    if (value === media(ids[1]))
      throw new Error("HTTP 403 signed-provider-url-secret");
    if (value.endsWith(".jpg"))
      return { bytes: jpeg, mime: "image/jpeg" as const, url: value };
    throw new Error("Unexpected provider boundary request");
  });
  service = new ExtractionService({ dataDir: directory });
  await service.ready;
  server = createHttpApp(service).listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => {
    server!.once("listening", resolve);
    server!.once("error", reject);
  });
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const request = (path: string, body?: unknown) =>
    fetch(
      base + path,
      body === undefined
        ? undefined
        : {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          },
    );
  client = new Client({ name: "tiktok-integration", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${base}/mcp`)),
  );

  const legacy = await client.callTool({
    name: "extract_youtube",
    arguments: { url: url(ids[0]) },
  });
  expect(vi.mocked(fetchBounded)).not.toHaveBeenCalled();
  expect(legacy.isError).toBe(true);
  expect(JSON.stringify(legacy.content)).toContain("unsupported_url");
  const tools = await client.listTools();
  const genericHelp = tools.tools.find(
    (tool) => tool.name === "extract_media",
  )?.description;
  expect(genericHelp).toMatch(/YouTube.*TikTok/);
  expect(genericHelp).toMatch(/configured.*available/i);

  const first = (await (
    await request("/api/extractions", { url: url(ids[0]) })
  ).json()) as Extraction;
  const second = (
    await client.callTool({
      name: "extract_media",
      arguments: { url: url(ids[1]) },
    })
  ).structuredContent as Extraction;
  expect(first.objectId).toBe(ids[0]);
  expect(second.objectId).toBe(ids[1]);
  expect(first.assets[0].source?.id).toBe(ids[0]);
  expect(second.assets[0].source?.id).toBe(ids[1]);
  expect(first.assets[0].id).not.toBe(second.assets[0].id);
  expect(first.transcript.text).toBe("OWN CAPTION");
  expect(first.assets[0].captions?.text).toBe("OWN CAPTION");
  expect(second.transcript.state).toBe("unavailable");
  expect(JSON.stringify(second)).not.toContain("OWN CAPTION");

  const image = first.assets.find((asset) => asset.kind === "thumbnail")!;
  const imageResponse = await request(`/api/assets/${image.id}`);
  expect(imageResponse.status).toBe(200);
  expect(Buffer.from(await imageResponse.arrayBuffer())).toEqual(jpeg);
  const mcpImage = await client.callTool({
    name: "read_asset",
    arguments: { id: image.id },
  });
  const imageBlock = (
    mcpImage.content as Array<{ type: string; data?: string }>
  ).find((block) => block.type === "image")!;
  expect(Buffer.from(imageBlock.data!, "base64")).toEqual(jpeg);

  const started = (await (
    await request("/api/downloads", {
      extractionId: first.id,
      assetId: first.assets[0].id,
    })
  ).json()) as Download;
  const completed = await waitFor(started.id);
  expect(completed.state).toBe("completed");
  const fileResponse = await request(`/api/assets/${completed.fileAssetId}`);
  expect(fileResponse.status).toBe(200);
  expect(Buffer.from(await fileResponse.arrayBuffer())).toEqual(videoBytes);
  const mcpFile = await client.callTool({
    name: "read_asset",
    arguments: { id: completed.fileAssetId },
  });
  expect(mcpFile.structuredContent).toMatchObject({
    mime: "video/mp4",
    size: videoBytes.length,
  });
  const resource = (
    mcpFile.content as Array<{ type: string; uri?: string }>
  ).find((block) => block.type === "resource_link");
  expect(resource?.uri).toBeTruthy();
  const linkedResponse = await fetch(resource!.uri!);
  expect(linkedResponse.status).toBe(200);
  expect(Buffer.from(await linkedResponse.arrayBuffer())).toEqual(videoBytes);

  const bad = await client.callTool({
    name: "download_asset",
    arguments: { extractionId: second.id, assetId: second.assets[0].id },
  });
  const failed = await waitFor((bad.structuredContent as Download).id);
  expect(failed.state).toBe("failed");
  expect(failed.fileAssetId).toBeNull();
  expect(JSON.stringify(failed)).not.toContain("signed-provider-url-secret");
  expect(
    fetched.filter((value) => value.startsWith("https://v16-webapp-prime")),
  ).toEqual([media(ids[0]), media(ids[1])]);
});
