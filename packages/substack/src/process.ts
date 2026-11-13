import { spawn } from "node:child_process";
export async function checkDependencies() {
  return new Promise<
    Record<string, { available: boolean; version: string | null }>
  >((accept) => {
    const child = spawn("ffprobe", ["-version"], {
      stdio: ["ignore", "pipe", "ignore"],
    });
    let text = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
    child.stdout.on("data", (b) => {
      if (text.length < 1000) text += b.toString();
    });
    child.on("error", () => {
      clearTimeout(timer);
      accept({ ffprobe: { available: false, version: null } });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      accept({
        ffprobe: {
          available: code === 0,
          version: code === 0 ? text.split("\n")[0] : null,
        },
      });
    });
  });
}
export function probe(
  path: string,
  signal?: AbortSignal,
): Promise<{
  duration: number;
  hasAudio: boolean;
  width: number | null;
  height: number | null;
  codecs: string;
  format: string;
}> {
  return new Promise((accept, reject) => {
    const child = spawn(
      "ffprobe",
      [
        "-protocol_whitelist",
        "file,pipe",
        "-format_whitelist",
        "mov,mp3",
        "-v",
        "error",
        "-show_streams",
        "-show_format",
        "-of",
        "json",
        path,
      ],
      { signal, stdio: ["ignore", "pipe", "pipe"] },
    );
    let output = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), 15000);
    child.stdout.on("data", (b) => {
      output += b;
      if (output.length > 100000) child.kill("SIGKILL");
    });
    child.on("error", reject);
    child.on("close", (code) => {
      clearTimeout(timer);
      try {
        if (code !== 0) throw new Error("Media could not be probed.");
        const d = JSON.parse(output),
          streams = d.streams ?? [],
          v = streams.find(
            (s: { codec_type: string }) => s.codec_type === "video",
          );
        accept({
          duration: Number(d.format?.duration) || 0,
          format: String(d.format?.format_name ?? ""),
          hasAudio: streams.some(
            (s: { codec_type: string }) => s.codec_type === "audio",
          ),
          width: v?.width ?? null,
          height: v?.height ?? null,
          codecs: streams
            .map((s: { codec_name: string }) => s.codec_name)
            .join(","),
        });
      } catch (e) {
        reject(e);
      }
    });
  });
}
