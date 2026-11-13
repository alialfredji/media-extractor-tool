import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { connect, type Socket } from "node:net";
import {
  mkdir,
  mkdtemp,
  readdir,
  realpath,
  rename,
  rm,
  stat,
  lstat,
} from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import type { FileInfo } from "@extractor/contracts";
import { identifyYouTubeUrl } from "./index";
import {
  resolvePublic,
  validateHost,
  egressProxy,
  proxyTunnel,
} from "./network";

export async function run(
  command: string,
  args: string[],
  options: {
    signal?: AbortSignal;
    timeout?: number;
    env?: NodeJS.ProcessEnv;
    onData?: (data: string) => void;
  } = {},
): Promise<string> {
  options.signal?.throwIfAborted();
  return new Promise((accept, reject) => {
    const child = spawn(command, args, {
      shell: false,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: options.env,
    });
    let output = "";
    let stderr = "";
    let failure: Error | undefined;
    const kill = () => {
      try {
        if (child.pid) process.kill(-child.pid, "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
    };
    const abort = () => {
      failure = new Error("Video operation cancelled.");
      kill();
    };
    const timer = setTimeout(() => {
      failure = new Error("Video operation timed out.");
      kill();
    }, options.timeout ?? 20_000);
    options.signal?.addEventListener("abort", abort, { once: true });
    if (options.signal?.aborted) abort();
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (data: string) => {
      if (output.length + data.length > 128_000) {
        failure = new Error("Subprocess output limit exceeded.");
        kill();
      } else output += data;
      options.onData?.(data);
    });
    child.stderr.on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-16_384);
    });
    const cleanup = () => {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", abort);
    };
    child.on("error", (error) => {
      cleanup();
      reject(
        new Error(
          `${command} could not start: ${"code" in error ? error.code : "unknown"}. Install the required binary and retry.`,
        ),
      );
    });
    child.on("close", (code) => {
      cleanup();
      const reason = /requested format is not available/i.test(stderr)
        ? "A compatible MP4 format was not available."
        : /sign in|confirm you.re not a bot/i.test(stderr)
          ? "YouTube requires authentication or blocked this request."
          : /HTTP Error 403/i.test(stderr)
            ? "YouTube denied the media request (HTTP 403)."
            : /HTTP Error 429/i.test(stderr)
              ? "YouTube rate limited the request (HTTP 429)."
              : /unsupported option|no such option|unrecognized argument/i.test(
                    stderr,
                  )
                ? "The installed binary does not support the required options; update it."
                : "The source may be blocked or unavailable.";
      if (failure) reject(failure);
      else if (code !== 0)
        reject(
          new Error(`${command} failed (exit ${code ?? "unknown"}). ${reason}`),
        );
      else accept(output);
    });
  });
}
export async function checkDependencies(): Promise<
  Record<string, { available: boolean; version: string | null }>
> {
  const names = ["yt-dlp", "ffmpeg", "ffprobe"];
  return Object.fromEntries(
    await Promise.all(
      names.map(async (name) => {
        try {
          const version = await run(name, [
            name === "yt-dlp" ? "--version" : "-version",
          ]);
          return [
            name,
            { available: true, version: version.split("\n")[0].slice(0, 200) },
          ];
        } catch {
          return [name, { available: false, version: null }];
        }
      }),
    ),
  );
}

