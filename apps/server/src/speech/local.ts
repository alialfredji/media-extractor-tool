import { SpeechError, type SpeechProvider } from "./provider";
import { accessSync, constants, statSync } from "node:fs";
import { basename, isAbsolute } from "node:path";
import { dirname, join } from "node:path";
import { lstat, mkdtemp, readFile, rm } from "node:fs/promises";
import { runMediaCommand } from "@extractor/youtube";
import { z } from "zod";

const localResult = z.object({
  result: z.object({ language: z.string().max(100) }).optional(),
  transcription: z
    .array(
      z.object({
        offsets: z.object({
          from: z.number().finite().nonnegative(),
          to: z.number().finite().nonnegative(),
        }),
        text: z.string().max(1_000_000),
      }),
    )
    .max(20_000),
});

export function whisperCppProvider(options: {
  binary?: string;
  model?: string;
}): SpeechProvider {
  let verified = false;
  const availableFile = (path: string | undefined, mode: number) => {
    try {
      if (!path || !isAbsolute(path)) return false;
      accessSync(path, mode);
      const stat = statSync(path);
      return stat.isFile() && stat.size > 0;
    } catch {
      return false;
    }
  };
  const availability = () => ({
    available:
      availableFile(options.binary, constants.X_OK) &&
      availableFile(options.model, constants.R_OK),
    reason: !availableFile(options.binary, constants.X_OK)
      ? "Set WHISPER_CPP_BINARY to an executable local whisper-cli. No cloud fallback is enabled."
      : !availableFile(options.model, constants.R_OK)
        ? "Set WHISPER_CPP_MODEL to a readable, nonempty local GGML model. No cloud fallback is enabled."
        : null,
    verified,
  });
  return {
    id: "whisper.cpp",
    model: options.model ? basename(options.model) : "unavailable",
    availability,
    async transcribe({ path, duration, language, signal }) {
      const state = availability();
      if (!state.available)
        throw new SpeechError("provider_unavailable", state.reason!);
      signal.throwIfAborted();
      const directory = await mkdtemp(join(dirname(path), "recognition-"));
      try {
        const output = join(directory, "result");
        await runMediaCommand(
          options.binary!,
          [
            "-m",
            options.model!,
            "-f",
            path,
            "-ng",
            "-t",
            "2",
            "-l",
            language ?? "auto",
            "-oj",
            "-of",
            output,
          ],
          {
            signal,
            timeout: 300_000,
            env: {
              PATH: process.env.PATH,
              HOME: process.env.HOME,
              TMPDIR: process.env.TMPDIR,
            },
          },
        );
        let data: z.infer<typeof localResult>;
        try {
          const info = await lstat(output + ".json");
          if (
            !info.isFile() ||
            info.isSymbolicLink() ||
            info.size > 2 * 1024 * 1024
          )
            throw new Error("Invalid result file");
          data = localResult.parse(
            JSON.parse(await readFile(output + ".json", "utf8")),
          );
          if (
            data.transcription.some(
              (s) =>
                s.offsets.to < s.offsets.from ||
                s.offsets.to / 1000 > duration + 1,
            )
          )
            throw new Error("Invalid timing");
        } catch {
          throw new SpeechError(
            "invalid_response",
            "The local engine returned invalid transcript data or timing.",
          );
        }
        const segments = data.transcription
          .filter((s) => s.text.trim())
          .map((segment) => ({
            start: segment.offsets.from / 1000,
            duration: (segment.offsets.to - segment.offsets.from) / 1000,
            text: segment.text.trim(),
          }));
        verified = true;
        return {
          text: segments.map((s) => s.text).join(" "),
          language: data.result?.language ?? language ?? null,
          segments,
        };
      } catch (error) {
        verified = false;
        signal.throwIfAborted();
        if (error instanceof SpeechError) throw error;
        throw new SpeechError(
          "local_engine_failed",
          "The local engine failed or exceeded its time limit. Check the installed executable and model. No cloud fallback is enabled.",
        );
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    },
  };
}
