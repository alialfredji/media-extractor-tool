import { z } from "zod";
import { groqProvider, type SpeechProvider } from "./provider";
import type { SpeechOptions } from "./jobs";
import { whisperCppProvider } from "./local";

export function speechConfig(env: NodeJS.ProcessEnv): SpeechOptions {
  const values = z
    .object({
      SPEECH_PROVIDER: z.string().default("groq"),
      SPEECH_CONCURRENCY: z.coerce
        .number()
        .int()
        .min(1)
        .max(20)
        .default(env.SPEECH_PROVIDER === "whisper.cpp" ? 1 : 5),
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
      ? groqProvider(env.GROQ_API_KEY)
      : values.SPEECH_PROVIDER === "whisper.cpp"
        ? whisperCppProvider({
            binary: env.WHISPER_CPP_BINARY,
            model: env.WHISPER_CPP_MODEL,
          })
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
    maxDuration: values.SPEECH_MAX_DURATION_SECONDS,
  };
}
