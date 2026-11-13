import { spawn } from "node:child_process";
export function probe(
  path: string,
  signal?: AbortSignal,
): Promise<{
  duration: number;
  hasAudio: boolean;
  width: number | null;
  height: number | null;
  codecs: string;
}> {
  return new Promise((accept, reject) => {
    const child = spawn(
      "ffprobe",
      ["-v", "error", "-show_streams", "-show_format", "-of", "json", path],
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
