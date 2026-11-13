import { expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ExtractionService } from "./service";
import { createHttpApp } from "./http";
import { instagramAdapter } from "./platforms";
import { parseInstagramPage } from "@extractor/instagram";

it("Instagram HTTP/MCP parity, sections and actual inline image bytes; safe access errors", async () => {
  const directory = await mkdtemp(join(tmpdir(), "instagram-parity-"));
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/l8AAAAASUVORK5CYII=",
    "base64",
  );
  const result = parseInstagramPage(
    `<script>${JSON.stringify({ shortcode: "Example123", display_url: "https://scontent.cdninstagram.com/a.png", owner: { username: "example" }, caption: { text: "Original caption" } })}</script>`,
    "https://instagram.com/p/Example123/",
  );
  const service = new ExtractionService({
    dataDir: directory,
    adapters: [
      {
        ...instagramAdapter,
        extract: async ({ url }) => {
          if (url.includes("Blocked123"))
            throw new Error("Instagram public content unavailable");
          return result;
        },
        image: async () => ({
          bytes: png,
          mime: "image/png",
          width: 1,
          height: 1,
        }),
      },
    ],
  });
  const server = createHttpApp(service, {
    resourceOrigin: "https://preview.example",
  }).listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", r));
  const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const client = new Client({ name: "instagram-parity-test", version: "1" });
  try {
    await client.connect(
      new StreamableHTTPClientTransport(new URL(origin + "/mcp")),
    );
    const response = await fetch(origin + "/api/extractions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: result.canonicalUrl }),
    });
    const http = await response.json();
    const mcp = await client.callTool({
      name: "extract_media",
      arguments: { url: result.canonicalUrl },
    });
    const data = mcp.structuredContent as any;
    expect(data).toMatchObject({
      platform: http.platform,
      objectId: http.objectId,
      description: http.description,
      author: http.author,
      counts: http.counts,
    });
    expect(data.assets[0].url).toBeNull();
    const image = await client.callTool({
      name: "read_asset",
      arguments: { id: data.assets[0].id },
    });
    expect((image.structuredContent as any).url).toMatch(
      /^https:\/\/preview\.example\/api\/assets\//,
    );
    const inline = (image.content as any[]).find(
      (c: any) => c.type === "image",
    ) as any;
    expect(Buffer.from(inline.data, "base64")).toEqual(png);
    const bytes = await fetch(origin + "/api/assets/" + http.assets[0].id);
    expect(Buffer.from(await bytes.arrayBuffer())).toEqual(png);
    const section = await client.callTool({
      name: "get_extraction",
      arguments: { id: data.id, section: "assets", start: 0, limit: 1 },
    });
    expect(section.structuredContent).toMatchObject({
      total: 1,
      assets: [{ kind: "image" }],
    });
    const blockedUrl = "https://instagram.com/p/Blocked123/";
    const blocked = await fetch(origin + "/api/extractions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: blockedUrl }),
    });
    expect(blocked.status).toBe(422);
    expect((await blocked.json()).error.code).toBe(
      "instagram_public_content_unavailable",
    );
    const error = await client.callTool({
      name: "extract_media",
      arguments: { url: blockedUrl },
    });
    expect(error.isError).toBe(true);
    expect(JSON.stringify(error.content)).toContain(
      "instagram_public_content_unavailable",
    );
  } finally {
    await client.close();
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
    await service.close();
    await rm(directory, { recursive: true, force: true });
  }
});
