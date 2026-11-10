import { readFile } from "node:fs/promises";
import { z } from "zod";
import { segmentSchema } from "@extractor/contracts";

export class SpeechError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export interface SpeechProvider {
  id: string;
  model: string;
  availability(): {
    available: boolean;
    reason: string | null;
    verified?: boolean;
  };
  transcribe(input: {
    path: string;
    duration: number;
    language?: string;
    signal: AbortSignal;
  }): Promise<{
    text: string;
    language: string | null;
    segments: z.infer<typeof segmentSchema>[];
  }>;
}
const responseSchema = z.object({
  text: z.string().max(1_000_000),
  language: z.string().max(100).optional(),
  segments: z
    .array(
      z.object({
        start: z.number().finite().nonnegative(),
        end: z.number().finite().nonnegative(),
        text: z.string(),
        no_speech_prob: z.number().optional(),
      }),
    )
    .max(20_000)
    .optional(),
});

export function groqProvider(
  key: string | undefined,
  request = fetch,
): SpeechProvider {
  let verified = false;
  return {
    id: "groq",
    model: "whisper-large-v3-turbo",
    availability: () => ({
      available: Boolean(key?.trim()),
      reason: key?.trim()
        ? null
        : "Set GROQ_API_KEY on the server to enable speech transcription.",
      verified,
    }),
    async transcribe({ path, duration, language, signal }) {
      if (!key?.trim())
        throw new SpeechError(
          "missing_credentials",
          "Groq credentials are not configured.",
        );
      const bytes = await readFile(path);
      if (!bytes.length || bytes.length > 20 * 1024 * 1024)
        throw new SpeechError(
          "chunk_too_large",
          "The audio chunk exceeds the upload limit.",
        );
      signal.throwIfAborted();
      const body = new FormData();
      body.set("file", new Blob([bytes]), "audio.wav");
      body.set("model", "whisper-large-v3-turbo");
      body.set("response_format", "verbose_json");
      body.set("timestamp_granularities[]", "segment");
      body.set("temperature", "0");
      if (language) body.set("language", language);
      let response: Response;
      try {
        response = await request(
          "https://api.groq.com/openai/v1/audio/transcriptions",
          {
            method: "POST",
            headers: { Authorization: `Bearer ${key}` },
            body,
            signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]),
            redirect: "error",
          },
        );
      } catch {
        signal.throwIfAborted();
        throw new SpeechError(
          "provider_unreachable",
          "The speech provider could not be reached. Retry later.",
        );
      }
      if (!response.ok) {
        if ([401, 403].includes(response.status)) verified = false;
        await response.body?.cancel();
        const code = [401, 403].includes(response.status)
          ? "provider_unauthorized"
          : response.status === 429
            ? "provider_rate_limited"
            : "provider_rejected";
        throw new SpeechError(
          code,
          `Groq rejected transcription (HTTP ${response.status}). Check credentials, model access and account limits.`,
        );
      }
      const reader = response.body?.getReader();
      if (!reader)
        throw new SpeechError(
          "invalid_response",
          "The speech provider returned an empty response.",
        );
      const parts: Uint8Array[] = [];
      let size = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > 2 * 1024 * 1024)
            throw new SpeechError(
              "invalid_response",
              "The speech response exceeds its size limit.",
            );
          parts.push(value);
        }
      } finally {
        await reader.cancel().catch(() => undefined);
      }
      let data: z.infer<typeof responseSchema>;
      try {
        data = responseSchema.parse(
          JSON.parse(Buffer.concat(parts).toString("utf8")),
        );
      } catch {
        throw new SpeechError(
          "invalid_response",
          "The speech provider returned invalid transcript data.",
        );
      }
      const segments = (data.segments ?? []).filter(
        (s) => (s.no_speech_prob ?? 0) < 0.9 && s.text.trim(),
      );
      if (segments.some((s) => s.end < s.start || s.end > duration + 1))
        throw new SpeechError(
          "invalid_timing",
          "The speech provider returned invalid segment timing.",
        );
      // Do not manufacture segment times when the provider returns text only.
      const text = data.segments?.length
        ? segments.map((s) => s.text.trim()).join(" ")
        : data.text.trim();
      verified = true;
      return {
        text,
        language: data.language ?? language ?? null,
        segments: segments.map((s) => ({
          start: s.start,
          duration: s.end - s.start,
          text: s.text.trim(),
        })),
      };
    },
  };
}
