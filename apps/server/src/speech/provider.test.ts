import { afterEach, expect, it, vi } from "vitest";
import { mkdtemp, rm, writeFile, truncate } from "node:fs/promises";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import { createServer, type Server } from "node:net";
import { createServer as httpServer } from "node:http";
import { fetch as undiciFetch } from "undici";
import { groqProvider } from "./provider";
import { speechConfig } from "./config";

const roots: string[] = [];
const servers: Server[] = [];
afterEach(async () => {
  for (const server of servers.splice(0))
    await new Promise<void>((done) => server.close(() => done()));
  for (const root of roots.splice(0))
    await rm(root, { recursive: true, force: true });
});
async function audio() {
  const root = await mkdtemp(resolve(tmpdir(), "groq-proxy-test-"));
  roots.push(root);
  const path = resolve(root, "audio.wav");
  await writeFile(path, "fixture");
  return { path, duration: 10, signal: new AbortController().signal };
}
it("rejects an actual redirect without forwarding the upload to its destination", async () => {
  const requests: string[] = [];
  const server = httpServer((request, response) => {
    requests.push(request.url!);
    response.writeHead(302, { Location: "/unexpected-destination" });
    response.end();
  });
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const endpoint = `http://127.0.0.1:${(server.address() as { port: number }).port}/upload`;
  const request: NonNullable<Parameters<typeof groqProvider>[1]> = async (
    _url,
    init,
  ) => undiciFetch(endpoint, init);
  await expect(
    groqProvider("fixture-only", request).transcribe(await audio()),
  ).rejects.toMatchObject({ code: "provider_unreachable" });
  expect(requests).toEqual(["/upload"]);
});
it("bounds a successful response before parsing and leaves entitlement unverified", async () => {
  const request = vi.fn(
    async () => new Response("x".repeat(2 * 1024 * 1024 + 1)),
  );
  const provider = groqProvider("fixture-only", request);
  await expect(provider.transcribe(await audio())).rejects.toMatchObject({
    code: "invalid_response",
    message: "The speech response exceeds its size limit.",
  });
  expect(provider.availability().verified).toBe(false);
});
it("uploads an actual multipart file with the matching undici fetch implementation", async () => {
  let contentType = "";
  let body = "";
  const server = httpServer(async (request, response) => {
    contentType = request.headers["content-type"] ?? "";
    for await (const chunk of request) body += chunk.toString();
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify({ text: "fixture reply", language: "sv" }));
  });
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const endpoint = `http://127.0.0.1:${(server.address() as { port: number }).port}/upload`;
  const request: NonNullable<Parameters<typeof groqProvider>[1]> = async (
    _url,
    init,
  ) => undiciFetch(endpoint, init);
  expect(
    await groqProvider("fixture-only", request).transcribe(await audio()),
  ).toMatchObject({ text: "fixture reply", language: "sv", segments: [] });
  expect(contentType).toContain("multipart/form-data; boundary=");
  expect(body).toContain('filename="audio.wav"');
  expect(body).toContain("fixture");
  expect(body).toContain("whisper-large-v3-turbo");
});
it("sends real Groq traffic only through the configured CONNECT proxy and redacts failures", async () => {
  const lines: string[] = [];
  const server = createServer((socket) => {
    socket.once("data", (chunk) => {
      lines.push(chunk.toString().split("\r\n")[0]);
      socket.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n");
    });
  });
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const proxy = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const provider = speechConfig({
    GROQ_API_KEY: "fixture-only-secret",
    EXTRACTOR_EGRESS_PROXY: proxy,
  }).provider;
  await expect(provider.transcribe(await audio())).rejects.toMatchObject({
    code: "provider_unreachable",
  });
  expect(lines).toEqual(["CONNECT api.groq.com:443 HTTP/1.1"]);
  expect(provider.availability().verified).toBe(false);
}, 15000);
it("rejects an oversized file without submitting it", async () => {
  const input = await audio();
  await truncate(input.path, 20 * 1024 * 1024 + 1);
  const request = vi.fn();
  await expect(
    groqProvider("fixture", request).transcribe(input),
  ).rejects.toMatchObject({ code: "chunk_too_large" });
  expect(request).not.toHaveBeenCalled();
});
it("redacts stream failures and honors cancellation while receiving a response", async () => {
  const request = vi.fn(
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.error(
              new Error("fixture-only-secret private signed URL"),
            );
          },
        }),
      ),
  );
  await expect(
    groqProvider("fixture-only-secret", request).transcribe(await audio()),
  ).rejects.toMatchObject({
    code: "provider_unreachable",
    message: "The speech provider could not be reached. Retry later.",
  });
});
it("stops an in-progress response read when cancelled without verifying entitlement", async () => {
  const controller = new AbortController();
  let started!: () => void;
  const reading = new Promise<void>((done) => {
    started = done;
  });
  const request = vi.fn(
    async () =>
      new Response(
        new ReadableStream({
          pull() {
            started();
          },
        }),
      ),
  );
  const provider = groqProvider("fixture-only", request);
  const pending = provider.transcribe({
    ...(await audio()),
    signal: controller.signal,
  });
  await reading;
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(provider.availability().verified).toBe(false);
}, 1500);
