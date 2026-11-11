import { z } from "zod";
import { openSync, readSync, closeSync } from "node:fs";
import { isAbsolute } from "node:path";
import { groqProvider, type SpeechProvider } from "./provider";
import type { SpeechOptions } from "./jobs";

export function speechConfig(env: NodeJS.ProcessEnv): SpeechOptions {
  let key = env.GROQ_API_KEY;
  if (env.GROQ_API_KEY_FILE) {
    if (key)
      throw new Error("Configure only one server speech credential source.");
    let descriptor: number | undefined;
    try {
      descriptor = openSync(env.GROQ_API_KEY_FILE, "r");
      const buffer = Buffer.alloc(1025);
      const length = readSync(descriptor, buffer, 0, buffer.length, 0);
      if (length > 1024) throw new Error();
      key = buffer.subarray(0, length).toString("utf8").trim();
    } catch {
      throw new Error("The server speech credential file could not be loaded.");
    } finally {
      if (descriptor !== undefined) closeSync(descriptor);
    }
  }
  const values = z
    .object({
      SPEECH_PROVIDER: z.string().default("groq"),
      SPEECH_BUDGET_DIR: z.string().refine(isAbsolute).optional(),
      SPEECH_CONCURRENCY: z.coerce.number().int().min(1).max(20).default(5),
      SPEECH_DAILY_BUDGET_USD: z.coerce.number().min(0).max(100).default(1),
      SPEECH_MAX_DURATION_SECONDS: z.coerce
        .number()
        .int()
        .min(1)
        .max(14400)
        .default(3600),
    })
    .parse(env);
  const provider: SpeechProvider =
    values.SPEECH_PROVIDER === "groq"
      ? groqProvider(key, undefined, env.EXTRACTOR_EGRESS_PROXY)
      : {
          id: values.SPEECH_PROVIDER,
          model: "unavailable",
          availability: () => ({
            available: false,
            reason:
              "The selected speech provider is not installed. No cloud fallback is enabled.",
          }),
          async transcribe() {
            throw new Error("Provider unavailable");
          },
        };
  return {
    provider,
    concurrency: values.SPEECH_CONCURRENCY,
    dailyBudgetUsd: values.SPEECH_DAILY_BUDGET_USD,
    budgetDir: values.SPEECH_BUDGET_DIR,
    maxDuration: values.SPEECH_MAX_DURATION_SECONDS,
  };
}
