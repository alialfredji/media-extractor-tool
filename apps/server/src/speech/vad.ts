import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { setImmediate } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { SpeechError } from "./provider";

export const speechSampleRate = 16_000;
export const maxChunkSeconds = 300;
const model = fileURLToPath(
  new URL("./models/silero-vad-v5.onnx", import.meta.url),
);
const modelHash =
  "6b99cbfd39246b6706f98ec13c7c50c6b299181f2474fa05cbc8046acc274396";

interface Wave {
  samples: Float32Array;
  sampleRate: number;
}

interface Detector {
  acceptWaveform(samples: Float32Array): void;
  isEmpty(): boolean;
  front(): { start: number; samples: Float32Array };
  pop(): void;
  flush(): void;
  reset(): void;
}

// The native package exposes JSDoc types. Declare only the calls used here.
interface Sherpa {
  Vad: new (
    config: {
      sileroVad: {
        model: string;
        threshold: number;
        minSpeechDuration: number;
        minSilenceDuration: number;
        maxSpeechDuration: number;
        windowSize: number;
      };
      sampleRate: number;
      numThreads: number;
    },
    bufferSeconds: number,
  ) => Detector;
  readWave(path: string): Wave;
  writeWave(path: string, wave: Wave): boolean;
}

export interface SpeechWindow {
  start: number;
  end: number;
}

export function groupSpeechWindows(windows: SpeechWindow[]): SpeechWindow[] {
  const grouped: SpeechWindow[] = [];
  for (const window of windows) {
    const previous = grouped.at(-1);
    if (
      previous &&
      window.start - previous.end <= 10 * speechSampleRate &&
      window.end - previous.start <= maxChunkSeconds * speechSampleRate
    ) {
      previous.end = Math.max(previous.end, window.end);
    } else {
      grouped.push({ ...window });
    }
  }
  return grouped;
}

export async function createSpeechDetector() {
  try {
    // Keep caption-only extraction available when the native addon cannot load.
    const sherpa = createRequire(import.meta.url)("sherpa-onnx-node") as Sherpa;
    const hash = createHash("sha256")
      .update(await readFile(model))
      .digest("hex");
    if (hash !== modelHash) throw new Error("Invalid speech model checksum");
    const detector = new sherpa.Vad(
      {
        sileroVad: {
          model,
          threshold: 0.5,
          minSpeechDuration: 0.25,
          minSilenceDuration: 1,
          maxSpeechDuration: maxChunkSeconds + 1,
          windowSize: 512,
        },
        sampleRate: speechSampleRate,
        numThreads: 1,
      },
      maxChunkSeconds + 2,
    );
    return {
      readWave: sherpa.readWave,
      writeWave: sherpa.writeWave,
      async detect(samples: Float32Array, signal: AbortSignal) {
        const windows: SpeechWindow[] = [];
        const padding = Math.round(speechSampleRate * 0.2);
        detector.reset();
        const collectWindows = () => {
          while (!detector.isEmpty()) {
            const segment = detector.front();
            detector.pop();
            const start = Math.max(0, segment.start - padding);
            const end = Math.min(
              samples.length,
              segment.start + segment.samples.length + padding,
            );
            if (end <= start) continue;
            const previous = windows.at(-1);
            if (previous && start <= previous.end) {
              previous.end = Math.max(previous.end, end);
            } else {
              windows.push({ start, end });
            }
          }
        };
        try {
          // Work in one-second batches so requests and cancellation stay responsive.
          const batch = 32 * 512;
          for (let start = 0; start < samples.length; start += batch) {
            signal.throwIfAborted();
            detector.acceptWaveform(samples.subarray(start, start + batch));
            collectWindows();
            await setImmediate(undefined, { signal });
          }
          detector.flush();
          collectWindows();
          return windows;
        } catch {
          signal.throwIfAborted();
          throw new SpeechError(
            "speech_detection_failed",
            "The local speech detector could not analyze the audio.",
          );
        }
      },
    };
  } catch {
    throw new SpeechError(
      "speech_detection_failed",
      "The local speech detector could not start.",
    );
  }
}
