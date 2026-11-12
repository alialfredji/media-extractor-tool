import { describe, expect, it, vi } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import sharp from "sharp";
import { fetchBounded } from "@extractor/transport";
import { fixture } from "../../../packages/contracts/src/fixtures";
import {
  extractionSchema,
  type Download,
  type Extraction,
} from "@extractor/contracts";
import { ExtractionService, publicError } from "./service";
import { createHttpApp } from "./http";
import { xAdapter } from "./platforms";
import { speechConfig } from "./speech/config";

vi.mock("@extractor/transport", () => ({ fetchBounded: vi.fn() }));

describe("X service routing", () => {
  it("reports unknown cover dimensions until the selected image bytes are measured", async () => {
    const dir = await mkdtemp(join(tmpdir(), "x-cover-"));
    const postUrl = "https://x.com/i/status/123456789012345678";
    const coverUrl = "https://pbs.twimg.com/media/article-cover.jpg";
    const image = await sharp({
      create: { width: 12, height: 5, channels: 3, background: "white" },
    })
      .jpeg()
      .toBuffer();
    vi.mocked(fetchBounded).mockImplementation(async (url) => {
      if (url.toString().startsWith("https://cdn.syndication.twimg.com/"))
        return {
          bytes: Buffer.from("{}"),
          mime: "application/json",
          url: url.toString(),
        };
      if (url.toString().startsWith("https://api.fxtwitter.com/"))
        return {
          bytes: Buffer.from(
            JSON.stringify({
              code: 200,
              tweet: {
                id: "123456789012345678",
                article: {
                  id: "987654321012345678",
                  title: "Cover dimensions",
                  cover_media: {
                    media_info: {
                      original_img_url: coverUrl,
                      original_img_width: 1570,
                      original_img_height: 628,
                    },
                  },
                },
              },
            }),
          ),
          mime: "application/json",
          url: url.toString(),
        };
      if (url.toString() === coverUrl)
        return { bytes: image, mime: "image/jpeg", url: coverUrl };
      throw new Error(`Unexpected fixture URL: ${url}`);
    });
    const service = new ExtractionService({
      dataDir: dir,
      speech: speechConfig({ SPEECH_PROVIDER: "disabled" }),
      adapters: [xAdapter],
    });
    await service.ready;
    const server = createHttpApp(service).listen(0, "127.0.0.1");
    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const client = new Client({ name: "x-cover-fixture", version: "1.0.0" });
    try {
      await client.connect(
        new StreamableHTTPClientTransport(new URL(origin + "/mcp")),
      );
      const response = await fetch(origin + "/api/extractions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: postUrl }),
      });
      expect(response.status).toBe(200);
      const extraction = (await response.json()) as Extraction;
      const cover = extraction.assets.find(
        (asset) => asset.source?.id === "article:987654321012345678:cover",
      );
      expect(cover).toMatchObject({
        kind: "image",
        url: coverUrl,
        width: null,
        height: null,
        actions: ["preview", "download"],
      });
      const mcp = await client.callTool({
        name: "extract_media",
        arguments: { url: postUrl },
      });
      expect((mcp.structuredContent as Extraction).assets[0]).toMatchObject({
        source: { id: "article:987654321012345678:cover", owner: "root" },
        width: null,
        height: null,
      });
      const preview = await fetch(origin + "/api/assets/" + cover!.id);
      expect(preview.status).toBe(200);
      expect(Buffer.from(await preview.arrayBuffer())).toEqual(image);
      const started = await client.callTool({
        name: "download_asset",
        arguments: { extractionId: extraction.id, assetId: cover!.id },
      });
      let job = started.structuredContent as Download;
      for (let i = 0; i < 100 && job.state !== "completed"; i++) {
        await new Promise((resolve) => setTimeout(resolve, 5));
        job = (await (
          await fetch(origin + "/api/downloads/" + job.id)
        ).json()) as Download;
      }
      expect(job).toMatchObject({
        state: "completed",
        width: 12,
        height: 5,
        mime: "image/jpeg",
      });
      const retained = await fetch(origin + "/api/assets/" + job.fileAssetId);
      const bytes = Buffer.from(await retained.arrayBuffer());
      expect(bytes).toEqual(image);
      expect(await sharp(bytes).metadata()).toMatchObject({
        format: "jpeg",
        width: 12,
        height: 5,
      });
    } finally {
      await client.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await service.close();
      await rm(dir, { recursive: true, force: true });
      vi.mocked(fetchBounded).mockReset();
    }
  });
  it("exposes unavailable public post failures without provider internals", () => {
    const error = Object.assign(new Error("X post unavailable (NOT_FOUND)."), {
      code: "content_unavailable",
    });
    expect(publicError(error)).toMatchObject({
      status: 404,
      code: "content_unavailable",
      message: "This public post is unavailable or no longer exists.",
    });
  });
  it("keeps two root videos and a quoted video distinct across HTTP and MCP", async () => {
    const dir = await mkdtemp(join(tmpdir(), "x-service-"));
    const sourceIds = [
      "root:123456789012345678:first:0",
      "root:123456789012345678:second:1",
      "related:987654321012345678:quoted:0",
    ];
    const base = fixture();
    const x = extractionSchema.parse({
      ...base,
      platform: "x",
      objectId: "123456789012345678",
      canonicalUrl: "https://x.com/i/status/123456789012345678",
      kind: "post",
      assets: sourceIds.map((id) => ({
        id,
        kind: "video",
        source: { id, owner: id.startsWith("related:") ? "related" : "root" },
        url: null,
        width: 320,
        height: 180,
        alt: null,
        mime: "video/mp4",
        actions: ["download"],
      })),
    });
    const extract = vi.fn(async () => x);
    const service = new ExtractionService({
      dataDir: dir,
      speech: speechConfig({ SPEECH_PROVIDER: "disabled" }),
      adapters: [
        {
          ...xAdapter,
          extract,
          check: async () => ({
            ffprobe: { available: true, version: "fixture" },
          }),
          video: async ({ asset, outputDir }) => {
            const bytes = Buffer.from(asset.source!.id);
            const path = join(outputDir, "selected.mp4");
            await writeFile(path, bytes);
            return {
              path,
              mime: "video/mp4",
              size: bytes.length,
              width: 320,
              height: 180,
              codecs: "fixture",
            };
          },
        },
      ],
    });
    await service.ready;
    const server = createHttpApp(service).listen(0, "127.0.0.1");
    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const client = new Client({ name: "x-fixture-client", version: "1.0.0" });
    try {
      await client.connect(
        new StreamableHTTPClientTransport(new URL(origin + "/mcp")),
      );
      const legacy = await client.callTool({
        name: "extract_youtube",
        arguments: { url: x.canonicalUrl },
      });
      expect(legacy.isError).toBe(true);
      expect(extract).not.toHaveBeenCalled();
      const generic = await client.callTool({
        name: "extract_media",
        arguments: { url: x.canonicalUrl },
      });
      expect(generic.isError).not.toBe(true);
      const response = await fetch(origin + "/api/extractions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: x.canonicalUrl }),
      });
      const extraction = (await response.json()) as Extraction;
      expect(extraction.assets.map((a) => a.source!.id)).toEqual(sourceIds);
      expect(extraction.assets.every((a, i) => a.id !== sourceIds[i])).toBe(
        true,
      );
      expect(
        extraction.mediaTranscripts?.find(
          (t) => t.assetId === extraction.assets[0].id,
        ),
      ).toMatchObject({
        state: "unavailable",
        errorCode: "provider_unavailable",
      });
      for (const asset of extraction.assets) {
        const started = await client.callTool({
          name: "download_asset",
          arguments: {
            extractionId: extraction.id,
            assetId: asset.id,
            quality: "480p",
          },
        });
        let job = started.structuredContent as Download;
        for (
          let i = 0;
          i < 100 && ["queued", "running"].includes(job.state);
          i++
        ) {
          await new Promise((resolve) => setTimeout(resolve, 5));
          job = (await (
            await fetch(origin + "/api/downloads/" + job.id)
          ).json()) as Download;
        }
        expect(job.state).toBe("completed");
        const bytes = Buffer.from(
          await (
            await fetch(origin + "/api/assets/" + job.fileAssetId)
          ).arrayBuffer(),
        );
        expect(bytes.toString()).toBe(asset.source!.id);
        const mcp = await client.callTool({
          name: "read_asset",
          arguments: { id: job.fileAssetId },
        });
        expect(mcp.structuredContent).toMatchObject({
          delivery: "resource_link",
          size: bytes.length,
        });
        const link = Array.isArray(mcp.content)
          ? mcp.content.find(
              (item: { type: string }) => item.type === "resource_link",
            )
          : undefined;
        expect(link?.type).toBe("resource_link");
        if (link?.type === "resource_link") {
          const linked = await fetch(link.uri);
          expect(linked.ok).toBe(true);
          expect(Buffer.from(await linked.arrayBuffer())).toEqual(bytes);
        }
      }
      expect(
        extraction.mediaTranscripts?.find(
          (t) => t.assetId === extraction.assets[2].id,
        ),
      ).toMatchObject({ state: "unavailable", errorCode: "related_media" });
    } finally {
      await client.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await service.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});
