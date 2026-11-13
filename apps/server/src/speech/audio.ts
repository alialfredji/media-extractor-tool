import { lstat, realpath, unlink } from "node:fs/promises";
import { join, sep } from "node:path";
import { runMediaCommand } from "@extractor/youtube";
import { SpeechError } from "./provider";
import {
  createSpeechDetector,
  groupSpeechWindows,
  maxChunkSeconds,
  speechSampleRate,
} from "./vad";

export const maxSpeechWindows = 480;

export interface AudioChunk {
  path: string;
  offset: number;
  duration: number;
}
export async function prepareAudio(
  path: string,
  duration: number,
  directory: string,
  signal: AbortSignal,
): Promise<AudioChunk[]> {
  const root = await realpath(directory);
  if (!(await realpath(path)).startsWith(`${root}${sep}`))
    throw new SpeechError(
      "invalid_audio",
      "Audio containment validation failed.",
    );
  const chunks: AudioChunk[] = [];
  const detector = await createSpeechDetector();
  for (let offset = 0; offset < duration; offset += maxChunkSeconds) {
    signal.throwIfAborted();
    const length = Math.min(maxChunkSeconds, duration - offset);
    const output = join(root, "decoded.wav");
    await runMediaCommand(
      "ffmpeg",
      [
        "-nostdin",
        "-v",
        "error",
        "-protocol_whitelist",
        "file",
        "-ss",
        String(offset),
        "-i",
        path,
        "-t",
        String(length),
        "-map",
        "0:a:0",
        "-vn",
        "-ar",
        String(speechSampleRate),
        "-ac",
        "1",
        "-c:a",
        "pcm_s16le",
        "-fs",
        String(20 * 1024 * 1024),
        "-y",
        output,
      ],
      { signal, timeout: 120_000 },
    );
    const info = await lstat(output);
    if (
      !info.isFile() ||
      info.isSymbolicLink() ||
      info.size < 44 ||
      info.size >= 20 * 1024 * 1024
    )
      throw new SpeechError(
        "invalid_audio",
        "Audio preparation failed its size or file checks.",
      );
    const probe = JSON.parse(
      await runMediaCommand(
        "ffprobe",
        [
          "-v",
          "error",
          "-protocol_whitelist",
          "file",
          "-show_format",
          "-of",
          "json",
          output,
        ],
        { signal },
      ),
    );
    const actual = Number(probe.format?.duration);
    if (
      !Number.isFinite(actual) ||
      actual <= 0 ||
      Math.abs(actual - length) > 0.5
    )
      throw new SpeechError(
        "invalid_audio",
        "Audio preparation produced an incomplete chunk.",
      );
    const { samples, sampleRate } = detector.readWave(output);
    if (sampleRate !== speechSampleRate || !samples.length)
      throw new SpeechError(
        "invalid_audio",
        "The prepared audio could not be read.",
      );
    // Isolated words lose language/context and trigger many tiny cloud calls.
    // Keep nearby speech and its real pauses together, excluding long gaps and
    // entirely non-speech chunks. Offsets and budget include those retained pauses.
    const windows = groupSpeechWindows(await detector.detect(samples, signal));
    // Replace the decoded chunk with disjoint windows so scratch usage stays bounded.
    await unlink(output);
    if (chunks.length + windows.length > maxSpeechWindows)
      throw new SpeechError(
        "speech_window_limit",
        "This audio has too many separate speech windows to transcribe.",
      );
    for (const { start, end } of windows) {
      signal.throwIfAborted();
      const path = join(root, `speech-${chunks.length}.wav`);
      if (
        !detector.writeWave(path, {
          samples: samples.subarray(start, end),
          sampleRate,
        })
      )
        throw new SpeechError(
          "invalid_audio",
          "A speech window could not be written.",
        );
      chunks.push({
        path,
        offset: offset + start / sampleRate,
        duration: (end - start) / sampleRate,
      });
    }
  }
  return chunks;
}