/** Resolve audio from a validated YouTube identity through the existing egress guard. */
export async function acquireAudio(options: {
  url: string;
  assetId: string;
  outputDir: string;
  signal: AbortSignal;
  maxBytes: number;
  maxDuration: number;
}): Promise<{ path: string | null; duration: number; hasAudio: boolean }> {
  const failure = (code: string, message: string) =>
    Object.assign(new Error(message), { code });
  const identity = identifyYouTubeUrl(options.url);
  if (identity.kind === "post")
    throw new Error("Community posts have no root audio.");
  options.signal.throwIfAborted();
  const root = await realpath(options.outputDir);
  const temporary = await mkdtemp(join(root, ".audio-"));
  const controller = new AbortController();
  const signal = AbortSignal.any([
    options.signal,
    controller.signal,
    AbortSignal.timeout(5 * 60_000),
  ]);
  const proxy = await startDownloadProxy(options.maxBytes, signal);
  let monitoring = false;
  let exceededSize = false;
  const monitor = setInterval(() => {
    if (monitoring) return;
    monitoring = true;
    void directorySize(temporary)
      .then((size) => {
        if (size > options.maxBytes) {
          exceededSize = true;
          controller.abort();
        }
      })
      .catch(() => controller.abort())
      .finally(() => {
        monitoring = false;
      });
  }, 100);
  try {
    const args = downloadArgs(
      `https://www.youtube.com/watch?v=${identity.objectId}`,
      join(temporary, "audio.%(ext)s"),
      proxy.url,
      options.maxBytes,
    );
    args[args.indexOf("--format") + 1] =
      "bestaudio[protocol=https]/best[protocol=https]/bestvideo[protocol=https]";
    // Probe duration before downloading. The byte/time boundary remains enforced even
    // when provider duration is absent or inaccurate; FFprobe verifies it afterwards.
    args.splice(
      args.indexOf("--"),
      0,
      "--match-filters",
      `duration<=?${options.maxDuration}`,
      "--break-on-reject",
      "--no-simulate",
    );
    const output = await run("yt-dlp", args, {
      signal,
      timeout: 5 * 60_000,
      env: {
        ...process.env,
        HTTP_PROXY: proxy.url,
        HTTPS_PROXY: proxy.url,
        ALL_PROXY: proxy.url,
        http_proxy: proxy.url,
        https_proxy: proxy.url,
        all_proxy: proxy.url,
        NO_PROXY: "",
        no_proxy: "",
      },
    });
    if (/larger than max-filesize|larger than maximum/i.test(output))
      throw failure(
        "audio_too_large",
        "Audio exceeds the acquisition byte limit.",
      );
    signal.throwIfAborted();
    const candidates = (await readdir(temporary)).filter((name) =>
      /^audio\.(?:m4a|webm|mp4|mkv|ogg|mp3|opus|wav|flac)$/.test(name),
    );
    if (candidates.length !== 1)
      throw new Error(
        "Audio source is unavailable or exceeds the duration limit.",
      );
    const path = join(temporary, candidates[0]);
    const info = await lstat(path);
    if (info.size > options.maxBytes)
      throw failure(
        "audio_too_large",
        "Audio exceeds the acquisition byte limit.",
      );
    if (
      !info.isFile() ||
      info.isSymbolicLink() ||
      !info.size ||
      info.size > options.maxBytes ||
      !(await realpath(path)).startsWith(`${temporary}${sep}`)
    )
      throw new Error("Audio output failed path or size validation.");
    const probe = JSON.parse(
      await run(
        "ffprobe",
        [
          "-v",
          "error",
          "-protocol_whitelist",
          "file",
          "-show_format",
          "-show_streams",
          "-of",
          "json",
          path,
        ],
        { signal },
      ),
    );
    const hasAudio = Boolean(
      probe.streams?.some(
        (s: { codec_type?: string }) => s.codec_type === "audio",
      ),
    );
    const duration = Number(probe.format?.duration);
    if (
      !Number.isFinite(duration) ||
      duration <= 0 ||
      duration > options.maxDuration
    )
      throw failure(
        "duration_limit",
        "Audio duration is invalid or exceeds the duration limit.",
      );
    if (!hasAudio) return { path: null, duration, hasAudio: false };
    const destination = join(root, "source-media");
    await rename(path, destination);
    return { path: destination, duration, hasAudio: true };
  } catch (error) {
    if (exceededSize)
      throw failure(
        "audio_too_large",
        "Audio exceeds the acquisition byte limit.",
      );
    if (error instanceof Error && /exit 101/.test(error.message))
      throw failure("duration_limit", "Audio exceeds the duration limit.");
    throw error;
  } finally {
    clearInterval(monitor);
    controller.abort();
    await proxy.close();
    await rm(temporary, { recursive: true, force: true });
  }
}
export async function startDownloadProxy(
  maxBytes: number,
  signal: AbortSignal,
  validateDestination: (value: string) => URL = (value) =>
    validateHost(value, "download"),
) {
  const sockets = new Set<Socket>();
  let total = 0;
  const server = createServer((_request, response) => {
    response.writeHead(403);
    response.end();
  });
  const closeSockets = () => {
    for (const socket of sockets) socket.destroy();
  };
  signal.addEventListener("abort", closeSockets, { once: true });
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.setTimeout(20_000, () => socket.destroy());
  });
  server.on("connect", (request, client, head) => {
    void (async () => {
      try {
        signal.throwIfAborted();
        const authority = request.url ?? "";
        if (!/^[A-Za-z0-9.-]+:443$/.test(authority))
          throw new Error("HTTPS tunnels only.");
        const url = validateDestination(`https://${authority}`);
        const proxy = egressProxy();
        const addresses = proxy
          ? []
          : await resolvePublic(url.hostname, signal);
        signal.throwIfAborted();
        if (client.destroyed) return;
        const upstream = proxy
          ? await proxyTunnel(proxy, authority, signal)
          : connect({
              host: addresses[0].address,
              family: addresses[0].family,
              port: 443,
            });
        sockets.add(upstream);
        upstream.on("close", () => sockets.delete(upstream));
        upstream.on("error", () => client.destroy());
        client.on("error", () => upstream.destroy());
        client.on("close", () => upstream.destroy());
        upstream.on("close", () => client.destroy());
        upstream.setTimeout(20_000, () => upstream.destroy());
        upstream.on("data", (chunk) => {
          total += chunk.length;
          if (total > maxBytes) closeSockets();
        });
        const establish = () => {
          if (signal.aborted) {
            upstream.destroy();
            return;
          }
          client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
          if (head.length) upstream.write(head);
          client.pipe(upstream);
          upstream.pipe(client);
        };
        if (proxy) establish();
        else upstream.on("connect", establish);
      } catch {
        client.destroy();
      }
    })();
  });
  await new Promise<void>((accept, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => accept());
  });
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Could not bind the download network guard.");
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: async () => {
      signal.removeEventListener("abort", closeSockets);
      closeSockets();
      await new Promise<void>((accept) => server.close(() => accept()));
    },
  };
}
async function directorySize(directory: string): Promise<number> {
  let size = 0;
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isSymbolicLink() || entry.isDirectory())
      throw new Error("Unexpected video output.");
    const info = await stat(path).catch(() => null);
    size += info?.size ?? 0;
  }
  return size;
}
export function downloadArgs(
  url: string,
  output: string,
  proxy: string,
  maxBytes: number,
  quality: "best" | "480p" | "720p" | "1080p" = "best",
): string[] {
  const heights = { "480p": 480, "720p": 720, "1080p": 1080 };
  if (quality !== "best" && !Object.hasOwn(heights, quality))
    throw new Error("Unsupported video quality.");
  return [
    "--ignore-config",
    "--no-plugin-dirs",
    "--no-playlist",
    "--no-warnings",
    "--no-js-runtimes",
    "--js-runtimes",
    `node:${process.execPath}`,
    "--no-remote-components",
    "--socket-timeout",
    "15",
    "--retries",
    "1",
    "--fragment-retries",
    "1",
    "--proxy",
    proxy,
    "--no-geo-bypass",
    "--max-filesize",
    String(maxBytes),
    "--concurrent-fragments",
    "1",
    "--downloader",
    "native",
    "--format",
    "bestvideo[protocol=https]+bestaudio[protocol=https]/best[protocol=https]",
    "--format-sort",
    `${quality === "best" ? "res" : `res:${heights[quality]}`},vcodec:h264,acodec:aac`,
    "--merge-output-format",
    "mkv",
    "--no-part",
    "--progress",
    "--newline",
    "--progress-template",
    "download:%(progress._percent_str)s",
    "--output",
    output,
    "--",
    url,
  ];
}
export async function downloadVideo(options: {
  url: string;
  outputDir: string;
  signal?: AbortSignal;
  maxBytes?: number;
  quality?: "best" | "480p" | "720p" | "1080p";
  onProgress?: (progress: number | null) => void;
}): Promise<FileInfo> {
  const identity = identifyYouTubeUrl(options.url);
  if (identity.kind === "post")
    throw new Error("Community posts have no root video.");
  options.signal?.throwIfAborted();
  const maxBytes = Math.min(
    options.maxBytes ?? 512 * 1024 * 1024,
    1024 * 1024 * 1024,
  );
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1)
    throw new Error("Invalid download size limit.");
  const deps = await checkDependencies();
  for (const [name, dependency] of Object.entries(deps))
    if (!dependency.available)
      throw new Error(
        `Install ${name} and make it available on PATH to download videos.`,
      );
  const root = resolve(options.outputDir);
  await mkdir(root, { recursive: true, mode: 0o700 });
  const trustedRoot = await realpath(root);
  const temporary = await mkdtemp(join(trustedRoot, ".youtube-"));
  const controller = new AbortController();
  const signal = options.signal
    ? AbortSignal.any([
        options.signal,
        controller.signal,
        AbortSignal.timeout(5 * 60_000),
      ])
    : AbortSignal.any([controller.signal, AbortSignal.timeout(5 * 60_000)]);
  const proxy = await startDownloadProxy(maxBytes, signal);
  let monitorBusy = false;
  let limitFailure = false;
  const monitor = setInterval(() => {
    if (monitorBusy) return;
    monitorBusy = true;
    void directorySize(temporary)
      .then((size) => {
        if (size > maxBytes * 2) {
          limitFailure = true;
          controller.abort();
        }
      })
      .catch(() => {
        limitFailure = true;
        controller.abort();
      })
      .finally(() => {
        monitorBusy = false;
      });
  }, 100);
  try {
    options.onProgress?.(null);
    // yt-dlp's native HTTPS downloader uses this guarded proxy for metadata,
    // redirects and media. Native HTTPS-only formats avoid ffmpeg network inputs.
    const args = downloadArgs(
      `https://www.youtube.com/watch?v=${identity.objectId}`,
      join(temporary, "video.%(ext)s"),
      proxy.url,
      maxBytes,
      options.quality,
    );
    const env = {
      ...process.env,
      HTTP_PROXY: proxy.url,
      HTTPS_PROXY: proxy.url,
      ALL_PROXY: proxy.url,
      http_proxy: proxy.url,
      https_proxy: proxy.url,
      all_proxy: proxy.url,
      NO_PROXY: "",
      no_proxy: "",
    };
    await run("yt-dlp", args, {
      signal,
      timeout: 5 * 60_000,
      env,
      onData: (chunk) => {
        const matches = [...chunk.matchAll(/(?:^|\n)\s*(\d+(?:\.\d+)?)%/g)];
        const match = matches.at(-1);
        if (match) options.onProgress?.(Math.min(99, Number(match[1])));
      },
    });
    signal.throwIfAborted();
    const candidates = (await readdir(temporary)).filter((name) =>
      /^video\.(?:mp4|mkv|webm)$/.test(name),
    );
    if (candidates.length !== 1)
      throw new Error(
        "Video acquisition did not produce one supported media file.",
      );
    let candidate = join(temporary, candidates[0]);
    let info = await lstat(candidate);
    if (
      !info.isFile() ||
      info.isSymbolicLink() ||
      info.size > maxBytes ||
      info.size === 0 ||
      !(await realpath(candidate)).startsWith(`${temporary}${sep}`)
    )
      throw new Error("Video output failed path or size validation.");
    let probe = JSON.parse(
      await run(
        "ffprobe",
        [
          "-v",
          "error",
          "-protocol_whitelist",
          "file,crypto,data",
          "-show_format",
          "-show_streams",
          "-of",
          "json",
          candidate,
        ],
        { signal },
      ),
    );
    let video = probe.streams?.find(
      (stream: any) => stream.codec_type === "video",
    );
    if (!video) throw new Error("Downloaded output contains no video stream.");
    const cap =
      options.quality && options.quality !== "best"
        ? Number(options.quality.slice(0, -1))
        : null;
    // yt-dlp's `res` sorts by the shorter edge, including portrait Shorts.
    // Its fallback may exceed the preferred value if every source is larger;
    // reject that fallback rather than returning an incorrectly labelled file.
    if (
      cap &&
      (!Number.isFinite(video.height) ||
        !Number.isFinite(video.width) ||
        Math.min(video.width, video.height) > cap)
    )
      throw new Error(
        "No source format fits the requested resolution cap; choose a higher quality.",
      );
    const audio = probe.streams?.find(
      (stream: any) => stream.codec_type === "audio",
    );
    const transcode =
      video.codec_name !== "h264" || (audio && audio.codec_name !== "aac");
    if (transcode || !String(probe.format?.format_name ?? "").includes("mp4")) {
      const sourceDuration = Number(probe.format?.duration);
      const prepared = join(temporary, "prepared.mp4");
      await run(
        "ffmpeg",
        [
          "-nostdin",
          "-v",
          "error",
          "-protocol_whitelist",
          "file",
          "-i",
          candidate,
          "-map",
          "0:v:0",
          "-map",
          "0:a:0?",
          ...(transcode
            ? [
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-crf",
                "23",
                "-pix_fmt",
                "yuv420p",
                "-vf",
                "scale=trunc(iw/2)*2:trunc(ih/2)*2",
                "-c:a",
                "aac",
                "-b:a",
                "128k",
              ]
            : ["-c", "copy"]),
          "-movflags",
          "+faststart",
          "-fs",
          String(maxBytes),
          "-y",
          prepared,
        ],
        { signal, timeout: 5 * 60_000 },
      );
      candidate = prepared;
      info = await lstat(candidate);
      if (
        !info.isFile() ||
        info.isSymbolicLink() ||
        info.size === 0 ||
        info.size >= maxBytes
      )
        throw new Error("Prepared video exceeds its size budget.");
      probe = JSON.parse(
        await run(
          "ffprobe",
          [
            "-v",
            "error",
            "-protocol_whitelist",
            "file",
            "-show_format",
            "-show_streams",
            "-of",
            "json",
            candidate,
          ],
          { signal },
        ),
      );
      video = probe.streams?.find(
        (stream: any) => stream.codec_type === "video",
      );
      if (
        !video ||
        video.codec_name !== "h264" ||
        !String(probe.format?.format_name ?? "").includes("mp4")
      )
        throw new Error("Video conversion did not produce a compatible MP4.");
      // -fs can stop writing before completion: reject truncated conversions.
      const preparedDuration = Number(probe.format?.duration);
      if (
        !Number.isFinite(sourceDuration) ||
        !Number.isFinite(preparedDuration) ||
        preparedDuration <= 0 ||
        Math.abs(sourceDuration - preparedDuration) >
          Math.max(2, sourceDuration * 0.005)
      )
        throw new Error(
          "Prepared video was truncated or its duration could not be verified.",
        );
    }
    const destination = join(trustedRoot, `${randomUUID()}.mp4`);
    await rename(candidate, destination);
    options.onProgress?.(100);
    return {
      path: destination,
      mime: "video/mp4",
      size: info.size,
      width: video.width ?? null,
      height: video.height ?? null,
      codecs:
        probe.streams
          .map((s: any) => s.codec_name)
          .filter(Boolean)
          .join(",") || null,
    };
  } catch (error) {
    if (limitFailure)
      throw new Error("Video acquisition exceeded its size limit.");
    throw error;
  } finally {
    clearInterval(monitor);
    controller.abort();
    await proxy.close();
    await rm(temporary, { recursive: true, force: true });
  }
}
