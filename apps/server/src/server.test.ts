import { afterEach, describe, expect, it, vi } from "vitest";
import {
  mkdtemp,
  readdir,
  rm,
  writeFile,
  mkdir,
  truncate,
} from "node:fs/promises";
import { readFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import sharp from "sharp";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { request as rawRequest, type Server } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { fixture } from "../../../packages/contracts/src/fixtures";
import type { Download, Extraction } from "@extractor/contracts";
import { createHttpApp } from "./http";
import { ExtractionService, publicError, type ServiceOptions } from "./service";
import { youtubeAdapter } from "./platforms";
import { runtimeConfig } from "./runtime";
import { identifyLinkedInUrl } from "@extractor/linkedin";
import { speechConfig } from "./speech/config";

function previewLimits() {
  const compose = readFileSync(resolve("deploy/compose.yaml"), "utf8");
  const env = Object.fromEntries(
    [...compose.matchAll(/^      (EXTRACTOR_MAX_\w+): "(\d+)"$/gm)].map(
      ([, key, value]) => [key, value],
    ),
  );
  return runtimeConfig(env, "/app");
}

const instances: Array<{
  service: ExtractionService;
  server?: Server;
  directory: string;
  client?: Client;
}> = [];
const imageBytes = Buffer.from("bounded fixture image");
const source = "https://www.youtube.com/watch?v=jNQXAC9IVRw";

async function setup(
  options: Partial<ServiceOptions> = {},
  httpOptions: Parameters<typeof createHttpApp>[1] = {},
) {
  const directory = await mkdtemp(resolve(tmpdir(), "youtube-server-test-"));
  const service = new ExtractionService({
    ...options,
    dataDir: directory,
    dependencies: {
      extract: vi.fn(async () => fixture()),
      image: vi.fn(async () => ({
        bytes: imageBytes,
        mime: "image/png",
        width: 8,
        height: 4,
      })),
      check: vi.fn(async () => ({
        "yt-dlp": { available: true, version: "fixture" },
        ffmpeg: { available: true, version: "fixture" },
      })),
      video: vi.fn(async ({ outputDir, signal }) => {
        if (signal?.aborted) throw new Error("cancelled");
        const path = resolve(outputDir, "fixture.mp4");
        await writeFile(path, "0123456789");
        return {
          path,
          mime: "video/mp4",
          size: 10,
          width: 8,
          height: 4,
          codecs: "h264",
        };
      }),
      ...options.dependencies,
    },
  });
  await service.ready;
  const instance: (typeof instances)[number] = { service, directory };
  instances.push(instance);
  const server = createHttpApp(service, httpOptions).listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  instance.server = server;
  const port = (server.address() as { port: number }).port;
  const url = `http://127.0.0.1:${port}`;
  const request = async (
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) =>
    fetch(`${url}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json", ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const mcp = async () => {
    const client = new Client({
      name: "actual-sdk-integration-test",
      version: "1.0.0",
    });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${url}/mcp`)),
    );
    instance.client = client;
    return client;
  };
  return { service, server, directory, url, request, mcp };
}
async function finished(service: ExtractionService, id: string) {
  let result = service.getDownload(id);
  for (
    let i = 0;
    i < 200 && ["queued", "running"].includes(result.state);
    i++
  ) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    result = service.getDownload(id);
  }
  return result;
}
afterEach(async () => {
  for (const instance of instances.splice(0)) {
    await instance.client?.close();
    instance.server?.closeAllConnections();
    if (instance.server)
      await new Promise<void>((resolve) =>
        instance.server!.close(() => resolve()),
      );
    await instance.service.close();
    await rm(instance.directory, { recursive: true, force: true });
  }
});

