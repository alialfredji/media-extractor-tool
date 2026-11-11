import { afterEach, describe, expect, it, vi } from "vitest";
import {
  chmod,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { whisperCppProvider } from "./local";
import { speechConfig } from "./config";

const directories: string[] = [];
async function installed() {
  const directory = await mkdtemp(join(tmpdir(), "local-speech-"));
  directories.push(directory);
  const binary = join(directory, "whisper-cli");
  const model = join(directory, "ggml-tiny.en.bin");
  await writeFile(binary, "#!/bin/sh\nexit 0\n");
  await chmod(binary, 0o700);
  await writeFile(model, "fixture model");
  return { directory, binary, model };
}
async function responseFixture(data: unknown) {
  const options = await installed();
  await writeFile(
    options.binary,
    `#!${process.execPath}
const fs = require('fs'), args = process.argv.slice(2);
fs.writeFileSync(args[args.indexOf('-of') + 1] + '.json', ${JSON.stringify(JSON.stringify(data))});
`,
  );
  const path = join(options.directory, "input.wav");
  await writeFile(path, "fixture audio");
  return {
    options,
    input: { path, duration: 1, signal: new AbortController().signal },
  };
}
afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((p) => rm(p, { recursive: true, force: true })),
  );
});

describe("optional local whisper.cpp", () => {
  it("reports missing engine/model explicitly without cloud fallback", async () => {
    const provider = whisperCppProvider({});
    expect(provider.id).toBe("whisper.cpp");
    expect(provider.availability()).toMatchObject({
      available: false,
      reason: expect.stringContaining("WHISPER_CPP_BINARY"),
    });
    await expect(
      provider.transcribe({
        path: "/unused.wav",
        duration: 1,
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ code: "provider_unavailable" });
  });
  it("checks executable and nonempty readable model, without claiming verified inference", async () => {
    const options = await installed();
    const provider = whisperCppProvider(options);
    expect(provider.availability()).toMatchObject({
      available: true,
      verified: false,
    });
    expect(provider.model).toBe("ggml-tiny.en.bin");
    await rm(options.model);
    expect(provider.availability()).toMatchObject({
      available: false,
      reason: expect.stringContaining("WHISPER_CPP_MODEL"),
    });
    await writeFile(options.model, "");
    expect(provider.availability().available).toBe(false);
    await chmod(options.binary, 0o600);
    expect(provider.availability()).toMatchObject({
      available: false,
      reason: expect.stringContaining("WHISPER_CPP_BINARY"),
    });
  });
  it("runs only the configured engine and preserves genuine millisecond offsets", async () => {
    const options = await installed();
    await writeFile(
      options.binary,
      `#!${process.execPath}
const fs = require('fs');
const args = process.argv.slice(2);
fs.writeFileSync(${JSON.stringify(join(options.directory, "args.json"))}, JSON.stringify(args));
fs.writeFileSync(args[args.indexOf('-of') + 1] + '.json', JSON.stringify({result: {language: 'en'}, transcription: [{offsets: {from: 120, to: 910}, text: ' Local speech. '}]}));
`,
    );
    const path = join(options.directory, "input.wav");
    await writeFile(path, "fixture audio");
    const provider = whisperCppProvider(options);
    await expect(
      provider.transcribe({
        path,
        duration: 1,
        signal: new AbortController().signal,
      }),
    ).resolves.toEqual({
      text: "Local speech.",
      language: "en",
      segments: [{ start: 0.12, duration: 0.79, text: "Local speech." }],
    });
    expect(provider.availability().verified).toBe(true);
    const args: string[] = JSON.parse(
      await readFile(join(options.directory, "args.json"), "utf8"),
    );
    expect(args).toEqual(
      expect.arrayContaining([
        "-m",
        options.model,
        "-f",
        path,
        "-ng",
        "-t",
        "2",
        "-l",
        "auto",
        "-oj",
      ]),
    );
    expect(
      (await readdir(options.directory)).some((p) =>
        p.startsWith("recognition-"),
      ),
    ).toBe(false);
  });
  it("rejects malformed, oversized or impossible local output with a safe error", async () => {
    for (const data of [
      null,
      { transcription: [{ text: "missing times" }] },
      { transcription: [{ offsets: { from: -1, to: 500 }, text: "bad" }] },
      { transcription: [{ offsets: { from: 900, to: 500 }, text: "bad" }] },
      { transcription: [{ offsets: { from: 0, to: 9000 }, text: "bad" }] },
      { transcription: [], secret: "x".repeat(2 * 1024 * 1024) },
    ]) {
      const { options, input } = await responseFixture(data);
      await expect(
        whisperCppProvider(options).transcribe(input),
      ).rejects.toMatchObject({ code: "invalid_response" });
      expect(
        (await readdir(options.directory)).some((p) =>
          p.startsWith("recognition-"),
        ),
      ).toBe(false);
    }
  });
  it("reports engine failures safely and kills running inference on cancellation", async () => {
    const options = await installed();
    const path = join(options.directory, "input.wav");
    await writeFile(path, "fixture");
    await writeFile(
      options.binary,
      "#!/bin/sh\necho private-provider-diagnostic >&2\nexit 1\n",
    );
    await expect(
      whisperCppProvider(options).transcribe({
        path,
        duration: 1,
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({
      code: "local_engine_failed",
      message: expect.not.stringContaining("private-provider-diagnostic"),
    });
    const pidFile = join(options.directory, "pid");
    await writeFile(
      options.binary,
      `#!${process.execPath}
require('fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
setInterval(() => {}, 1000);
`,
    );
    const controller = new AbortController();
    const result = whisperCppProvider(options)
      .transcribe({ path, duration: 1, signal: controller.signal })
      .catch((e: unknown) => e);
    let pid = 0;
    await vi.waitFor(async () => {
      pid = Number(await readFile(pidFile, "utf8"));
      expect(pid).toBeGreaterThan(0);
    });
    controller.abort();
    expect(await result).toMatchObject({ name: "AbortError" });
    expect(() => process.kill(pid, 0)).toThrow();
    expect(
      (await readdir(options.directory)).some((p) =>
        p.startsWith("recognition-"),
      ),
    ).toBe(false);
  });
  it("selects local-only configuration with a conservative default and no Groq fallback", async () => {
    const options = await installed();
    const config = speechConfig({
      SPEECH_PROVIDER: "whisper.cpp",
      WHISPER_CPP_BINARY: options.binary,
      WHISPER_CPP_MODEL: options.model,
      GROQ_API_KEY: "must-not-be-used",
    });
    expect(config.provider.id).toBe("whisper.cpp");
    expect(config.provider.availability().available).toBe(true);
    expect(config.concurrency).toBe(1);
    expect(
      speechConfig({ SPEECH_PROVIDER: "whisper.cpp", SPEECH_CONCURRENCY: "2" })
        .concurrency,
    ).toBe(2);
    const unavailable = speechConfig({
      SPEECH_PROVIDER: "whisper.cpp",
      GROQ_API_KEY: "must-not-be-used",
    }).provider;
    expect(unavailable.availability().available).toBe(false);
    await expect(
      unavailable.transcribe({
        path: "/unused",
        duration: 1,
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ code: "provider_unavailable" });
    expect(speechConfig({ GROQ_API_KEY: "existing-key" }).concurrency).toBe(5);
  });
});
