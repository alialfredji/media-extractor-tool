import { afterEach, expect, it, vi } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { fetchBounded } from "@extractor/transport";
import type { Server } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ExtractionService } from "./service";
import { createHttpApp } from "./http";
import { threadsAdapter } from "./platforms";
import {
  parseThreadsEmbed,
  parseThreadsPage,
  threadsExtraction,
} from "@extractor/threads";

const url = "https://www.threads.com/@alice/post/ABC123";
const html =
  '<meta property="og:title" content="Alice (&#064;alice) on Threads" /><meta property="og:description" content="Root text" />';
const embed =
  '<div class="BodyContainerNoThreadLine"><span class="BodyTextContainer">Root text</span><div class="MediaScrollContainer"><div class="MediaContainer"><div class="MediaScrollImageContainer"><img src="https://scontent.cdninstagram.com/v/one.webp" /></div><div class="MediaScrollImageContainer"><video><source src="https://instagram.fbcdn.net/o1/v/t16/two.mp4" /></video></div><div class="MediaScrollImageContainer"><video><source src="https://instagram.fbcdn.net/o1/v/t16/three.mp4" /></video></div></div></div><div class="PostDateContainer">Today</div></div>';
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/l8=",
  "base64",
);
vi.mock("@extractor/transport", async (original) => ({
  ...(await original<typeof import("@extractor/transport")>()),
  fetchBounded: vi.fn(),
}));
const mockedFetch = vi.mocked(fetchBounded);
const mp4 = (color: string, audio = false) =>
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    `color=c=${color}:s=64x64:r=2:d=1`,
    ...(audio ? ["-f", "lavfi", "-i", "sine=frequency=440:duration=1"] : []),
    "-c:v",
    "mpeg4",
    ...(audio ? ["-c:a", "aac", "-shortest"] : []),
    "-movflags",
    "+frag_keyframe+empty_moov",
    "-f",
    "mp4",
    "pipe:1",
  ]);
let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
});

