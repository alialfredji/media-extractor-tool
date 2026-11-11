import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readdir, rm, writeFile, mkdir } from "node:fs/promises";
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

const instances: Array<{
  service: ExtractionService;
  server?: Server;
  directory: string;
  client?: Client;
}> = [];
const imageBytes = Buffer.from("bounded fixture image");
const source = "https://www.youtube.com/watch?v=jNQXAC9IVRw";

async function setup(options: Partial<ServiceOptions> = {}) {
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
  const server = createHttpApp(service).listen(0, "127.0.0.1");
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
    expect(rejected.message).toContain("403");
    expect(rejected.message).not.toMatch(/token|private|example/);
    expect(
      publicError(new Error("A compatible MP4 format was not available.")).code,
    ).toBe("quality_unavailable");
    expect(publicError(new Error("Video operation timed out.")).code).toBe(
      "download_timeout",
    );
  });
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
      "get_download",
      "get_extraction",
      "get_speech_settings",
      "get_transcription",
      "read_asset",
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
  it("prepares downloads once and exposes job state, local video resource links and byte ranges through both adapters", async () => {
    const { service, request, mcp } = await setup();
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
      maxArtifactBytes: 16,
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
    expect(done.error).toContain("yt-dlp and FFmpeg");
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
