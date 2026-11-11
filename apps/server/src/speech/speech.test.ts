import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readdir, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import type { Server } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Extraction, Transcription } from "@extractor/contracts";
import { fixture } from "../../../../packages/contracts/src/fixtures";
import { ExtractionService, type ServiceOptions } from "../service";
import { createHttpApp } from "../http";
import { youtubeAdapter } from "../platforms";
import { SpeechBudget } from "./budget";
import { groqProvider, SpeechError, type SpeechProvider } from "./provider";
import { speechConfig } from "./config";
import type { SpeechOptions } from "./jobs";

const instances: {
  service: ExtractionService;
  root: string;
  server?: Server;
  client?: Client;
}[] = [];
const url = "https://www.youtube.com/watch?v=jNQXAC9IVRw";
it("loads server-only file credentials and a durable budget location without exposing the credential", async () => {
  const { root } = await setup();
  const path = resolve(root, "fixture.key");
  await writeFile(path, "fixture-only-file-credential");
  const config = speechConfig({
    GROQ_API_KEY_FILE: path,
    SPEECH_BUDGET_DIR: resolve(root, "state"),
  });
  expect(config.provider.availability()).toMatchObject({
    available: true,
    verified: false,
  });
  expect(config.budgetDir).toBe(resolve(root, "state"));
  expect(JSON.stringify(config)).not.toContain("fixture-only-file-credential");
  expect(() =>
    speechConfig({ GROQ_API_KEY_FILE: "/missing-fixture-key" }),
  ).toThrow("The server speech credential file could not be loaded.");
});
it("routes two captionless videos to their stored source for speech through HTTP and actual MCP", async () => {
  const post = "https://www.youtube.com/post/fixture-post-18";
  const content = fixture();
  content.kind = "post";
  content.canonicalUrl = post;
  content.objectId = "fixture-post-18";
  content.duration = null;
  const video = content.assets.find((a) => a.kind === "video")!;
  content.assets = ["alpha", "beta"].map((id) => ({
    ...video,
    id,
    source: { id, owner: "root" },
  }));
  const selected: string[] = [];
  const { service, instance } = await setup({
    content,
    audio: async ({ asset, outputDir, url: rootUrl }) => {
      expect(rootUrl).toBe(post);
      selected.push(asset.source!.id);
      const path = resolve(outputDir, "audio");
      await writeFile(path, asset.source!.id);
      return { path, duration: 20, hasAudio: true };
    },
    speech: {
      prepare: async (source, duration, directory) => {
        const path = resolve(directory, "chunk.wav");
        await writeFile(path, await readFile(source));
        return [{ path, duration, offset: 7 }];
      },
      provider: {
        ...provider(),
        transcribe: async ({ path }) => {
          const text = await readFile(path, "utf8");
          return {
            text,
            language: text === "alpha" ? "en" : "sv",
            segments: [{ start: 0.5, duration: 1, text }],
          };
        },
      },
    },
  });
  const server = createHttpApp(service).listen(0, "127.0.0.1");
  instance.server = server;
  await new Promise<void>((done) => server.once("listening", done));
  const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const value = (await (
    await fetch(`${origin}/api/extractions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: post }),
    })
  ).json()) as Extraction;
  const client = new Client({ name: "selected-speech-test", version: "1" });
  instance.client = client;
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${origin}/mcp`)),
  );
  for (const index of [0, 1]) {
    const job = await complete(service, value, index);
    expect(job.state).toBe("complete");
    const result = await client.callTool({
      name: "get_transcription",
      arguments: { id: job.id },
    });
    expect(result.structuredContent).toEqual(
      await (await fetch(`${origin}/api/transcriptions/${job.id}`)).json(),
    );
    expect(job.assetId).toBe(value.assets[index].id);
    expect(job.text).toBe(index ? "beta" : "alpha");
    for (const format of ["text", "srt", "vtt"]) {
      const exported = await client.callTool({
        name: "get_transcription",
        arguments: { id: job.id, format },
      });
      const text = await (
        await fetch(
          `${origin}/api/transcriptions/${job.id}/export?format=${format}`,
        )
      ).text();
      expect(exported.structuredContent).toMatchObject({ text });
      expect(text).toContain(index ? "beta" : "alpha");
      if (format !== "text")
        expect(text).toContain(
          format === "srt"
            ? "00:00:07,500 --> 00:00:08,500"
            : "00:00:07.500 --> 00:00:08.500",
        );
    }
  }
  expect(selected.sort()).toEqual(["alpha", "beta"]);
  const fresh = { extractionId: value.id, fresh: true };
  const first = (await (
    await fetch(`${origin}/api/transcriptions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...fresh, assetId: value.assets[0].id }),
    })
  ).json()) as Transcription;
  const second = await client.callTool({
    name: "transcribe_media",
    arguments: { ...fresh, assetId: value.assets[1].id },
  });
  value.mediaTranscripts = [first, second.structuredContent as Transcription];
  expect((await complete(service, value, 0)).text).toBe("alpha");
  expect((await complete(service, value, 1)).text).toBe("beta");
  expect(selected.sort()).toEqual(["alpha", "alpha", "beta", "beta"]);
});
it("never borrows root captions or speech for a single related source", async () => {
  const content = fixture();
  content.assets = content.assets
    .filter((a) => a.kind === "video")
    .map((a) => ({ ...a, source: { id: "quoted-video", owner: "related" } }));
  const { service, audio } = await setup({ content });
  const value = await service.extract({ url });
  expect(value.mediaTranscripts?.[0]).toMatchObject({
    state: "unavailable",
    method: null,
    text: null,
    errorCode: "related_media",
  });
  expect(audio).not.toHaveBeenCalled();
});
it("retains an explicitly isolated budget across service rebuild and scratch cleanup", async () => {
  const { root, service } = await setup();
  await service.close();
  const state = resolve(root, "durable-runtime-a");
  const cost = (20 / 3600) * 0.04;
  const options = {
    provider: { ...provider(), id: "groq" },
    dailyBudgetUsd: cost,
    budgetDir: state,
  };
  const first = await setup({ speech: options });
  expect(
    (await complete(first.service, await first.service.extract({ url }))).state,
  ).toBe("complete");
  await first.service.close();
  expect(await readdir(first.dataDir)).toEqual([]);
  const second = await setup({ speech: options });
  expect(
    await complete(second.service, await second.service.extract({ url })),
  ).toMatchObject({ state: "failed", errorCode: "daily_budget_exceeded" });
  const other = await setup({
    speech: { ...options, budgetDir: resolve(root, "durable-runtime-b") },
  });
  expect(
    (await complete(other.service, await other.service.extract({ url }))).state,
  ).toBe("complete");
  expect(await readdir(state)).toEqual(["speech-budget.json"]);
});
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
  await vi.waitFor(() =>
    expect(["queued", "running"]).not.toContain(
      service.getTranscription(id).state,
    ),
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
  it.each([true, false])(
    "projects fresh speech only when the root transcript is missing (%s)",
    async (missing) => {
      const content = fixture();
      const video = content.assets.find((a) => a.kind === "video")!;
      video.captions = {
        ...content.transcript,
        label: "Original source captions",
        autogenerated: false,
      };
      if (missing)
        content.transcript = {
          ...content.transcript,
          state: "unavailable",
          text: null,
          segments: [],
        };
      const { service, speechProvider } = await setup({ content });
      const value = await service.extract({ url });
      expect(value.transcript).toEqual(
        missing ? video.captions : content.transcript,
      );
      const job = await service.transcribe({
        extractionId: value.id,
        assetId: value.assets.find((a) => a.kind === "video")!.id,
        fresh: true,
      });
      await vi.waitFor(() =>
        expect(service.getTranscription(job.id).state).toBe("complete"),
      );
      const speech = service.getTranscription(job.id);
      expect(speech.method).toBe("speech");
      expect(speechProvider.transcribe).toHaveBeenCalledTimes(1);
      const projected = service.get({ id: value.id }) as Extraction;
      expect(projected.transcript).toEqual(
        missing
          ? {
              state: "available",
              reason: null,
              text: speech.text,
              segments: speech.segments,
              language: speech.language,
              autogenerated: true,
              label: "fixture · fixture-model",
            }
          : content.transcript,
      );
      expect(
        projected.assets.find((a) => a.kind === "video")!.captions,
      ).toEqual(video.captions);
    },
  );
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
