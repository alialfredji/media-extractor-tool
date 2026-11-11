import { afterEach, describe, expect, it, vi } from "vitest";
import { chmod, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import type { Server } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Extraction } from "@extractor/contracts";
import { fixture } from "../../../../packages/contracts/src/fixtures";
import { ExtractionService, type ServiceOptions } from "../service";
import { createHttpApp } from "../http";
import { youtubeAdapter } from "../platforms";
import { SpeechBudget } from "./budget";
import { groqProvider, SpeechError, type SpeechProvider } from "./provider";
import { speechConfig } from "./config";
import type { SpeechOptions } from "./jobs";
import { whisperCppProvider } from "./local";

const instances: {
  service: ExtractionService;
  root: string;
  server?: Server;
  client?: Client;
}[] = [];
const url = "https://www.youtube.com/watch?v=jNQXAC9IVRw";
const provider = (): SpeechProvider => ({
  id: "fixture",
  model: "fixture-model",
  availability: () => ({ available: true, reason: null }),
  transcribe: vi.fn(async () => ({
    text: "Real fixture speech.",
    language: "en",
    segments: [{ start: 0.5, duration: 1, text: "Real fixture speech." }],
  })),
});
async function setup(
  options: {
    content?: Extraction;
    audio?: typeof youtubeAdapter.audio;
    speech?: Partial<SpeechOptions>;
    service?: Partial<ServiceOptions>;
  } = {},
) {
  const root = await mkdtemp(resolve(tmpdir(), "speech-test-"));
  const dataDir = resolve(root, "artifacts");
  const content = options.content ?? fixture();
  if (!options.content)
    Object.assign(content.transcript, {
      state: "unavailable",
      text: null,
      segments: [],
    });
  const audio =
    options.audio ??
    vi.fn(async ({ outputDir }: { outputDir: string }) => {
      const path = resolve(outputDir, "source");
      await writeFile(path, "audio fixture");
      return { path, duration: 20, hasAudio: true };
    });
  const speechProvider = options.speech?.provider ?? provider();
  const prepare: SpeechOptions["prepare"] = vi.fn(
    async (_path, duration, directory) => {
      const path = resolve(directory, "chunk.wav");
      await writeFile(path, "audio chunk");
      return [{ path, duration, offset: 0 }];
    },
  );
  const service = new ExtractionService({
    dataDir,
    ...options.service,
    dependencies: { extract: async () => structuredClone(content), audio },
    speech: { provider: speechProvider, prepare, ...options.speech },
  });
  await service.ready;
  const instance: (typeof instances)[number] = { service, root };
  instances.push(instance);
  return { root, dataDir, service, speechProvider, audio, prepare, instance };
}
async function complete(
  service: ExtractionService,
  extraction: Extraction,
  index = 0,
) {
  const id = extraction.mediaTranscripts![index].id;
  await vi.waitFor(
    () =>
      expect(["queued", "running"]).not.toContain(
        service.getTranscription(id).state,
      ),
    { timeout: 5000 },
  );
  return service.getTranscription(id);
}
afterEach(async () => {
  for (const { service, root, server, client } of instances.splice(0)) {
    await client?.close();
    server?.closeAllConnections();
    if (server)
      await new Promise<void>((accept) => server.close(() => accept()));
    await service.close();
    await rm(root, { recursive: true, force: true });
  }
});

