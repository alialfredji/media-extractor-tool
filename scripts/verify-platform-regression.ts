import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

// Opt-in live evidence runner. Uses the configured server's speech budget and
// saves complete extraction responses privately under ignored data/.
const origin = process.env.VERIFY_ORIGIN ?? "http://127.0.0.1:4326";
const output = resolve(
  process.env.VERIFY_OUTPUT ?? "data/verification/linkedin-regression",
);
const concurrency = Number(process.env.VERIFY_CONCURRENCY ?? 4);
if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 4)
  throw new Error("VERIFY_CONCURRENCY must be 1–4.");
const manifest = JSON.parse(
  await readFile(resolve(output, "manifest.json"), "utf8"),
) as Array<{ url: string; files: string[] }>;
await mkdir(resolve(output, "captures"), { recursive: true });
await mkdir(resolve(output, "media"), { recursive: true });
const results: Record<string, unknown>[] = [];
async function request(path: string, body?: unknown) {
  const response = await fetch(`${origin}${path}`, {
    ...(body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
    signal: AbortSignal.timeout(100_000),
  });
  return { status: response.status, value: await response.json() };
}
async function run(input: { url: string; files: string[] }, index: number) {
  const started = Date.now();
  const label = String(index + 1).padStart(3, "0");
  const row: Record<string, unknown> = {
    index: index + 1,
    ...input,
    at: new Date().toISOString(),
  };
  const client = new Client({ name: "platform-regression", version: "1.0.0" });
  try {
    const { status, value: x } = await request("/api/extractions", {
      url: input.url,
    });
    row.http = status;
    await writeFile(
      resolve(output, "captures", `${label}.json`),
      JSON.stringify(x, null, 2),
    );
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${origin}/mcp`)),
    );
    if (status !== 200) {
      row.error = x.error;
      const mcp = await client.callTool({
        name: "extract_media",
        arguments: { url: input.url },
      });
      row.mcp = { isError: mcp.isError ?? false, content: mcp.content };
      return;
    }
    row.platform = x.platform;
    row.kind = x.kind;
    row.id = x.id;
    row.title = x.title;
    row.textCharacters = (x.body ?? x.description ?? "").length;
    row.assets = x.assets.map((a: { kind: string; source?: unknown }) => ({
      kind: a.kind,
      source: a.source,
    }));
    row.diagnostics = x.diagnostics;
    const mcp = await client.callTool({
      name: "get_extraction",
      arguments: { id: x.id, detail: "full" },
    });
    const m = mcp.structuredContent as Record<string, unknown> | undefined;
    row.mcp = {
      isError: mcp.isError ?? false,
      sameRecord: m?.id === x.id,
      sameTitle: m?.title === x.title,
      assetCount: Array.isArray(m?.assets) ? m.assets.length : null,
    };
    const media: Record<string, unknown>[] = [];
    row.media = media;
    const selected = x.assets.filter(
      (a: { kind: string; source?: { owner: string } }) =>
        !["video", "audio"].includes(a.kind) || a.source?.owner !== "related",
    );
    row.mediaNotRequested = x.assets.length - selected.length;
    for (const a of selected) {
      const proof: Record<string, unknown> = { assetId: a.id, kind: a.kind };
      media.push(proof);
      try {
        let id = a.id;
        if (["video", "audio", "document"].includes(a.kind)) {
          let job = (
            await request("/api/downloads", {
              extractionId: x.id,
              assetId: a.id,
              quality: "best",
            })
          ).value;
          const deadline = Date.now() + 180_000;
          while (
            ["queued", "running"].includes(job.state) &&
            Date.now() < deadline
          ) {
            await new Promise((done) => setTimeout(done, 1000));
            job = (await request(`/api/downloads/${job.id}`)).value;
          }
          if (["queued", "running"].includes(job.state)) {
            job = (await request(`/api/downloads/${job.id}/cancel`, {})).value;
            proof.deadline =
              "Cancelled after the live runner's 180-second limit.";
          }
          proof.download = job;
          if (job.state !== "completed") continue;
          id = job.fileAssetId;
        }
        const response = await fetch(
          `${origin}/api/assets/${id}?mode=download`,
          { signal: AbortSignal.timeout(100_000) },
        );
        proof.http = response.status;
        if (!response.ok) {
          proof.error = await response.json();
          continue;
        }
        const bytes = Buffer.from(await response.arrayBuffer());
        const file = resolve(output, "media", `${label}-${id}`);
        await writeFile(file, bytes);
        proof.bytes = bytes.length;
        proof.sha256 = createHash("sha256").update(bytes).digest("hex");
        proof.mime = response.headers.get("content-type");
        proof.file = file;
        if (["video", "audio"].includes(a.kind)) {
          proof.probe = JSON.parse(
            execFileSync(
              "ffprobe",
              [
                "-v",
                "error",
                "-show_entries",
                "stream=codec_type,codec_name,width,height:format=duration",
                "-of",
                "json",
                file,
              ],
              { encoding: "utf8", timeout: 30_000 },
            ),
          );
          execFileSync(
            "ffmpeg",
            ["-v", "error", "-i", file, "-t", "2", "-f", "null", "-"],
            { timeout: 30_000, stdio: "pipe" },
          );
          proof.decode = "passed (first two seconds)";
        }
      } catch (e) {
        proof.error =
          e instanceof Error ? e.message.slice(0, 500) : "Media read failed";
      }
    }
    const transcripts: Record<string, unknown>[] = [];
    row.transcripts = transcripts;
    for (const initial of x.mediaTranscripts ?? []) {
      let job = initial;
      const deadline = Date.now() + 180_000;
      while (
        ["queued", "running"].includes(job.state) &&
        Date.now() < deadline
      ) {
        await new Promise((done) => setTimeout(done, 1000));
        job = (await request(`/api/transcriptions/${job.id}`)).value;
      }
      await writeFile(
        resolve(output, "captures", `${label}-transcript-${job.id}.json`),
        JSON.stringify(job, null, 2),
      );
      transcripts.push({
        ...job,
        text: undefined,
        segments: undefined,
        characters: job.text?.length ?? 0,
        segmentCount: job.segments?.length ?? 0,
      });
    }
    const final = await request(`/api/extractions/${x.id}?detail=full`);
    await writeFile(
      resolve(output, "captures", `${label}-final.json`),
      JSON.stringify(final.value, null, 2),
    );
  } catch (e) {
    row.failure = e instanceof Error ? e.message : "Failed";
  } finally {
    await client.close().catch(() => {});
    row.elapsedMs = Date.now() - started;
    results.push(row);
    await writeFile(
      resolve(output, `result-${label}.json`),
      JSON.stringify(row, null, 2),
    );
    console.log(
      JSON.stringify({
        index: row.index,
        platform: row.platform,
        http: row.http,
        error: row.error,
        failure: row.failure,
        elapsedMs: row.elapsedMs,
      }),
    );
  }
}
let cursor = 0;
await Promise.all(
  Array.from({ length: concurrency }, async () => {
    while (cursor < manifest.length) {
      const i = cursor++;
      await run(manifest[i], i);
    }
  }),
);
await writeFile(
  resolve(output, "results.json"),
  JSON.stringify(
    {
      at: new Date().toISOString(),
      origin,
      concurrency,
      source: execFileSync("git", ["rev-parse", "HEAD"], {
        encoding: "utf8",
      }).trim(),
      dirty:
        execFileSync("git", ["status", "--porcelain"], {
          encoding: "utf8",
        }).trim().length > 0,
      fixture: false,
      results: results.sort((a, b) => Number(a.index) - Number(b.index)),
    },
    null,
    2,
  ),
);