describe("shared HTTP and MCP service", () => {
  it.each([
    "youtube",
    "threads",
    "instagram",
    "linkedin",
    "x",
    "tiktok",
    "substack",
  ] as const)(
    "delivers oversized %s images as pixels and signed originals through protected access",
    async (platform) => {
      const bytes = await sharp(randomBytes(1800 * 1800 * 3), {
        raw: { width: 1800, height: 1800, channels: 3 },
      })
        .png()
        .toBuffer();
      expect(bytes.length).toBeGreaterThan(1024 * 1024);
      const value = fixture();
      value.platform = platform;
      const { service, url, request } = await setup(
        {
          adapters: [
            {
              ...youtubeAdapter,
              id: platform,
              identify: () => ({ canonicalUrl: source }),
              extract: async () => value,
              image: async () => ({
                bytes,
                mime: "image/png",
                width: 1800,
                height: 1800,
              }),
            },
          ],
        },
        { access: { token: "test-private-grant" } },
      );
      const extraction = await service.extract({ url: source });
      const client = new Client({ name: "protected-image-test", version: "1" });
      try {
        await client.connect(
          new StreamableHTTPClientTransport(new URL(url + "/mcp"), {
            requestInit: {
              headers: { Authorization: "Bearer test-private-grant" },
            },
          }),
        );
        const result = await client.callTool({
          name: "read_asset",
          arguments: { id: extraction.assets[0].id },
        });
        expect(result.isError).toBeFalsy();
        expect(result.structuredContent).toMatchObject({
          delivery: "image",
          preview: { resized: true, mime: "image/jpeg" },
        });
        const content = result.content as Array<{
          type: string;
          data?: string;
          uri?: string;
        }>;
        const pixels = Buffer.from(
          content.find((b) => b.type === "image")!.data!,
          "base64",
        );
        expect(pixels.length).toBeLessThanOrEqual(1024 * 1024);
        expect((await sharp(pixels).metadata()).width).toBe(1568);
        const link = content.find((b) => b.type === "resource_link")!.uri!;
        const response = await fetch(link);
        expect(response.status).toBe(200);
        expect(response.headers.get("cache-control")).toBe("no-store");
        expect(response.headers.get("referrer-policy")).toBe("no-referrer");
        expect(Buffer.from(await response.arrayBuffer()).equals(bytes)).toBe(
          true,
        );
        expect((await fetch(link, { method: "HEAD" })).status).toBe(200);
        const crossOrigin = await fetch(link, {
          headers: { Origin: "https://ai-client.example" },
        });
        expect(crossOrigin.status).toBe(200);
        expect(crossOrigin.headers.get("access-control-allow-origin")).toBe(
          "*",
        );
        expect(crossOrigin.headers.get("cross-origin-resource-policy")).toBe(
          "cross-origin",
        );
        await crossOrigin.arrayBuffer();
        expect(
          (await fetch(link.replace("/api/media/", "/api/%6dedia/"))).status,
        ).toBe(401);
        expect(
          (await fetch(link, { headers: { Range: "bytes=0-9" } })).status,
        ).toBe(206);
        expect(
          (await request("/api/assets/" + extraction.assets[0].id)).status,
        ).toBe(401);
        expect((await request("/api/health")).status).toBe(401);
        for (const changed of [
          link.replace("mode=preview", "mode=download"),
          link.replace(/signature=./, "signature=!"),
          link + "&url=https://evil.test",
          link.replace(extraction.assets[0].id, extraction.assets[1].id),
        ])
          expect((await fetch(changed)).status).toBe(401);
        expect((await fetch(link, { method: "POST" })).status).toBe(401);
      } finally {
        await client.close();
      }
    },
  );
  it.each([
    "youtube",
    "threads",
    "instagram",
    "linkedin",
    "x",
    "tiktok",
    "substack",
  ] as const)(
    "returns decoded %s video samples and anonymously fetchable original bytes",
    async (platform) => {
      const value = fixture();
      value.platform = platform;
      const { service, mcp } = await setup({
        adapters: [
          {
            ...youtubeAdapter,
            id: platform,
            identify: () => ({ canonicalUrl: source }),
            extract: async () => value,
            // This fixture downloader needs FFmpeg, not the production yt-dlp binary.
            check: async () => ({
              ffmpeg: { available: true, version: "fixture" },
            }),
            video: async ({ outputDir }) => {
              const path = resolve(outputDir, "real.mp4");
              execFileSync("ffmpeg", [
                "-nostdin",
                "-v",
                "error",
                "-f",
                "lavfi",
                "-i",
                "testsrc2=size=128x96:rate=10",
                "-t",
                "1",
                "-c:v",
                "libx264",
                path,
              ]);
              return {
                path,
                mime: "video/mp4",
                size: readFileSync(path).length,
                width: 128,
                height: 96,
                codecs: "h264",
              };
            },
          },
        ],
      });
      const extraction = await service.extract({ url: source });
      const initial = await service.download({
        extractionId: extraction.id,
        assetId: extraction.assets[1].id,
      });
      await vi.waitFor(
        () => {
          expect(service.getDownload(initial.id).state).toBe("completed");
        },
        { timeout: 10_000, interval: 25 },
      );
      const job = service.getDownload(initial.id);
      const result = await (
        await mcp()
      ).callTool({ name: "read_asset", arguments: { id: job.fileAssetId } });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        videoFrames: [{ seconds: 0.1 }, { seconds: 0.5 }, { seconds: 0.9 }],
        media: { durationSeconds: 1, width: 128, height: 96, hasAudio: false },
      });
      const content = result.content as Array<{
        type: string;
        data?: string;
        uri?: string;
      }>;
      const frames = content.filter((b) => b.type === "image");
      expect(frames).toHaveLength(3);
      for (const frame of frames)
        expect(
          (await sharp(Buffer.from(frame.data!, "base64")).metadata()).format,
        ).toBe("jpeg");
      expect(
        (
          await fetch(content.find((b) => b.type === "resource_link")!.uri!)
        ).headers.get("content-type"),
      ).toBe("video/mp4");
    },
    15_000,
  );
  it("bounds Substack defaults while retaining full body, paged timing and authenticated export resources", async () => {
    const value = fixture();
    value.platform = "substack";
    value.kind = "article";
    value.canonicalUrl = "https://example.substack.com/p/long";
    value.body = "b".repeat(10000);
    value.description = value.body;
    value.transcript = {
      ...value.transcript,
      text: "caption ".repeat(1250),
      segments: Array.from({ length: 200 }, (_, i) => ({
        start: i,
        duration: 1,
        text: "Segment " + i,
      })),
    };
    value.assets = [
      {
        ...value.assets.find((a) => a.kind === "video")!,
        id: "media",
        source: { id: "provider-media", owner: "root" },
        captions: value.transcript,
      },
      ...Array.from({ length: 15 }, (_, i) => ({
        id: "image-" + i,
        kind: "image" as const,
        url: "https://substackcdn.com/image.png",
        width: null,
        height: null,
        alt: null,
        mime: "image/png",
        actions: ["preview" as const],
      })),
    ];
    const { request, mcp, service } = await setup(
      {
        adapters: [
          {
            ...youtubeAdapter,
            id: "substack",
            identify: () => ({ canonicalUrl: value.canonicalUrl }),
            extract: async () => structuredClone(value),
          },
        ],
      },
      { resourceOrigin: "https://preview.example" },
    );
    const r = await request("/api/extractions", { url: value.canonicalUrl });
    expect(r.status).toBe(200);
    const summary = await r.json();
    expect(summary.body).toHaveLength(4000);
    expect(summary.bodyLength).toBe(10000);
    expect(summary.assetCount).toBe(18);
    expect(summary.assets).toHaveLength(12);
    expect(summary.inlineTruncated).toBe(true);
    expect(JSON.stringify(summary).length).toBeLessThan(30000);
    const client = await mcp();
    const page = await client.callTool({
      name: "get_extraction",
      arguments: { id: summary.id, section: "body", start: 4000, limit: 1000 },
    });
    expect(page.structuredContent).toMatchObject({
      total: 10000,
      text: "b".repeat(1000),
    });
    const job = summary.mediaTranscripts[0];
    const transcript = await client.callTool({
      name: "get_transcription",
      arguments: { id: job.id, start: 50, limit: 5 },
    });
    expect(transcript.structuredContent).toMatchObject({
      totalSegments: 200,
      inlineTruncated: true,
    });
    expect(
      (transcript.structuredContent as { segments: { start: number }[] })
        .segments[0].start,
    ).toBe(50);
    const exportResult = await client.callTool({
      name: "get_transcription",
      arguments: { id: job.id, format: "vtt" },
    });
    expect(exportResult.content).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "resource_link" }),
      ]),
    );
    const resource = exportResult.structuredContent as { url: string };
    expect(new URL(resource.url).origin).toBe("https://preview.example");
    const file = await request(
      new URL(resource.url).pathname + new URL(resource.url).search,
    );
    expect((await file.text()).match(/-->/g)).toHaveLength(200);
    const jsonAsset = summary.assets.find(
      (a: import("@extractor/contracts").Asset) =>
        a.source?.id === "export-json",
    );
    const pending = await service.download({
      extractionId: summary.id,
      assetId: jsonAsset.id,
    });
    const download = await finished(service, pending.id);
    const exported = await (
      await request("/api/assets/" + download.fileAssetId)
    ).json();
    expect(exported.body).toHaveLength(10000);
    expect(exported.mediaTranscripts[0].segments).toHaveLength(200);
    const managed = await client.callTool({
      name: "read_asset",
      arguments: { id: download.fileAssetId },
    });
    expect(
      new URL((managed.structuredContent as { url: string }).url).origin,
    ).toBe("https://preview.example");
  });
  it("delivers selected podcast bytes, exact captions and paged comments through HTTP and MCP", async () => {
    const value = fixture();
    value.platform = "substack";
    value.kind = "article";
    value.canonicalUrl = "https://example.substack.com/p/podcast";
    value.body = "Public body";
    value.assets = [
      {
        ...value.assets.find((a) => a.kind === "video")!,
        kind: "audio",
        id: "podcast",
        source: { id: "provider-audio", owner: "root" },
        captions: value.transcript,
      },
    ];
    const adapter = {
      ...youtubeAdapter,
      id: "substack",
      identify: () => ({ canonicalUrl: value.canonicalUrl }),
      extract: async (input: { url: string }) => {
        expect(input.url).toContain("?commentId=2");
        return structuredClone(value);
      },
      check: async () => ({}),
      comments: async () => ({
        items: Array.from({ length: 55 }, (_, i) => ({
          id: String(i),
          objectId: value.objectId,
          parentId: null,
          body: "Reply " + i,
          author: null,
          publishedAt: null,
          likes: 0,
          replies: 0,
        })),
        state: "partial",
        reason: "Public response only",
        providerTotal: 55,
        fetched: 55,
        hasMore: false,
        target: null,
      }),
      video: async ({
        asset,
        outputDir,
      }: {
        asset: import("@extractor/contracts").Asset;
        outputDir: string;
      }) => {
        expect(asset.source?.id).toBe("provider-audio");
        const path = resolve(outputDir, "audio.mp3");
        await writeFile(path, "selected podcast bytes");
        return {
          path,
          mime: "audio/mpeg",
          size: 22,
          width: null,
          height: null,
          codecs: "mp3",
        };
      },
    };
    const { request, mcp, service } = await setup({ adapters: [adapter] });
    const extraction = await (
      await request("/api/extractions", {
        url: value.canonicalUrl + "?commentId=2",
      })
    ).json();
    expect(extraction.mediaTranscripts[0]).toMatchObject({
      method: "captions",
      assetId: extraction.assets[0].id,
    });
    const client = await mcp();
    const first = await (
      await request(`/api/extractions/${extraction.id}/comments`)
    ).json();
    expect(first.items).toHaveLength(50);
    expect(first.nextStart).toBe(50);
    const next = await client.callTool({
      name: "get_comments",
      arguments: { id: extraction.id, start: 50 },
    });
    expect((next.structuredContent as { items: unknown[] }).items).toHaveLength(
      5,
    );
    const pending = await client.callTool({
      name: "download_asset",
      arguments: {
        extractionId: extraction.id,
        assetId: extraction.assets[0].id,
      },
    });
    const job = await finished(
      service,
      (pending.structuredContent as Download).id,
    );
    expect(job.state).toBe("completed");
    const file = await request(`/api/assets/${job.fileAssetId}`);
    expect(await file.text()).toBe("selected podcast bytes");
    expect(
      (
        await client.callTool({
          name: "read_asset",
          arguments: { id: job.fileAssetId },
        })
      ).isError,
    ).not.toBe(true);
    expect(
      (await request(`/api/extractions/${extraction.id}/comments?limit=101`))
        .status,
    ).toBe(400);
    const textAsset = extraction.assets.find(
      (a: import("@extractor/contracts").Asset) =>
        a.source?.id === "export-text",
    );
    const exported = await client.callTool({
      name: "download_asset",
      arguments: { extractionId: extraction.id, assetId: textAsset.id },
    });
    const exportJob = await finished(
      service,
      (exported.structuredContent as Download).id,
    );
    expect(exportJob.state).toBe("completed");
    expect(
      await (await request("/api/assets/" + exportJob.fileAssetId)).text(),
    ).toBe("Public body");
  });
  it.each([1, 128 * 1024 ** 2])(
    "allows sequential preview downloads with %i retained bytes",
    async (size) => {
      const video = vi.fn(
        async ({
          outputDir,
        }: Parameters<NonNullable<typeof youtubeAdapter.video>>[0]) => {
          const path = resolve(outputDir, "fixture.mp4");
          await writeFile(path, "");
          await truncate(path, size);
          return {
            path,
            size,
            mime: "video/mp4",
            width: 8,
            height: 4,
            codecs: "h264",
          };
        },
      );
      const { service } = await setup({
        ...previewLimits(),
        dependencies: { video },
      });
      const value = await service.extract({ url: source });
      const assetId = value.assets.find((a) => a.kind === "video")!.id;
      for (let i = 0; i < 2; i++) {
        const job = await service.download({ extractionId: value.id, assetId });
        expect(await finished(service, job.id)).toMatchObject({
          state: "completed",
          size,
        });
      }
      expect(video).toHaveBeenCalledTimes(2);
      expect(video.mock.calls[0][0]).toMatchObject({
        maxBytes: 128 * 1024 ** 2,
      });
    },
  );
  it.each([
    [3600, 2, true],
    [14400, 1, true],
    [3600, 3, false],
  ] as const)(
    "bounds preview video with retained bytes and active %i-second speech reservations (%i jobs)",
    async (duration, count, allowed) => {
      const limits = previewLimits();
      const defaults = speechConfig({}); // Real runtime defaults, no credential source.
      expect(defaults.maxDuration).toBe(3600);
      let release!: () => void;
      const gate = new Promise<void>((done) => {
        release = done;
      });
      const audio = vi.fn(
        async ({
          outputDir,
          maxDuration,
          maxBytes,
        }: Parameters<NonNullable<typeof youtubeAdapter.audio>>[0]) => {
          expect(maxDuration).toBe(duration);
          expect(maxBytes).toBe(128 * 1024 ** 2);
          await gate;
          const path = resolve(outputDir, "source");
          await writeFile(path, "audio fixture");
          return { path, duration: 20, hasAudio: true };
        },
      );
      const content = fixture();
      const size = 128 * 1024 ** 2;
      const video = vi.fn(
        async ({
          outputDir,
        }: Parameters<NonNullable<typeof youtubeAdapter.video>>[0]) => {
          const path = resolve(outputDir, "fixture.mp4");
          await writeFile(path, "");
          await truncate(path, size);
          return {
            path,
            size,
            mime: "video/mp4",
            width: 8,
            height: 4,
            codecs: "h264",
          };
        },
      );
      const { service } = await setup({
        ...limits,
        speech: {
          ...defaults,
          maxDuration: duration,
          provider: {
            id: "fixture",
            model: "fixture",
            availability: () => ({ available: true, reason: null }),
            transcribe: vi.fn(),
          },
          prepare: async () => [],
        },
        dependencies: {
          audio,
          video,
          extract: async () => structuredClone(content),
        },
      });
      try {
        const retained = await service.extract({ url: source });
        const first = await service.download({
          extractionId: retained.id,
          assetId: retained.assets.find((a) => a.kind === "video")!.id,
        });
        const completedFirst = await finished(service, first.id);
        expect(completedFirst.state).toBe("completed");
        content.transcript = {
          ...content.transcript,
          state: "unavailable",
          text: null,
          segments: [],
        };
        const values: Extraction[] = [];
        for (let i = 0; i < count; i++)
          values.push(await service.extract({ url: source }));
        await vi.waitFor(() => expect(audio).toHaveBeenCalledTimes(count));
        expect(service.speechSettings().running).toBe(count);
        const next = values[0];
        const job = await service.download({
          extractionId: next.id,
          assetId: next.assets.find((a) => a.kind === "video")!.id,
        });
        const result = await finished(service, job.id);
        if (allowed) expect(result).toMatchObject({ state: "completed", size });
        else {
          expect(result).toMatchObject({
            state: "failed",
            error: expect.stringContaining("storage is full"),
          });
          expect(video).toHaveBeenCalledTimes(1);
        }
        expect(service.speechSettings().running).toBe(count);
        expect(
          (await service.readAsset({ id: completedFirst.fileAssetId! })).size,
        ).toBe(size);
      } finally {
        release();
      }
    },
  );
  it.each([
    { owner: "root", autogenerated: false },
    { owner: "root", autogenerated: true },
    { owner: "related", autogenerated: false },
    { owner: "related", autogenerated: true },
  ] as const)(
    "preserves $owner source caption ownership and provenance (autogenerated=$autogenerated) in extraction projections",
    async ({ owner, autogenerated }) => {
      const content = fixture();
      const captions = {
        ...content.transcript,
        state: "available" as const,
        text: "Quoted speaker only",
        language: "sv",
        label: "Swedish (original)",
        autogenerated,
        segments: [{ start: 7.5, duration: 2.25, text: "Quoted speaker only" }],
      };
      content.transcript = {
        ...content.transcript,
        state: "unavailable",
        text: null,
        segments: [],
      };
      content.assets = content.assets
        .filter((a) => a.kind === "video")
        .map((a) => ({
          ...a,
          source: { id: "quoted-video", owner },
          captions,
        }));
      const { service, request, mcp } = await setup({
        dependencies: { extract: async () => structuredClone(content) },
      });
      const value = await service.extract({ url: source });
      const expected = owner === "root" ? captions : content.transcript;
      expect(value.transcript).toEqual(expected);
      expect(value.mediaTranscripts?.[0]).toMatchObject({
        method: "captions",
        text: captions.text,
        language: "sv",
        segments: captions.segments,
      });
      expect(service.get({ id: value.id, section: "transcript" })).toEqual({
        id: value.id,
        ...expected,
      });
      expect(service.get({ id: value.id, section: "segments" })).toMatchObject({
        segments: expected.segments,
      });
      expect(
        await (await request(`/api/extractions/${value.id}`)).json(),
      ).toMatchObject({ transcript: expected });
      const client = await mcp();
      const result = await client.callTool({
        name: "get_extraction",
        arguments: { id: value.id },
      });
      expect((result.structuredContent as Extraction).transcript).toEqual(
        expected,
      );
      if (owner === "related") {
        const fresh = await service.transcribe({
          extractionId: value.id,
          assetId: value.assets[0].id,
          fresh: true,
        });
        expect(fresh).toMatchObject({
          state: "unavailable",
          errorCode: "related_media",
        });
        expect(
          (service.get({ id: value.id }) as Extraction).transcript,
        ).toEqual(expected);
      }
    },
  );
  it("projects configured preview resource authority through the actual MCP SDK", async () => {
    const { service, mcp } = await setup(
      {},
      {
        resourceOrigin: "https://preview.example.com",
      },
    );
    const extraction = await service.extract({ url: source });
    const client = await mcp();
    const started = await client.callTool({
      name: "download_asset",
      arguments: {
        extractionId: extraction.id,
        assetId: extraction.assets[1].id,
      },
    });
    const job = await finished(
      service,
      (started.structuredContent as Download).id,
    );
    const read = await client.callTool({
      name: "read_asset",
      arguments: { id: job.fileAssetId },
    });
    const resource = (
      read.content as Array<{ type: string; uri?: string }>
    ).find((block) => block.type === "resource_link");
    expect(new URL(resource?.uri ?? "").origin).toBe(
      "https://preview.example.com",
    );
  });
  it("keeps remapped LinkedIn public identity and document page IDs through HTTP and MCP", async () => {
    const requested =
      "https://www.linkedin.com/posts/old_activity-1234567890123456789-AbCd";
    const remapped =
      "https://www.linkedin.com/posts/new_activity-1234567890123456789-AbCd";
    const linked = fixture("post", 2);
    linked.platform = "linkedin";
    linked.canonicalUrl = remapped;
    linked.submittedUrl = requested;
    linked.modifiedAt = "2026-11-13";
    linked.comments = {
      state: "partial",
      reason: "Public sample",
      coverage: "sample",
      reportedCount: 20,
      capturedCount: 2,
      limit: 50,
      truncated: true,
      items: [1, 2].map((n) => ({
        id: `comment-${n}`,
        text: `Comment ${n}`,
        author: "Writer",
        publishedAt: null,
        likes: n,
      })),
    };
    linked.relations = [
      { kind: "linked_page", url: "https://example.com/", title: null },
    ];
    linked.document = {
      totalPages: 1,
      capturedPages: 1,
      truncated: false,
      reason: null,
      pages: [
        { position: 1, text: "Page text", imageAssetId: linked.assets[1].id },
      ],
    };
    const adapter = {
      id: "linkedin",
      identify: identifyLinkedInUrl,
      extract: async () => structuredClone(linked),
      image: async () => ({
        bytes: imageBytes,
        mime: "image/png",
        width: 8,
        height: 4,
      }),
      check: async () => ({}),
      video: async () => {
        throw new Error("No video in fixture");
      },
    };
    const { request, mcp } = await setup({ adapters: [adapter] });
    const response = await request("/api/extractions", { url: requested });
    expect(response.status).toBe(200);
    const http = (await response.json()) as Extraction;
    const client = await mcp();
    const sdk = await client.callTool({
      name: "extract_media",
      arguments: { url: requested },
    });
    const mcpResult = sdk.structuredContent as Extraction;
    for (const result of [http, mcpResult]) {
      expect(result.submittedUrl).toBe(requested);
      expect(result.canonicalUrl).toBe(remapped);
      expect(result.document?.pages[0].imageAssetId).toBe(result.assets[1].id);
      expect(result.assets[1].id).not.toBe(linked.assets[1].id);
      expect(result.document?.pages[0].text).toBe("Page text");
      expect(result.comments).toEqual(linked.comments);
      expect(result.modifiedAt).toBe(linked.modifiedAt);
    }
    for (const section of ["comments", "documents", "relations"]) {
      const response = await request(
        `/api/extractions/${http.id}?section=${section}&start=1&limit=1`,
      );
      const expected = await response.json();
      const tool = await client.callTool({
        name: "get_extraction",
        arguments: { id: http.id, section, start: 1, limit: 1 },
      });
      expect(tool.structuredContent).toEqual(expected);
      expect(expected.items.length).toBeLessThanOrEqual(1);
      if (section === "comments")
        expect(expected.items[0].text).toBe("Comment 2");
    }
    expect(
      (await request(`/api/extractions/${http.id}?section=unsupported`)).status,
    ).toBe(400);
  });
  it.each([1, 128 * 1024 ** 2])(
    "allows sequential preview downloads with %i retained bytes",
    async (size) => {
      const video = vi.fn(
        async ({
          outputDir,
        }: Parameters<NonNullable<typeof youtubeAdapter.video>>[0]) => {
          const path = resolve(outputDir, "fixture.mp4");
          await writeFile(path, "");
          await truncate(path, size);
          return {
            path,
            size,
            mime: "video/mp4",
            width: 8,
            height: 4,
            codecs: "h264",
          };
        },
      );
      const { service } = await setup({
        ...previewLimits(),
        dependencies: { video },
      });
      const value = await service.extract({ url: source });
      const assetId = value.assets.find((a) => a.kind === "video")!.id;
      for (let i = 0; i < 2; i++) {
        const job = await service.download({ extractionId: value.id, assetId });
        expect(await finished(service, job.id)).toMatchObject({
          state: "completed",
          size,
        });
      }
      expect(video).toHaveBeenCalledTimes(2);
      expect(video.mock.calls[0][0]).toMatchObject({
        maxBytes: 128 * 1024 ** 2,
      });
    },
  );
  it.each([
    [3600, 2, true],
    [14400, 1, true],
    [3600, 3, false],
  ] as const)(
    "bounds preview video with retained bytes and active %i-second speech reservations (%i jobs)",
    async (duration, count, allowed) => {
      const limits = previewLimits();
      const defaults = speechConfig({}); // Real runtime defaults, no credential source.
      expect(defaults.maxDuration).toBe(3600);
      let release!: () => void;
      const gate = new Promise<void>((done) => {
        release = done;
      });
      const audio = vi.fn(
        async ({
          outputDir,
          maxDuration,
          maxBytes,
        }: Parameters<NonNullable<typeof youtubeAdapter.audio>>[0]) => {
          expect(maxDuration).toBe(duration);
          expect(maxBytes).toBe(128 * 1024 ** 2);
          await gate;
          const path = resolve(outputDir, "source");
          await writeFile(path, "audio fixture");
          return { path, duration: 20, hasAudio: true };
        },
      );
      const content = fixture();
      const size = 128 * 1024 ** 2;
      const video = vi.fn(
        async ({
          outputDir,
        }: Parameters<NonNullable<typeof youtubeAdapter.video>>[0]) => {
          const path = resolve(outputDir, "fixture.mp4");
          await writeFile(path, "");
          await truncate(path, size);
          return {
            path,
            size,
            mime: "video/mp4",
            width: 8,
            height: 4,
            codecs: "h264",
          };
        },
      );
      const { service } = await setup({
        ...limits,
        speech: {
          ...defaults,
          maxDuration: duration,
          provider: {
            id: "fixture",
            model: "fixture",
            availability: () => ({ available: true, reason: null }),
            transcribe: vi.fn(),
          },
          prepare: async () => [],
        },
        dependencies: {
          audio,
          video,
          extract: async () => structuredClone(content),
        },
      });
      try {
        const retained = await service.extract({ url: source });
        const first = await service.download({
          extractionId: retained.id,
          assetId: retained.assets.find((a) => a.kind === "video")!.id,
        });
        const completedFirst = await finished(service, first.id);
        expect(completedFirst.state).toBe("completed");
        content.transcript = {
          ...content.transcript,
          state: "unavailable",
          text: null,
          segments: [],
        };
        const values: Extraction[] = [];
        for (let i = 0; i < count; i++)
          values.push(await service.extract({ url: source }));
        await vi.waitFor(() => expect(audio).toHaveBeenCalledTimes(count));
        expect(service.speechSettings().running).toBe(count);
        const next = values[0];
        const job = await service.download({
          extractionId: next.id,
          assetId: next.assets.find((a) => a.kind === "video")!.id,
        });
        const result = await finished(service, job.id);
        if (allowed) expect(result).toMatchObject({ state: "completed", size });
        else {
          expect(result).toMatchObject({
            state: "failed",
            error: expect.stringContaining("storage is full"),
          });
          expect(video).toHaveBeenCalledTimes(1);
        }
        expect(service.speechSettings().running).toBe(count);
        expect(
          (await service.readAsset({ id: completedFirst.fileAssetId! })).size,
        ).toBe(size);
      } finally {
        release();
      }
    },
  );
  it.each([
    { owner: "root", autogenerated: false },
    { owner: "root", autogenerated: true },
    { owner: "related", autogenerated: false },
    { owner: "related", autogenerated: true },
  ] as const)(
    "preserves $owner source caption ownership and provenance (autogenerated=$autogenerated) in extraction projections",
    async ({ owner, autogenerated }) => {
      const content = fixture();
      const captions = {
        ...content.transcript,
        state: "available" as const,
        text: "Quoted speaker only",
        language: "sv",
        label: "Swedish (original)",
        autogenerated,
        segments: [{ start: 7.5, duration: 2.25, text: "Quoted speaker only" }],
      };
      content.transcript = {
        ...content.transcript,
        state: "unavailable",
        text: null,
        segments: [],
      };
      content.assets = content.assets
        .filter((a) => a.kind === "video")
        .map((a) => ({
          ...a,
          source: { id: "quoted-video", owner },
          captions,
        }));
      const { service, request, mcp } = await setup({
        dependencies: { extract: async () => structuredClone(content) },
      });
      const value = await service.extract({ url: source });
      const expected = owner === "root" ? captions : content.transcript;
      expect(value.transcript).toEqual(expected);
      expect(value.mediaTranscripts?.[0]).toMatchObject({
        method: "captions",
        text: captions.text,
        language: "sv",
        segments: captions.segments,
      });
      expect(service.get({ id: value.id, section: "transcript" })).toEqual({
        id: value.id,
        ...expected,
      });
      expect(service.get({ id: value.id, section: "segments" })).toMatchObject({
        segments: expected.segments,
      });
      expect(
        await (await request(`/api/extractions/${value.id}`)).json(),
      ).toMatchObject({ transcript: expected });
      const client = await mcp();
      const result = await client.callTool({
        name: "get_extraction",
        arguments: { id: value.id },
      });
      expect((result.structuredContent as Extraction).transcript).toEqual(
        expected,
      );
      if (owner === "related") {
        const fresh = await service.transcribe({
          extractionId: value.id,
          assetId: value.assets[0].id,
          fresh: true,
        });
        expect(fresh).toMatchObject({
          state: "unavailable",
          errorCode: "related_media",
        });
        expect(
          (service.get({ id: value.id }) as Extraction).transcript,
        ).toEqual(expected);
      }
    },
  );
  it("reserves video conversion peak scratch before starting acquisition", async () => {
    const video = vi.fn();
    const { service } = await setup({
      maxDownloadBytes: 10,
      maxArtifactBytes: 19,
      dependencies: { video },
    });
    const value = await service.extract({ url: source });
    const job = await service.download({
      extractionId: value.id,
      assetId: value.assets[1].id,
    });
    expect((await finished(service, job.id)).error).toContain(
      "storage is full",
    );
    expect(video).not.toHaveBeenCalled();
  });
  it("keeps two selected source videos and owned captions distinct through HTTP and actual MCP", async () => {
    const post = "https://www.youtube.com/post/fixture-post-18";
    const selections: unknown[] = [];
    const roots: string[] = [];
    const { service, request, mcp } = await setup({
      dependencies: {
        extract: async () => {
          const value = fixture();
          const video = value.assets.find((a) => a.kind === "video")!;
          value.kind = "post";
          value.canonicalUrl = post;
          value.objectId = "fixture-post-18";
          value.assets = ["first", "second"].map((id, index) => ({
            ...video,
            id,
            source: {
              id,
              owner: index ? ("related" as const) : ("root" as const),
            },
            captions: {
              ...value.transcript,
              state: "available" as const,
              text: id,
              language: index ? "sv" : "en",
              label: index ? "Swedish" : "English",
              segments: [{ start: index + 2, duration: 1, text: id }],
            },
          }));
          return value;
        },
        video: async (input) => {
          roots.push(input.url);
          selections.push(input.asset);
          const path = resolve(input.outputDir, "selected.mp4");
          await writeFile(path, input.asset.source!.id);
          return {
            path,
            mime: "video/mp4",
            size: input.asset.source!.id.length,
            width: 8,
            height: 4,
            codecs: "h264",
          };
        },
      },
    });
    const value = await service.extract({ url: post });
    expect(value.assets.map((a) => a.source)).toEqual([
      { id: "first", owner: "root" },
      { id: "second", owner: "related" },
    ]);
    expect(
      value.mediaTranscripts?.map((t) => [
        t.assetId,
        t.text,
        t.language,
        t.segments[0]?.start,
      ]),
    ).toEqual([
      [value.assets[0].id, "first", "en", 2],
      [value.assets[1].id, "second", "sv", 3],
    ]);
    const a = (await (
      await request("/api/downloads", {
        extractionId: value.id,
        assetId: value.assets[0].id,
      })
    ).json()) as Download;
    const first = await finished(service, a.id);
    expect(first.state).toBe("completed");
    expect(
      await (await request(`/api/assets/${first.fileAssetId}`)).text(),
    ).toBe("first");
    const client = await mcp();
    const b = await client.callTool({
      name: "download_asset",
      arguments: { extractionId: value.id, assetId: value.assets[1].id },
    });
    const second = await finished(
      service,
      (b.structuredContent as Download).id,
    );
    expect(second.state).toBe("completed");
    expect(
      await (await request(`/api/assets/${second.fileAssetId}`)).text(),
    ).toBe("second");
    expect(selections).toEqual(value.assets);
    expect(roots).toEqual([post, post]);
    const mcpValue = await client.callTool({
      name: "get_extraction",
      arguments: { id: value.id },
    });
    expect((mcpValue.structuredContent as Extraction).mediaTranscripts).toEqual(
      value.mediaTranscripts,
    );
  });
  it("dispatches a second adapter and routes asset reads to its provider", async () => {
    const image = vi.fn(async () => ({
      bytes: imageBytes,
      mime: "image/png",
      width: 8,
      height: 4,
    }));
    const { request } = await setup({
      adapters: [
        youtubeAdapter,
        {
          ...youtubeAdapter,
          id: "example",
          identify: (url) => {
            if (url !== "https://example.test/post/1")
              throw new Error("Unsupported");
            return { canonicalUrl: url };
          },
          extract: async () => ({ ...fixture(), platform: "example" }),
          image,
        },
      ],
    });
    const response = await request("/api/extractions", {
      url: "https://example.test/post/1",
    });
    expect(response.status).toBe(200);
    const value = (await response.json()) as Extraction;
    expect(value.platform).toBe("example");
    const asset = value.assets.find((item) => item.kind !== "video")!;
    expect(await (await request(`/api/assets/${asset.id}`)).text()).toBe(
      imageBytes.toString(),
    );
    expect(image).toHaveBeenCalledOnce();
    expect(
      (
        await request("/api/extractions", {
          url: "https://unsupported.test/post",
        })
      ).status,
    ).toBe(400);
  });
  it("keeps the legacy MCP alias YouTube-only before provider dispatch", async () => {
    const extract = vi.fn(async () => ({
      ...fixture(),
      platform: "linkedin" as const,
    }));
    const { mcp } = await setup({
      adapters: [
        youtubeAdapter,
        {
          ...youtubeAdapter,
          id: "linkedin",
          identify: (url) => {
            if (
              url !==
              "https://www.linkedin.com/posts/example_activity-1234567890123456789-AbCd"
            )
              throw new Error("Unsupported");
            return { canonicalUrl: url };
          },
          extract,
        },
      ],
    });
    const client = await mcp();
    const url =
      "https://www.linkedin.com/posts/example_activity-1234567890123456789-AbCd";
    const alias = await client.callTool({
      name: "extract_youtube",
      arguments: { url },
    });
    expect(alias.isError).toBe(true);
    expect(extract).not.toHaveBeenCalled();
    const generic = await client.callTool({
      name: "extract_media",
      arguments: { url },
    });
    expect(generic.isError).not.toBe(true);
    expect(extract).toHaveBeenCalledOnce();
    const youtubeAlias = await client.callTool({
      name: "extract_youtube",
      arguments: {
        url: "https://www.youtube-nocookie.com/watch?v=jNQXAC9IVRw",
      },
    });
    expect(youtubeAlias.isError).not.toBe(true);
  });

  it("retains selected video quality through HTTP, MCP and acquisition", async () => {
    const qualities: string[] = [];
    const { service, request, mcp } = await setup({
      dependencies: {
        video: async ({ outputDir, quality }) => {
          qualities.push(quality ?? "best");
          const path = resolve(outputDir, "quality.mp4");
          await writeFile(path, "test");
          return {
            path,
            mime: "video/mp4",
            size: 4,
            width: 1280,
            height: 720,
            codecs: "h264,aac",
          };
        },
      },
    });
    const extraction = await service.extract({ url: source });
    const input = {
      extractionId: extraction.id,
      assetId: extraction.assets[1].id,
    };
    const http = (await (
      await request("/api/downloads", { ...input, quality: "720p" })
    ).json()) as Download;
    expect((await finished(service, http.id)).quality).toBe("720p");
    const client = await mcp();
    const mcpResult = await client.callTool({
      name: "download_asset",
      arguments: { ...input, quality: "480p" },
    });
    const job = await finished(
      service,
      (mcpResult.structuredContent as Download).id,
    );
    expect(job.quality).toBe("480p");
    expect(qualities).toEqual(["720p", "480p"]);
    expect(
      (await request("/api/downloads", { ...input, quality: "4K" })).status,
    ).toBe(400);
  });
  it("reports actionable download errors without leaking stderr, paths or signed URLs", () => {
    const rejected = publicError(
      new Error(
        "yt-dlp failed (exit 1). YouTube denied the media request (HTTP 403). https://example.test?token=private",
      ),
    );
    expect(rejected.code).toBe("media_rejected");
    expect(rejected.status).toBe(422);
    expect(rejected.message).toContain("403");
    expect(rejected.message).not.toMatch(/token|private|example/);
    expect(
      publicError(new Error("A compatible MP4 format was not available.")).code,
    ).toBe("quality_unavailable");
    expect(publicError(new Error("Video operation timed out.")).code).toBe(
      "download_timeout",
    );
  });
  it.each([
    ["Provider returned HTTP 403.", 422, "media_rejected"],
    ["Provider returned HTTP 404.", 422, "source_unavailable"],
    ["Provider returned HTTP 999.", 424, "provider_failed"],
    ["Provider request timed out.", 424, "download_timeout"],
  ])(
    "preserves structured provider errors through HTTP and MCP: %s",
    async (message, status, code) => {
      const { request, mcp } = await setup({
        dependencies: {
          extract: async () => {
            throw new Error(String(message));
          },
        },
      });
      const response = await request("/api/extractions", { url: source });
      expect(response.status).toBe(status);
      expect(response.headers.get("content-type")).toContain(
        "application/json",
      );
      const body = await response.json();
      expect(body.error.code).toBe(code);
      const client = await mcp();
      const result = await client.callTool({
        name: "extract_media",
        arguments: { url: source },
      });
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result.content)).toContain(body.error.message);
    },
  );
  it("uses a real SDK client for legacy and speech tools, extraction/sections and exact image-byte parity", async () => {
    const { request, mcp } = await setup();
    const http = (await (
      await request("/api/extractions", { url: source })
    ).json()) as Extraction;
    const client = await mcp();
    const tools = await client.listTools();
    expect(tools.tools.map((tool) => tool.name).sort()).toEqual([
      "cancel_download",
      "cancel_transcription",
      "download_asset",
      "extract_media",
      "extract_youtube",
      "get_comments",
      "get_download",
      "get_extraction",
      "get_speech_settings",
      "get_transcription",
      "read_asset",
      "read_asset_chunk",
      "set_speech_concurrency",
      "transcribe_media",
    ]);
    const same = await client.callTool({
      name: "get_extraction",
      arguments: { id: http.id },
    });
    expect(same.structuredContent).toEqual(http);
    const extracted = await client.callTool({
      name: "extract_media",
      arguments: { url: source },
    });
    const value = extracted.structuredContent as Extraction;
    expect(value.title).toEqual(http.title);
    expect(value.id).not.toEqual(http.id);
    const legacy = await client.callTool({
      name: "extract_youtube",
      arguments: { url: source },
    });
    expect(legacy.isError).toBeFalsy();
    expect((legacy.structuredContent as Extraction).platform).toBe("youtube");
    const section = await client.callTool({
      name: "get_extraction",
      arguments: { id: http.id, section: "segments", start: 1, limit: 1 },
    });
    expect(section.structuredContent).toEqual(
      await (
        await request(
          `/api/extractions/${http.id}?section=segments&start=1&limit=1`,
        )
      ).json(),
    );
    const image = await client.callTool({
      name: "read_asset",
      arguments: { id: http.assets[0].id },
    });
    const block = (
      image.content as Array<{ type: string; data?: string }>
    ).find((block) => block.type === "image");
    expect(Buffer.from(block!.data!, "base64")).toEqual(
      Buffer.from(
        await (await request(`/api/assets/${http.assets[0].id}`)).arrayBuffer(),
      ),
    );
    expect(image.structuredContent).toMatchObject({
      mime: "image/png",
      size: imageBytes.length,
      delivery: "image",
    });
  });
  it("returns original files inline in download mode and keeps previews free of file bytes", async () => {
    const { service, mcp } = await setup();
    const extraction = await service.extract({ url: source });
    const client = await mcp();
    const started = await client.callTool({
      name: "download_asset",
      arguments: {
        extractionId: extraction.id,
        assetId: extraction.assets[1].id,
      },
    });
    const job = await finished(
      service,
      (started.structuredContent as Download).id,
    );
    type Block = {
      type: string;
      resource?: { uri: string; mimeType: string; blob?: string };
    };
    const preview = await client.callTool({
      name: "read_asset",
      arguments: { id: job.fileAssetId },
    });
    expect(
      (preview.content as Block[]).some((block) => block.type === "resource"),
    ).toBe(false);
    expect(preview.structuredContent).toMatchObject({
      delivery: "resource_link",
    });
    const download = await client.callTool({
      name: "read_asset",
      arguments: { id: job.fileAssetId, mode: "download" },
    });
    const digest = createHash("sha256").update("0123456789").digest("hex");
    expect(download.isError).toBeFalsy();
    expect(download.structuredContent).toMatchObject({
      delivery: "inline",
      size: 10,
      sha256: digest,
      inlineMaxBytes: 8 * 1024 * 1024,
      filename: `asset-${job.fileAssetId}.mp4`,
    });
    const embedded = (download.content as Block[]).find(
      (block) => block.type === "resource",
    );
    expect(embedded?.resource?.mimeType).toBe("video/mp4");
    expect(embedded?.resource?.uri).toBe(
      `media-extractor://assets/${job.fileAssetId}/asset-${job.fileAssetId}.mp4`,
    );
    expect(Buffer.from(embedded!.resource!.blob!, "base64").toString()).toBe(
      "0123456789",
    );
    // The private link remains for humans and fallbacks.
    expect(
      (download.content as Block[]).some(
        (block) => block.type === "resource_link",
      ),
    ).toBe(true);
    const image = await client.callTool({
      name: "read_asset",
      arguments: { id: extraction.assets[0].id, mode: "download" },
    });
    const original = (image.content as Block[]).find(
      (block) => block.type === "resource",
    );
    expect(Buffer.from(original!.resource!.blob!, "base64")).toEqual(
      imageBytes,
    );
    expect(image.structuredContent).toMatchObject({
      delivery: "inline",
      mime: "image/png",
    });
  });
  it("splits files above the inline limit into verified ordered chunks", async () => {
    const { service, mcp } = await setup({ maxInlineBytes: 4, chunkBytes: 4 });
    const extraction = await service.extract({ url: source });
    const client = await mcp();
    const started = await client.callTool({
      name: "download_asset",
      arguments: {
        extractionId: extraction.id,
        assetId: extraction.assets[1].id,
      },
    });
    const job = await finished(
      service,
      (started.structuredContent as Download).id,
    );
    const digest = createHash("sha256").update("0123456789").digest("hex");
    const read = await client.callTool({
      name: "read_asset",
      arguments: { id: job.fileAssetId, mode: "download" },
    });
    expect(read.structuredContent).toMatchObject({
      delivery: "chunks",
      sha256: digest,
      chunks: { totalChunks: 3, chunkBytes: 4, tool: "read_asset_chunk" },
    });
    expect(
      (read.content as Array<{ type: string }>).some(
        (block) => block.type === "resource",
      ),
    ).toBe(false);
    const parts: Buffer[] = [];
    for (const index of [0, 1, 2]) {
      const chunk = await client.callTool({
        name: "read_asset_chunk",
        arguments: { id: job.fileAssetId, index },
      });
      expect(chunk.isError).toBeFalsy();
      const blob = (
        chunk.content as Array<{ type: string; resource?: { blob?: string } }>
      ).find((block) => block.type === "resource")!.resource!.blob!;
      const bytes = Buffer.from(blob, "base64");
      expect(chunk.structuredContent).toMatchObject({
        index,
        totalChunks: 3,
        offset: index * 4,
        size: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        fileSize: 10,
        fileSha256: digest,
        mime: "video/mp4",
      });
      parts.push(bytes);
    }
    expect(Buffer.concat(parts).toString()).toBe("0123456789");
    const beyond = await client.callTool({
      name: "read_asset_chunk",
      arguments: { id: job.fileAssetId, index: 3 },
    });
    expect(beyond.isError).toBe(true);
    expect(JSON.stringify(beyond.content)).toContain("between 0 and 2");
    const unprepared = await client.callTool({
      name: "read_asset_chunk",
      arguments: { id: extraction.assets[0].id, index: 0 },
    });
    expect(unprepared.isError).toBe(true);
    expect(JSON.stringify(unprepared.content)).toContain("download_asset");
  });
  it("validates MCP byte-transfer limits from the environment", () => {
    const root = tmpdir();
    expect(
      runtimeConfig(
        {
          EXTRACTOR_MCP_INLINE_BYTES: "0",
          EXTRACTOR_MCP_CHUNK_BYTES: "1048576",
        },
        root,
      ),
    ).toMatchObject({ maxInlineBytes: 0, chunkBytes: 1048576 });
    expect(runtimeConfig({}, root)).toMatchObject({
      maxInlineBytes: undefined,
      chunkBytes: undefined,
    });
    for (const value of ["-1", "1.5", "nope", String(12 * 1024 * 1024)])
      expect(() =>
        runtimeConfig({ EXTRACTOR_MCP_CHUNK_BYTES: value }, root),
      ).toThrow("EXTRACTOR_MCP_CHUNK_BYTES");
  });
  it("prepares downloads once and exposes job state, local video resource links and byte ranges through both adapters", async () => {
    const { service, request, mcp, url } = await setup();
    const extraction = await service.extract({ url: source });
    const client = await mcp();
    const started = await client.callTool({
      name: "download_asset",
      arguments: {
        extractionId: extraction.id,
        assetId: extraction.assets[1].id,
      },
    });
    const job = await finished(
      service,
      (started.structuredContent as Download).id,
    );
    expect(job.state).toBe("completed");
    expect(JSON.stringify(job)).not.toContain(tmpdir());
    const read = await client.callTool({
      name: "get_download",
      arguments: { id: job.id },
    });
    expect(read.structuredContent).toEqual(
      await (await request(`/api/downloads/${job.id}`)).json(),
    );
    const media = await client.callTool({
      name: "read_asset",
      arguments: { id: job.fileAssetId },
    });
    expect(media.structuredContent).toMatchObject({
      delivery: "resource_link",
      size: 10,
    });
    expect(
      (media.content as Array<{ type: string }>).some(
        (block) => block.type === "resource_link",
      ),
    ).toBe(true);
    const resource = (
      media.content as Array<{ type: string; uri?: string }>
    ).find((block) => block.type === "resource_link");
    expect(new URL(resource?.uri ?? "").origin).toBe(url);
    const spoofedClient = new Client({
      name: "forwarded-header-resource-test",
      version: "1",
    });
    try {
      await spoofedClient.connect(
        new StreamableHTTPClientTransport(new URL(`${url}/mcp`), {
          requestInit: {
            headers: {
              Forwarded: "host=evil.example",
              "X-Forwarded-Host": "evil.example",
            },
          },
        }),
      );
      const spoofed = await spoofedClient.callTool({
        name: "read_asset",
        arguments: { id: job.fileAssetId },
      });
      const spoofedResource = (
        spoofed.content as Array<{ type: string; uri?: string }>
      ).find((block) => block.type === "resource_link");
      expect(new URL(spoofedResource?.uri ?? "").origin).toBe(url);
    } finally {
      await spoofedClient.close();
    }
    const range = await request(`/api/assets/${job.fileAssetId}`, undefined, {
      Range: "bytes=2-5",
    });
    expect(range.status).toBe(206);
    expect(range.headers.get("content-range")).toBe("bytes 2-5/10");
    expect(await range.text()).toBe("2345");
    const suffix = await request(
      `/api/assets/${job.fileAssetId}?mode=download`,
      undefined,
      { Range: "bytes=-2" },
    );
    expect(await suffix.text()).toBe("89");
    expect(suffix.headers.get("content-disposition")).toContain(
      'attachment; filename="asset-',
    );
    expect(
      (
        await request(`/api/assets/${job.fileAssetId}`, undefined, {
          Range: "bytes=100-",
        })
      ).status,
    ).toBe(416);
    expect(
      (
        await request(`/api/assets/${job.fileAssetId}`, undefined, {
          Range: "bytes=0-1,3-4",
        })
      ).status,
    ).toBe(416);
  });
  it("rejects external origins, rebinding hosts, oversized JSON and arbitrary extraction URLs", async () => {
    const { request, url } = await setup();
    const badHost = await new Promise<number | undefined>((resolve, reject) => {
      const req = rawRequest(
        `${url}/api/health`,
        { headers: { Host: "evil.example:4310" } },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        },
      );
      req.on("error", reject);
      req.end();
    });
    expect(badHost).toBe(403);
    expect(
      (
        await request(
          "/api/extractions",
          { url: source },
          { Origin: "https://evil.example" },
        )
      ).status,
    ).toBe(403);
    expect(
      (await request("/api/extractions", { url: "http://127.0.0.1/secret" }))
        .status,
    ).toBe(400);
    expect(
      (
        await request("/api/extractions", {
          url: "https://www.youtube.com@127.0.0.1/secret",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await request("/api/extractions", {
          url: source,
          padding: "x".repeat(9000),
        })
      ).status,
    ).toBe(413);
    expect(
      (
        await request("/api/health", undefined, {
          Origin: "http://127.0.0.1:5173",
        })
      ).status,
    ).toBe(200);
    expect((await request("/api/health")).headers.get("referrer-policy")).toBe(
      "strict-origin-when-cross-origin",
    );
    expect(
      (
        await request(
          "/api/assets/not-an-id?mode=download&url=https://evil.example",
        )
      ).status,
    ).toBe(404);
  });
  it("does not leak provider stacks, local paths or signed URLs through HTTP or MCP errors", async () => {
    const { request, mcp } = await setup({
      dependencies: {
        extract: async () => {
          throw new Error(
            "/Users/private/secret https://media.example?token=secret",
          );
        },
      },
    });
    const error = await (
      await request("/api/extractions", { url: source })
    ).json();
    expect(error.error.code).toBe("provider_failed");
    expect(JSON.stringify(error)).not.toMatch(/secret|Users|token/);
    const client = await mcp();
    const result = await client.callTool({
      name: "extract_youtube",
      arguments: { url: source },
    });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).not.toMatch(/secret|Users|token/);
  });
  it("bounds concurrent downloads to two, cancels running and queued jobs, and removes partial output", async () => {
    let running = 0;
    let peak = 0;
    const { service, directory } = await setup({
      dependencies: {
        video: async ({ outputDir, signal }) => {
          running++;
          peak = Math.max(peak, running);
          await writeFile(resolve(outputDir, "partial"), "partial");
          try {
            await new Promise((_, reject) => {
              if (signal?.aborted) reject(new Error("aborted"));
              else
                signal?.addEventListener(
                  "abort",
                  () => reject(new Error("aborted")),
                  { once: true },
                );
            });
          } finally {
            running--;
          }
          throw new Error("unreachable");
        },
      },
    });
    const extraction = await service.extract({ url: source });
    const jobs = await Promise.all(
      Array.from({ length: 4 }, () =>
        service.download({
          extractionId: extraction.id,
          assetId: extraction.assets[1].id,
        }),
      ),
    );
    await vi.waitFor(() => expect(running).toBe(2));
    expect(peak).toBe(2);
    service.cancel(jobs[3].id);
    service.cancel(jobs[2].id);
    for (const job of jobs.slice(0, 2)) service.cancel(job.id);
    await vi.waitFor(async () => expect(await readdir(directory)).toEqual([]));
    expect(jobs.map((job) => service.getDownload(job.id).state)).toEqual([
      "cancelled",
      "cancelled",
      "cancelled",
      "cancelled",
    ]);
  });
  it("expires records and stored artifacts, bounds result count, and rejects cross-extraction asset use", async () => {
    let now = 1000;
    const { service, directory } = await setup({
      retentionMs: 100,
      now: () => now,
      maxResults: 2,
    });
    const a = await service.extract({ url: source });
    const b = await service.extract({ url: source });
    await expect(
      service.download({ extractionId: a.id, assetId: b.assets[0].id }),
    ).rejects.toMatchObject({ status: 400 });
    const job = await service.download({
      extractionId: a.id,
      assetId: a.assets[0].id,
    });
    const done = await finished(service, job.id);
    expect(done.state).toBe("completed");
    expect((await readdir(directory)).length).toBe(1);
    await service.extract({ url: source });
    expect(() => service.get({ id: a.id })).toThrow("expired");
    expect(await readdir(directory)).toEqual([]);
    now += 101;
    await service.cleanup();
    expect(() => service.get({ id: b.id })).toThrow("expired");
  });
  it("rejects downloader output outside the job directory and keeps metadata usable on failure", async () => {
    const { service } = await setup({
      dependencies: {
        video: async () => ({
          path: "/etc/hosts",
          mime: "video/mp4",
          size: 10,
          width: null,
          height: null,
          codecs: null,
        }),
      },
    });
    const value = await service.extract({ url: source });
    const job = await service.download({
      extractionId: value.id,
      assetId: value.assets[1].id,
    });
    expect((await finished(service, job.id)).state).toBe("failed");
    expect(service.get({ id: value.id })).toEqual(value);
  });
  it("enforces disk budgets and reports missing video dependencies without attempting a download", async () => {
    const video = vi.fn();
    const { service } = await setup({
      maxArtifactBytes: 20,
      maxDownloadBytes: 10,
      maxImageBytes: 10,
      dependencies: {
        check: async () => ({ ffmpeg: { available: false, version: null } }),
        video,
      },
    });
    const extraction = await service.extract({ url: source });
    const job = await service.download({
      extractionId: extraction.id,
      assetId: extraction.assets[1].id,
    });
    const done = await finished(service, job.id);
    expect(done.error).toContain("ffmpeg");
    expect(done.error).not.toContain("yt-dlp");
    expect(video).not.toHaveBeenCalled();
  });
  it("cleans abandoned scratch directories on restart without removing unrelated data", async () => {
    const { service, directory } = await setup();
    await service.close();
    await mkdir(resolve(directory, "work-abandoned"));
    await writeFile(resolve(directory, "keep.txt"), "keep");
    const restarted = new ExtractionService({ dataDir: directory });
    await restarted.ready;
    expect(await readdir(directory)).toEqual(["keep.txt"]);
    await restarted.close();
  });
  it("reserves disk space for active jobs and refuses additional acquisitions before exceeding the bounded directory", async () => {
    const { service, directory } = await setup({
      maxArtifactBytes: 32,
      maxImageBytes: 24,
    });
    const extraction = await service.extract({ url: source });
    const first = await service.download({
      extractionId: extraction.id,
      assetId: extraction.assets[0].id,
    });
    expect((await finished(service, first.id)).state).toBe("completed");
    const second = await service.download({
      extractionId: extraction.id,
      assetId: extraction.assets[0].id,
    });
    const refused = await finished(service, second.id);
    expect(refused.state).toBe("failed");
    expect(refused.error).toContain("storage is full");
    expect((await readdir(directory)).length).toBe(1);
  });
  it("bounds extraction concurrency and propagates cancellation without storing a result", async () => {
    const extract = vi.fn(
      async (_input, options) =>
        new Promise<Extraction>((_resolve, reject) => {
          if (options?.signal?.aborted) reject(new Error("aborted"));
          options?.signal?.addEventListener(
            "abort",
            () => reject(new Error("aborted")),
            { once: true },
          );
        }),
    );
    const { service } = await setup({ dependencies: { extract } });
    const controllers = Array.from({ length: 4 }, () => new AbortController());
    const pending = Promise.allSettled(
      controllers.map((controller) =>
        service.extract({ url: source }, controller.signal),
      ),
    );
    await vi.waitFor(() => expect(extract).toHaveBeenCalledTimes(4));
    await expect(service.extract({ url: source })).rejects.toMatchObject({
      status: 429,
    });
    for (const controller of controllers) controller.abort();
    expect(
      (await pending).every((result) => result.status === "rejected"),
    ).toBe(true);
  });
  it("cancels the same queued/running job via MCP and observes cancellation via HTTP", async () => {
    const { service, request, mcp } = await setup({
      dependencies: {
        video: async ({ signal }) =>
          new Promise((_resolve, reject) => {
            if (signal?.aborted) reject(new Error("aborted"));
            signal?.addEventListener(
              "abort",
              () => reject(new Error("aborted")),
              { once: true },
            );
          }),
      },
    });
    const extraction = await service.extract({ url: source });
    const started = (await (
      await request("/api/downloads", {
        extractionId: extraction.id,
        assetId: extraction.assets[1].id,
      })
    ).json()) as Download;
    const client = await mcp();
    const cancelled = await client.callTool({
      name: "cancel_download",
      arguments: { id: started.id },
    });
    expect(cancelled.structuredContent).toMatchObject({
      id: started.id,
      state: "cancelled",
    });
    const http = await (await request(`/api/downloads/${started.id}`)).json();
    expect(http.state).toBe("cancelled");
  });
});