describe("automatic speech through shared service", () => {
  it("uses the local engine through HTTP/MCP with zero cloud budget and preserves terminal outcomes", async () => {
    const engineRoot = await mkdtemp(resolve(tmpdir(), "local-service-"));
    try {
      const binary = resolve(engineRoot, "whisper-cli");
      const model = resolve(engineRoot, "tiny.en.bin");
      await writeFile(model, "fixture");
      await writeFile(
        binary,
        `#!${process.execPath}
const fs = require('fs'), args = process.argv.slice(2);
fs.writeFileSync(args[args.indexOf('-of') + 1] + '.json', JSON.stringify({result: {language: 'en'}, transcription: [{text: 'Local transport speech.', offsets: {from: 500, to: 1500}}]}));
`,
      );
      await chmod(binary, 0o700);
      const local = whisperCppProvider({ binary, model });
      const { service, instance } = await setup({
        speech: { provider: local, dailyBudgetUsd: 0 },
      });
      const server = createHttpApp(service).listen(0, "127.0.0.1");
      instance.server = server;
      await new Promise<void>((accept) => server.once("listening", accept));
      const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
      const extraction: Extraction = await (
        await fetch(`${origin}/api/extractions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url }),
        })
      ).json();
      const job = await complete(service, extraction);
      expect(job).toMatchObject({
        state: "complete",
        provider: "whisper.cpp",
        text: "Local transport speech.",
        segments: [
          { start: 0.5, duration: 1, text: "Local transport speech." },
        ],
      });
      const client = new Client({ name: "local-speech-client", version: "1" });
      instance.client = client;
      await client.connect(
        new StreamableHTTPClientTransport(new URL(`${origin}/mcp`)),
      );
      expect(
        (
          await client.callTool({
            name: "get_transcription",
            arguments: { id: job.id },
          })
        ).structuredContent,
      ).toEqual(
        await (await fetch(`${origin}/api/transcriptions/${job.id}`)).json(),
      );
      expect(
        (await client.callTool({ name: "get_speech_settings", arguments: {} }))
          .structuredContent,
      ).toMatchObject({
        provider: "whisper.cpp",
        available: true,
        cloudFallback: false,
      });
      const captioned = await setup({
        content: fixture(),
        speech: { provider: local },
      });
      expect(
        (await captioned.service.extract({ url })).mediaTranscripts![0].method,
      ).toBe("captions");
      expect(captioned.audio).not.toHaveBeenCalled();
      const absent = await setup({
        audio: async () => ({ hasAudio: false, path: null, duration: 0 }),
        speech: { provider: local },
      });
      expect(
        (await complete(absent.service, await absent.service.extract({ url })))
          .state,
      ).toBe("no_audio");
      const quiet = await setup({
        speech: { provider: local, prepare: async () => [] },
      });
      expect(
        (await complete(quiet.service, await quiet.service.extract({ url })))
          .state,
      ).toBe("no_speech");
      await writeFile(binary, "#!/bin/sh\nexit 1\n");
      const failed = await setup({ speech: { provider: local } });
      expect(
        await complete(failed.service, await failed.service.extract({ url })),
      ).toMatchObject({ state: "failed", errorCode: "local_engine_failed" });
      await rm(model);
      const unavailable = await setup({ speech: { provider: local } });
      expect(
        (await unavailable.service.extract({ url })).mediaTranscripts![0],
      ).toMatchObject({
        state: "unavailable",
        errorCode: "provider_unavailable",
      });
      expect(unavailable.audio).not.toHaveBeenCalled();
    } finally {
      await rm(engineRoot, { recursive: true, force: true });
    }
  });
  it("returns metadata promptly, acquires audio automatically and exposes the same HTTP/MCP job", async () => {
    const { service, instance, dataDir } = await setup();
    const server = createHttpApp(service).listen(0, "127.0.0.1");
    instance.server = server;
    await new Promise<void>((accept) => server.once("listening", accept));
    const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const response = await fetch(`${origin}/api/extractions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });
    const extraction: Extraction = await response.json();
    expect(extraction.title).toBeTruthy();
    expect(extraction.mediaTranscripts).toHaveLength(1);
    const job = await complete(service, extraction);
    expect(job).toMatchObject({
      state: "complete",
      audioState: "available",
      method: "speech",
      text: "Real fixture speech.",
      provider: "fixture",
    });
    const client = new Client({
      name: "speech-integration-client",
      version: "1",
    });
    instance.client = client;
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${origin}/mcp`)),
    );
    const result = await client.callTool({
      name: "get_transcription",
      arguments: { id: job.id },
    });
    expect(result.structuredContent).toEqual(
      await (await fetch(`${origin}/api/transcriptions/${job.id}`)).json(),
    );
    const exportResult = await client.callTool({
      name: "get_transcription",
      arguments: { id: job.id, format: "vtt" },
    });
    expect(exportResult.structuredContent).toMatchObject({
      text: expect.stringContaining("00:00:00.500 --> 00:00:01.500"),
    });
    const changed = await client.callTool({
      name: "set_speech_concurrency",
      arguments: { concurrency: 3 },
    });
    expect(changed.structuredContent).toMatchObject({ concurrency: 3 });
    expect(await readdir(dataDir)).toEqual([]);
  });
  it("uses captions without acquiring/uploading audio, and supports explicit fresh speech", async () => {
    const { service, audio, speechProvider } = await setup({
      content: fixture(),
    });
    const extraction = await service.extract({ url });
    expect(extraction.mediaTranscripts![0]).toMatchObject({
      method: "captions",
      state: "complete",
    });
    expect(audio).not.toHaveBeenCalled();
    expect(speechProvider.transcribe).not.toHaveBeenCalled();
    const job = await service.transcribe({
      extractionId: extraction.id,
      assetId: extraction.assets.find((a) => a.kind === "video")!.id,
      fresh: true,
    });
    await vi.waitFor(() =>
      expect(service.getTranscription(job.id).state).toBe("complete"),
    );
    expect(service.getTranscription(job.id)).toMatchObject({
      method: "speech",
      captionState: "available",
    });
  });
  it("keeps no audio distinct from silence/no speech and does not upload either", async () => {
    const one = await setup({
      audio: vi.fn(async () => ({ path: null, duration: 20, hasAudio: false })),
    });
    const extraction = await one.service.extract({ url });
    expect(await complete(one.service, extraction)).toMatchObject({
      state: "no_audio",
      audioState: "no_audio",
      text: null,
    });
    expect(one.speechProvider.transcribe).not.toHaveBeenCalled();
    const two = await setup({
      speech: {
        prepare: async () => [],
      },
    });
    expect(
      await complete(two.service, await two.service.extract({ url })),
    ).toMatchObject({ state: "no_speech", audioState: "available" });
    expect(two.speechProvider.transcribe).not.toHaveBeenCalled();
  });
  it("does not mistake legacy not_applicable on a video for no audio", async () => {
    const content = fixture();
    Object.assign(content.transcript, {
      state: "not_applicable",
      text: null,
      segments: [],
    });
    const { service, audio } = await setup({ content });
    expect(
      await complete(service, await service.extract({ url })),
    ).toMatchObject({ state: "complete" });
    expect(audio).toHaveBeenCalledOnce();
  });
  it("does not assign a root caption to multiple videos or follow a post's linked videos", async () => {
    const content = fixture();
    const video = content.assets.find((a) => a.kind === "video")!;
    content.assets.push({ ...video, id: "other-video" });
    const { service } = await setup({ content });
    const extraction = await service.extract({ url });
    expect(extraction.mediaTranscripts).toHaveLength(2);
    const jobs = await Promise.all([
      complete(service, extraction, 0),
      complete(service, extraction, 1),
    ]);
    expect(new Set(jobs.map((j) => j.assetId)).size).toBe(2);
    expect(jobs.every((j) => j.method === "speech")).toBe(true);
    const post = await setup({ content: fixture("post") });
    const result = await post.service.extract({ url });
    expect(result.mediaTranscripts).toBeUndefined();
    expect(post.audio).not.toHaveBeenCalled();
  });
  it("reports credentials, long media and acquisition failure independently without losing metadata", async () => {
    const missing = await setup({
      speech: { provider: groqProvider(undefined) },
    });
    expect(
      (await missing.service.extract({ url })).mediaTranscripts![0],
    ).toMatchObject({
      state: "unavailable",
      errorCode: "provider_unavailable",
      audioState: "unknown",
    });
    expect(missing.audio).not.toHaveBeenCalled();
    const content = fixture();
    content.duration = 3601;
    Object.assign(content.transcript, { state: "unavailable", text: null });
    const long = await setup({ content });
    expect(
      (await long.service.extract({ url })).mediaTranscripts![0].errorCode,
    ).toBe("duration_limit");
    const fail = await setup({
      audio: vi.fn(async () => {
        throw new Error("unsafe provider detail");
      }),
    });
    const extraction = await fail.service.extract({ url });
    expect(await complete(fail.service, extraction)).toMatchObject({
      state: "failed",
      audioState: "failed",
      errorCode: "audio_acquisition_failed",
    });
    expect(fail.service.get({ id: extraction.id })).toMatchObject({
      title: extraction.title,
    });
  });
  it("merges genuine chunk offsets and retains partial text on provider failure", async () => {
    const speechProvider = provider();
    vi.mocked(speechProvider.transcribe)
      .mockResolvedValueOnce({
        text: "first",
        language: "en",
        segments: [{ start: 1, duration: 2, text: "first" }],
      })
      .mockRejectedValueOnce(
        new SpeechError("provider_rejected", "Provider rejected a chunk."),
      )
      .mockResolvedValueOnce({
        text: "last",
        language: "en",
        segments: [{ start: 2, duration: 1, text: "last" }],
      });
    const { service } = await setup({
      speech: {
        provider: speechProvider,
        prepare: async (_p, _d, directory) =>
          [0, 300, 600].map((offset) => ({
            path: resolve(directory, `chunk-${offset}`),
            duration: 300,
            offset,
          })),
      },
    });
    const extraction = await service.extract({ url });
    const job = await complete(service, extraction);
    expect(job).toMatchObject({
      state: "partial",
      text: "first last",
      completedChunks: 2,
      totalChunks: 3,
    });
    expect(job.segments.map((s) => s.start)).toEqual([1, 602]);
  });
  it("runs five jobs, queues the sixth, deduplicates, and changes concurrency", async () => {
    const speechProvider = provider();
    speechProvider.transcribe = vi.fn(
      ({ signal }) =>
        new Promise<never>((_resolve, reject) =>
          signal.addEventListener(
            "abort",
            () => reject(new Error("cancelled")),
            { once: true },
          ),
        ),
    );
    const { service } = await setup({ speech: { provider: speechProvider } });
    const extractions: Extraction[] = [];
    for (let i = 0; i < 6; i++)
      extractions.push(await service.extract({ url }));
    await vi.waitFor(() =>
      expect(speechProvider.transcribe).toHaveBeenCalledTimes(5),
    );
    expect(service.speechSettings()).toMatchObject({
      concurrency: 5,
      running: 5,
      queued: 1,
    });
    const queued = extractions[5].mediaTranscripts![0];
    expect(
      (
        await service.transcribe({
          extractionId: queued.extractionId,
          assetId: queued.assetId,
          fresh: true,
        })
      ).id,
    ).toBe(queued.id);
    service.speechSettings({ concurrency: 6 });
    await vi.waitFor(() =>
      expect(speechProvider.transcribe).toHaveBeenCalledTimes(6),
    );
    expect(() => service.speechSettings({ concurrency: 0 })).toThrow();
    expect(() => service.speechSettings({ concurrency: 21 })).toThrow();
    service.cancelTranscription(queued.id);
    await vi.waitFor(() =>
      expect(service.getTranscription(queued.id).state).toBe("cancelled"),
    );
  });
  it("cancels queued and running jobs, cleans files and rejects cross-media ownership", async () => {
    const { service, dataDir } = await setup({
      speech: {
        concurrency: 1,
        provider: {
          ...provider(),
          transcribe: ({ signal }) =>
            new Promise((_r, reject) =>
              signal.addEventListener(
                "abort",
                () => reject(new Error("cancelled")),
                { once: true },
              ),
            ),
        },
      },
    });
    const first = await service.extract({ url });
    const second = await service.extract({ url });
    await expect(
      service.transcribe({
        extractionId: first.id,
        assetId: second.assets.find((a) => a.kind === "video")!.id,
      }),
    ).rejects.toMatchObject({ code: "invalid_asset" });
    service.cancelTranscription(second.mediaTranscripts![0].id);
    service.cancelTranscription(first.mediaTranscripts![0].id);
    await vi.waitFor(async () => expect(await readdir(dataDir)).toEqual([]));
    expect(service.getTranscription(first.mediaTranscripts![0].id).state).toBe(
      "cancelled",
    );
  });
  it("enforces storage limits before acquisition and never silently uses cloud for local-only config", async () => {
    const { service, audio } = await setup({
      service: { maxArtifactBytes: 1 },
    });
    expect(
      await complete(service, await service.extract({ url })),
    ).toMatchObject({ state: "failed", errorCode: "storage_full" });
    expect(audio).not.toHaveBeenCalled();
    const local = speechConfig({
      SPEECH_PROVIDER: "local",
      GROQ_API_KEY: "test-only",
    });
    expect(local.provider.id).toBe("local");
    expect(local.provider.availability().available).toBe(false);
  });
});

describe("provider and spending boundary", () => {
  it("stops before cloud submission when the job budget is exhausted", async () => {
    const speechProvider = { ...provider(), id: "groq" };
    const { service } = await setup({
      speech: { provider: speechProvider, dailyBudgetUsd: 0 },
    });
    expect(
      await complete(service, await service.extract({ url })),
    ).toMatchObject({ state: "failed", errorCode: "daily_budget_exceeded" });
    expect(speechProvider.transcribe).not.toHaveBeenCalled();
  });
  it("reports an oversized audio source separately from a provider failure", async () => {
    const { service } = await setup({
      audio: async () => {
        throw Object.assign(new Error("private detail"), {
          code: "audio_too_large",
        });
      },
    });
    expect(
      await complete(service, await service.extract({ url })),
    ).toMatchObject({
      state: "failed",
      errorCode: "audio_too_large",
      reason: "The audio source exceeds the byte limit.",
    });
  });
  it("serializes daily reservations across jobs and preserves them across restarts", async () => {
    const { root } = await setup();
    const path = resolve(root, "budget.json");
    const now = () => Date.parse("2026-11-09T12:00:00Z");
    const budget = new SpeechBudget(path, 0.04, now);
    const results = await Promise.allSettled([
      budget.reserve(3600),
      budget.reserve(3600),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    await expect(
      new SpeechBudget(path, 0.04, now).reserve(1),
    ).rejects.toMatchObject({ code: "daily_budget_exceeded" });
    await expect(
      new SpeechBudget(path, 0.04, () => now() + 86400000).reserve(3600),
    ).resolves.toBe(0.04);
    await writeFile(path, "corrupt");
    await expect(budget.reserve(10)).rejects.toMatchObject({
      code: "budget_unavailable",
    });
  });
  it("accepts real timings and text-only output, rejecting malformed timing without exposing secrets", async () => {
    const { root } = await setup();
    const path = resolve(root, "chunk.wav");
    await writeFile(path, "fixture");
    const request = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            text: "hello",
            language: "en",
            segments: [{ start: 1, end: 2, text: "hello" }],
          }),
        ),
    );
    const groq = groqProvider("test-only", request);
    expect(groq.availability().verified).toBe(false);
    const input = { path, duration: 10, signal: new AbortController().signal };
    expect(await groq.transcribe(input)).toMatchObject({
      segments: [{ start: 1, duration: 1, text: "hello" }],
    });
    expect(groq.availability().verified).toBe(true);
    expect(request).toHaveBeenCalledWith(
      "https://api.groq.com/openai/v1/audio/transcriptions",
      expect.objectContaining({ redirect: "error" }),
    );
    request.mockResolvedValueOnce(
      new Response(JSON.stringify({ text: "hello" })),
    );
    expect((await groq.transcribe(input)).segments).toEqual([]);
    request.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          text: "bad",
          segments: [{ start: 4, end: 2, text: "bad" }],
        }),
      ),
    );
    await expect(groq.transcribe(input)).rejects.toMatchObject({
      code: "invalid_timing",
    });
    request.mockResolvedValueOnce(
      new Response("secret provider body", { status: 401 }),
    );
    await expect(groq.transcribe(input)).rejects.toMatchObject({
      code: "provider_unauthorized",
    });
    expect(groq.availability().verified).toBe(false);
  });
  it("never fabricates SRT/VTT timestamps for plain text", async () => {
    const speechProvider = provider();
    vi.mocked(speechProvider.transcribe).mockResolvedValue({
      text: "text only",
      language: "en",
      segments: [],
    });
    const { service } = await setup({ speech: { provider: speechProvider } });
    const job = await complete(service, await service.extract({ url }));
    expect(service.exportTranscription(job.id, "text")).toMatchObject({
      text: "text only",
    });
    expect(() => service.exportTranscription(job.id, "srt")).toThrow(/genuine/);
  });
});
