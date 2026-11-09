import { lstat, realpath, readFile } from "node:fs/promises";
import { join, sep } from "node:path";
import { runMediaCommand } from "@extractor/youtube";
import { SpeechError } from "./provider";

export interface AudioChunk {
  path: string;
  offset: number;
  duration: number;
  silent: boolean;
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
  for (let offset = 0; offset < duration; offset += 300) {
    signal.throwIfAborted();
    const length = Math.min(300, duration - offset);
    const output = join(root, `chunk-${chunks.length}.wav`);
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
        "16000",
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
    // Digital silence needs no cloud upload. Non-silent audio is left to the speech
    // model; a music/noise track is not automatically labelled speech or silence.
    const wav = await readFile(output);
    let cursor = 12;
    let silent = false;
    while (cursor + 8 <= wav.length) {
      const size = wav.readUInt32LE(cursor + 4);
      if (wav.toString("ascii", cursor, cursor + 4) === "data") {
        silent = size > 0;
        for (
          let i = cursor + 8;
          i + 1 < Math.min(cursor + 8 + size, wav.length);
          i += 2
        ) {
          if (wav.readInt16LE(i) !== 0) {
            silent = false;
            break;
          }
        }
        break;
      }
      cursor += 8 + size + (size % 2);
    }
    chunks.push({ path: output, offset, duration: actual, silent });
  }
  return chunks;
}