it("routes each selected Threads video through shared speech and reports a silent source over MCP", async () => {
  const directory = await mkdtemp(resolve(tmpdir(), "threads-speech-service-"));
  const threeVideos =
    '<div class="BodyContainerNoThreadLine"><span class="BodyTextContainer">Root text</span><div class="MediaScrollContainer"><div class="MediaContainer">' +
    ["one", "two", "silent"]
      .map(
        (name) =>
          `<div class="MediaScrollImageContainer"><video><source src="https://instagram.fbcdn.net/o1/v/t16/${name}.mp4" /></video></div>`,
      )
      .join("") +
    '</div></div><div class="PostDateContainer">Today</div></div>';
  const media = [mp4("red", true), mp4("blue", true), mp4("black")];
  const selected: string[] = [];
  mockedFetch.mockImplementation(async (mediaUrl) => {
    const index = ["one", "two", "silent"].findIndex((name) =>
      mediaUrl.includes(`/${name}.mp4`),
    );
    if (index < 0) throw new Error("Unexpected fixture source");
    selected.push(String(mediaUrl));
    return { bytes: media[index], mime: "video/mp4" } as Awaited<
      ReturnType<typeof fetchBounded>
    >;
  });
  const adapter = {
    ...threadsAdapter,
    extract: vi.fn(async () =>
      threadsExtraction(
        parseThreadsPage(html, url),
        url,
        parseThreadsEmbed(threeVideos),
      ),
    ),
  };
  const service = new ExtractionService({
    dataDir: directory,
    adapters: [adapter],
    speech: {
      provider: {
        id: "fixture",
        model: "fixture",
        availability: () => ({ available: true, reason: null }),
        transcribe: vi.fn(async () => ({
          text: "Fixture speech",
          language: "en",
          segments: [{ start: 0, duration: 0.5, text: "Fixture speech" }],
        })),
      },
      prepare: async (_source, duration, dir) => {
        const path = resolve(dir, "chunk.wav");
        await writeFile(path, "fixture audio chunk");
        return [{ path, duration, offset: 0 }];
      },
    },
  });
  await service.ready;
  const server = createHttpApp(service).listen(0, "127.0.0.1");
  await new Promise<void>((done) => server.once("listening", done));
  const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const client = new Client({ name: "threads-speech-fixture", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${origin}/mcp`)),
  );
  cleanup = async () => {
    await client.close();
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
    await service.close();
    await rm(directory, { recursive: true, force: true });
  };
  const extracted = await client.callTool({
    name: "extract_media",
    arguments: { url },
  });
  expect(extracted.isError).toBeFalsy();
  const value = extracted.structuredContent as {
    mediaTranscripts: Array<{ id: string; assetId: string }>;
    assets: Array<{ id: string }>;
  };
  expect(value.mediaTranscripts).toHaveLength(3);
  const states = [];
  for (const job of value.mediaTranscripts) {
    await vi.waitFor(() =>
      expect(["queued", "running"]).not.toContain(
        service.getTranscription(job.id).state,
      ),
    );
    const actual = await client.callTool({
      name: "get_transcription",
      arguments: { id: job.id },
    });
    states.push(actual.structuredContent);
  }
  expect(states.map((state) => (state as { state: string }).state)).toEqual([
    "complete",
    "complete",
    "no_audio",
  ]);
  expect(value.mediaTranscripts.map((job) => job.assetId)).toEqual(
    value.assets.map((asset) => asset.id),
  );
  expect(selected.map((mediaUrl) => mediaUrl.split("/").at(-1)).sort()).toEqual(
    ["one.mp4", "silent.mp4", "two.mp4"],
  );
});

it("keeps Threads source ownership through HTTP and actual local MCP image delivery", async () => {
  const directory = await mkdtemp(resolve(tmpdir(), "threads-service-test-"));
  let now = Date.now();
  const videos = [mp4("red"), mp4("blue")];
  const adapter = {
    ...threadsAdapter,
    extract: vi.fn(async () =>
      threadsExtraction(
        parseThreadsPage(html, url),
        url,
        parseThreadsEmbed(embed),
      ),
    ),
    image: vi.fn(async () => ({
      bytes: png,
      mime: "image/png",
      width: 1,
      height: 1,
    })),
    check: vi.fn(async () => ({
      ffprobe: { available: true, version: "fixture" },
    })),
    video: vi.fn(
      async (input: {
        asset: { source?: { id: string } };
        outputDir: string;
        signal?: AbortSignal;
      }) => {
        const index = input.asset.source?.id === "ABC123:1" ? 0 : 1;
        const bytes = videos[index];
        const path = resolve(input.outputDir, `selected-${index}.mp4`);
        await writeFile(path, bytes);
        return {
          path,
          mime: "video/mp4",
          size: bytes.length,
          width: 64,
          height: 64,
          codecs: "mpeg4",
        };
      },
    ),
  };
  const service = new ExtractionService({
    dataDir: directory,
    adapters: [adapter],
    retentionMs: 5_000,
    now: () => now,
  });
  await service.ready;
  const server: Server = createHttpApp(service).listen(0, "127.0.0.1");
  await new Promise<void>((done) => server.once("listening", done));
  const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const client = new Client({
    name: "threads-fixture-client",
    version: "1.0.0",
  });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${origin}/mcp`)),
  );
  cleanup = async () => {
    await client.close();
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
    await service.close();
    await rm(directory, { recursive: true, force: true });
  };
  const http = await fetch(`${origin}/api/extractions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ url }),
  });
  expect(http.status).toBe(200);
  const value = await http.json();
  expect(
    value.assets.map(
      (a: { source: { id: string; owner: string } }) => a.source,
    ),
  ).toEqual([
    { id: "ABC123:0", owner: "root" },
    { id: "ABC123:1", owner: "root" },
    { id: "ABC123:2", owner: "root" },
  ]);
  const image = await fetch(`${origin}/api/assets/${value.assets[0].id}`);
  expect(Buffer.from(await image.arrayBuffer())).toEqual(png);
  const mcp = await client.callTool({
    name: "extract_media",
    arguments: { url },
  });
  expect(mcp.isError).toBeFalsy();
  const mcpValue = mcp.structuredContent as typeof value;
  expect(
    mcpValue.assets.map((a: { source: { id: string } }) => a.source.id),
  ).toEqual(["ABC123:0", "ABC123:1", "ABC123:2"]);
  const asset = await client.callTool({
    name: "read_asset",
    arguments: { id: mcpValue.assets[0].id },
  });
  const delivered = asset as {
    structuredContent?: { delivery?: string };
    content?: Array<{ type: string; data?: string }>;
  };
  expect(delivered.structuredContent?.delivery).toBe("image");
  expect(
    delivered.content?.some(
      (item) =>
        item.type === "image" &&
        typeof item.data === "string" &&
        Buffer.from(item.data, "base64").equals(png),
    ),
  ).toBe(true);
  const callsBeforeAlias = adapter.extract.mock.calls.length;
  const legacy = await client.callTool({
    name: "extract_youtube",
    arguments: { url },
  });
  expect(legacy.isError).toBe(true);
  expect(adapter.extract).toHaveBeenCalledTimes(callsBeforeAlias);
  const deliveredVideos: Buffer[] = [];
  const preparedIds: string[] = [];
  for (let index = 1; index <= 2; index++) {
    const selected = value.assets[index];
    const start = await fetch(`${origin}/api/downloads`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        extractionId: value.id,
        assetId: selected.id,
        quality: "best",
      }),
    });
    expect(start.status).toBe(202);
    const initial = await start.json();
    let job = initial;
    for (
      let attempt = 0;
      attempt < 50 && job.state !== "completed";
      attempt++
    ) {
      await new Promise((done) => setTimeout(done, 20));
      job = await (await fetch(`${origin}/api/downloads/${initial.id}`)).json();
    }
    expect(job.state).toBe("completed");
    const httpBytes = Buffer.from(
      await (
        await fetch(`${origin}/api/assets/${job.fileAssetId}?mode=download`)
      ).arrayBuffer(),
    );
    expect(httpBytes).toEqual(videos[index - 1]);
    const read = await client.callTool({
      name: "read_asset",
      arguments: { id: job.fileAssetId, mode: "download" },
    });
    const link = (read.content as Array<{ type: string; uri?: string }>).find(
      (item) => item.type === "resource_link",
    );
    expect(link?.type).toBe("resource_link");
    if (link?.type !== "resource_link")
      throw new Error("Video resource link missing");
    const linkedBytes = Buffer.from(
      await (await fetch(link.uri!)).arrayBuffer(),
    );
    expect(linkedBytes).toEqual(httpBytes);
    deliveredVideos.push(linkedBytes);
    preparedIds.push(job.fileAssetId);
  }
  expect(deliveredVideos[0].equals(deliveredVideos[1])).toBe(false);
  const originalAsset = value.assets[1].id;
  expect((await fetch(`${origin}/api/assets/${originalAsset}`)).status).toBe(
    409,
  );
  expect(
    (
      await client.callTool({
        name: "read_asset",
        arguments: { id: originalAsset },
      })
    ).isError,
  ).toBe(true);
  let acquisitionStarted = false;
  adapter.video.mockImplementationOnce(
    async ({
      signal,
    }: {
      asset: { source?: { id: string } };
      outputDir: string;
      signal?: AbortSignal;
    }) => {
      signal?.throwIfAborted();
      acquisitionStarted = true;
      return new Promise((_resolve, reject) =>
        signal?.addEventListener(
          "abort",
          () => reject(new Error("cancelled")),
          { once: true },
        ),
      );
    },
  );
  const pendingResponse = await fetch(`${origin}/api/downloads`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      extractionId: value.id,
      assetId: originalAsset,
      quality: "best",
    }),
  });
  const pending = await pendingResponse.json();
  await vi.waitFor(() => expect(acquisitionStarted).toBe(true));
  const cancelled = await client.callTool({
    name: "cancel_download",
    arguments: { id: pending.id },
  });
  expect(cancelled.structuredContent).toMatchObject({
    state: "cancelled",
    fileAssetId: null,
  });
  const retry = await client.callTool({
    name: "download_asset",
    arguments: {
      extractionId: value.id,
      assetId: originalAsset,
      quality: "best",
    },
  });
  const retryId = (retry.structuredContent as { id: string }).id;
  await vi.waitFor(() =>
    expect(service.getDownload(retryId).state).toBe("completed"),
  );
  now += 6_000;
  expect((await fetch(`${origin}/api/assets/${originalAsset}`)).status).toBe(
    404,
  );
  expect((await fetch(`${origin}/api/assets/${preparedIds[0]}`)).status).toBe(
    404,
  );
  expect(
    (
      await client.callTool({
        name: "read_asset",
        arguments: { id: originalAsset },
      })
    ).isError,
  ).toBe(true);
  expect(
    (
      await client.callTool({
        name: "read_asset",
        arguments: { id: preparedIds[0] },
      })
    ).isError,
  ).toBe(true);
});

it("remaps every context asset reference and pages HTTP/MCP service sections", async () => {
  const directory = await mkdtemp(resolve(tmpdir(), "threads-context-"));
  const e = threadsExtraction(
    parseThreadsPage(html, url),
    url,
    parseThreadsEmbed(embed),
  );
  e.assets.push({
    ...e.assets[0],
    id: "provider-thumbnail",
    kind: "thumbnail",
  });
  e.assets[1].thumbnailId = "provider-thumbnail";
  e.context = [
    {
      id: "quote",
      kind: "quoted_post",
      url: null,
      parentId: null,
      text: "Quote",
      author: "other",
      assetIds: [e.assets[0].id],
    },
  ];
  e.conversation = {
    scope: "public_snapshot",
    state: "partial",
    reason: "Fixture",
    capturedCount: 1,
    reportedReplyCount: 5,
    truncated: true,
    items: [{ ...e.context[0], id: "reply", kind: "reply" }],
  };
  const service = new ExtractionService({
    dataDir: directory,
    adapters: [{ ...threadsAdapter, extract: async () => e }],
  });
  cleanup = async () => {
    await service.close();
    await rm(directory, { recursive: true, force: true });
  };
  const value = await service.extract({ url });
  expect(value.context?.[0].assetIds).toEqual([value.assets[0].id]);
  expect(value.conversation?.items[0].assetIds).toEqual([value.assets[0].id]);
  expect(value.assets[0].id).not.toBe(e.assets[0].id);
  expect(value.assets[1].thumbnailId).toBe(value.assets.at(-1)?.id);
  expect(
    service.get({ id: value.id, section: "conversation", limit: 1 }),
  ).toMatchObject({
    total: 1,
    capturedCount: 1,
    reportedReplyCount: 5,
    items: [{ id: "reply" }],
  });
  expect(
    service.get({ id: value.id, section: "context", start: 1, limit: 1 }),
  ).toMatchObject({ total: 1, items: [] });
});

it("delivers selected audio through real HTTP and MCP with a usable filename", async () => {
  const directory = await mkdtemp(resolve(tmpdir(), "threads-audio-http-"));
  const bytes = execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=500:duration=0.5",
    "-c:a",
    "pcm_s16le",
    "-f",
    "wav",
    "pipe:1",
  ]);
  const extraction = threadsExtraction(parseThreadsPage(html, url), url);
  extraction.assets = [
    {
      id: "source-audio",
      kind: "audio",
      source: { id: "ABC123:0", owner: "root", postId: "ABC123" },
      url: "https://instagram.fbcdn.net/v/t39/audio.wav",
      width: null,
      height: null,
      alt: null,
      mime: null,
      actions: ["download"],
    },
  ];
  mockedFetch.mockResolvedValue({
    bytes,
    mime: "audio/wav",
    url: extraction.assets[0].url!,
  });
  const service = new ExtractionService({
    dataDir: directory,
    adapters: [{ ...threadsAdapter, extract: async () => extraction }],
  });
  await service.ready;
  const server: Server = createHttpApp(service).listen(0, "127.0.0.1");
  await new Promise<void>((done) => server.once("listening", done));
  const origin =
    "http://127.0.0.1:" + (server.address() as { port: number }).port;
  const client = new Client({ name: "audio-delivery", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(origin + "/mcp")),
  );
  cleanup = async () => {
    await client.close();
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
    await service.close();
    await rm(directory, { recursive: true, force: true });
  };
  const e = await service.extract({ url });
  const job = await service.download({
    extractionId: e.id,
    assetId: e.assets[0].id,
  });
  await vi.waitFor(() =>
    expect(
      service.getDownload(job.id).state,
      service.getDownload(job.id).error ?? "",
    ).toBe("completed"),
  );
  const completed = service.getDownload(job.id);
  expect(completed.mime).toBe("audio/wav");
  const result = await client.callTool({
    name: "read_asset",
    arguments: { id: completed.fileAssetId!, mode: "download" },
  });
  expect(result.isError).not.toBe(true);
  const res = await fetch((result.structuredContent as { url: string }).url);
  expect(res.headers.get("content-disposition")).toMatch(/\.wav"$/);
  expect(Buffer.from(await res.arrayBuffer())).toEqual(bytes);
});
