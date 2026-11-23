import { readFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import sharp from "sharp";
import type { AssetData } from "./service";

const exec = promisify(execFile);
const maxInlineBytes = 1024 * 1024;
export async function imagePreview(asset: AssetData) {
  const bytes =
    asset.kind === "bytes" ? asset.bytes : await readFile(asset.file.path);
  if (
    bytes.length <= maxInlineBytes &&
    ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(asset.mime)
  )
    return { bytes, mime: asset.mime, resized: false };
  // Bound decoder memory as well as output. Originals remain available via the
  // scoped media link; the model always receives actual pixels for inspection.
  const pipeline = sharp(bytes, {
    limitInputPixels: 40_000_000,
    animated: false,
  })
    .rotate()
    .resize(1568, 1568, { fit: "inside", withoutEnlargement: true });
  for (const quality of [80, 60, 40]) {
    const preview = await pipeline.clone().jpeg({ quality }).toBuffer();
    if (preview.length <= maxInlineBytes)
      return { bytes: preview, mime: "image/jpeg", resized: true };
  }
  throw new Error("Image preview exceeds its limit.");
}

/** Real properties of the prepared file plus three sampled frames. */
export async function videoPreview(asset: AssetData, signal: AbortSignal) {
  if (asset.kind !== "file") return { frames: [] };
  const options = { signal, timeout: 15_000, maxBuffer: maxInlineBytes };
  const { stdout } = await exec(
    "ffprobe",
    [
      "-v",
      "error",
      "-protocol_whitelist",
      "file",
      "-show_entries",
      "format=duration:stream=codec_type,width,height",
      "-of",
      "json",
      asset.file.path,
    ],
    options,
  );
  const probe = JSON.parse(stdout) as {
    format?: { duration?: string };
    streams?: Array<{ codec_type?: string; width?: number; height?: number }>;
  };
  const duration = Number(probe.format?.duration);
  if (!Number.isFinite(duration) || duration <= 0)
    throw new Error("Video duration unavailable.");
  const video = probe.streams?.find((stream) => stream.codec_type === "video");
  const media = {
    durationSeconds: Math.round(duration * 1000) / 1000,
    width: Number.isInteger(video?.width) ? video!.width! : null,
    height: Number.isInteger(video?.height) ? video!.height! : null,
    hasAudio: Boolean(
      probe.streams?.some((stream) => stream.codec_type === "audio"),
    ),
  };
  const frames = [];
  for (const fraction of [0.1, 0.5, 0.9]) {
    const seconds = Math.round(duration * fraction * 1000) / 1000;
    const { stdout: bytes } = await exec(
      "ffmpeg",
      [
        "-nostdin",
        "-v",
        "error",
        "-protocol_whitelist",
        "file",
        "-ss",
        String(seconds),
        "-i",
        asset.file.path,
        "-map",
        "0:v:0",
        "-frames:v",
        "1",
        "-vf",
        "scale=768:768:force_original_aspect_ratio=decrease",
        "-threads",
        "1",
        "-f",
        "image2pipe",
        "-c:v",
        "mjpeg",
        "pipe:1",
      ],
      { ...options, encoding: "buffer" },
    );
    if (!bytes.length) throw new Error("Video frame unavailable.");
    frames.push({ seconds, bytes });
  }
  return { frames, media };
}
