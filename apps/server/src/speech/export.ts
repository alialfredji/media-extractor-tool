import type { Transcription } from "@extractor/contracts";
import { SpeechError } from "./provider";
export function exportTranscript(
  job: Transcription,
  format: "text" | "srt" | "vtt",
) {
  if (!job.text)
    throw new SpeechError(
      "transcript_unavailable",
      "This job has no transcript text to export.",
    );
  if (format === "text")
    return { id: job.id, format, mime: "text/plain", text: job.text };
  if (!job.segments.length)
    throw new SpeechError(
      "timing_unavailable",
      "This transcript has no genuine segment timings. Export plain text instead.",
    );
  const clock = (seconds: number) => {
    const ms = Math.round(seconds * 1000);
    return `${String(Math.floor(ms / 3600000)).padStart(2, "0")}:${String(Math.floor(ms / 60000) % 60).padStart(2, "0")}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}${format === "srt" ? "," : "."}${String(ms % 1000).padStart(3, "0")}`;
  };
  const cues = job.segments
    .map(
      (s, i) =>
        `${i + 1}\n${clock(s.start)} --> ${clock(s.start + s.duration)}\n${s.text.replace(/\r?\n/g, " ").replaceAll("-->", "→")}`,
    )
    .join("\n\n");
  return {
    id: job.id,
    format,
    mime: format === "vtt" ? "text/vtt" : "application/x-subrip",
    text: `${format === "vtt" ? "WEBVTT\n\n" : ""}${cues}\n`,
  };
}
