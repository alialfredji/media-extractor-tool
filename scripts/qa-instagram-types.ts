/** Live provider/client proof. Credentials and signed source URLs never enter evidence. */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import sharp from "sharp";

const linkFile = process.env.INSTAGRAM_QA_LINK_FILE;
if (!linkFile)
  throw new Error(
    "Set INSTAGRAM_QA_LINK_FILE to the private preview link file.",
  );
const preview = new URL(readFileSync(linkFile, "utf8").trim());
const headers = { Authorization: "Bearer " + preview.hash.slice(8) };
const cases = [
  {
    id: "single-image",
    url: "https://www.instagram.com/p/DcnChHjqVxl/",
    images: 1,
    videos: 0,
  },
  {
    id: "reel",
    url: "https://www.instagram.com/reel/DfhpCg0Jdba/",
    images: 0,
    videos: 1,
  },
  {
    id: "video-post",
    url: "https://www.instagram.com/p/DaMjBWeqGuV/",
    images: 0,
    videos: 1,
  },
  {
    id: "image-carousel",
    url: "https://www.instagram.com/p/DcgTtl7EdaH/",
    images: 20,
    videos: 0,
  },
  {
    id: "video-carousel",
    url: "https://www.instagram.com/p/BQ0eAlwhDrw/",
    images: 0,
    videos: 3,
  },
  {
    id: "mixed-carousel",
    url: "https://www.instagram.com/p/DduKfFmDxsG/",
    images: 1,
    videos: 1,
  },
];
const client = new Client({
  name: "instagram-content-type-live-qa",
  version: "1",
});
const root = "data/verification/instagram-types";
mkdirSync(root, { recursive: true });
const rows: any[] = [];
const runtime: any[] = [];
const hash = (bytes: Buffer | string) =>
  createHash("sha256").update(bytes).digest("hex");
const probe = (path: string) =>
  JSON.parse(
    execFileSync(
      process.env.FFPROBE_PATH ?? "ffprobe",
      ["-v", "error", "-show_format", "-show_streams", "-of", "json", path],
      { encoding: "utf8" },
    ),
  );
async function call(name: string, args: any): Promise<any> {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) throw new Error(`${name} returned an application error`);
  return { data: result.structuredContent, content: result.content };
}
async function http(path: string, body?: unknown) {
  const response = await fetch(preview.origin + path, {
    headers: {
      ...headers,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    ...(body === undefined
      ? {}
      : { method: "POST", body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(75000),
  });
  return { response, data: await response.json() };
}
async function retrieve(url: string, path: string) {
  const value = new URL(url);
  if (
    value.origin !== preview.origin ||
    !value.pathname.startsWith("/api/assets/")
  )
    throw new Error("Unexpected artifact destination");
  const r = await fetch(value, {
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(75000),
  });
  if (!r.ok) throw new Error("Artifact retrieval HTTP " + r.status);
  if (Number(r.headers.get("content-length")) > 128 * 1024 * 1024)
    throw new Error("QA artifact limit");
  const bytes = Buffer.from(await r.arrayBuffer());
  if (!bytes.length || bytes.length > 128 * 1024 * 1024)
    throw new Error("QA artifact limit");
  writeFileSync(path, bytes, { mode: 0o600 });
  return { bytes, mime: r.headers.get("content-type"), status: r.status };
}
const identity = (e: any) => ({
  platform: e.platform,
  objectId: e.objectId,
  canonicalUrl: e.canonicalUrl,
  description: e.description,
  assets: e.assets.map((a: any) => ({
    kind: a.kind,
    position: a.position,
    sourceId: a.source?.id,
  })),
});
try {
  await client.connect(
    new StreamableHTTPClientTransport(new URL(preview.origin + "/mcp"), {
      requestInit: { headers },
    }),
  );
  for (const test of cases) {
    const row: any = {
      ...test,
      outcome: "running",
      assets: [],
      transcripts: [],
    };
    rows.push(row);
    try {
      const h = await http("/api/extractions", { url: test.url });
      if (!h.response.ok) {
        row.outcome = "blocked";
        row.error = h.data.error?.code;
        row.httpStatus = h.response.status;
        continue;
      }
      const result = (await call("extract_media", { url: test.url })).data;
      runtime.push({
        case: test.id,
        extractionId: result.id,
        assets: result.assets.map((a: any) => ({
          id: a.id,
          position: a.position,
          sourceId: a.source?.id,
          kind: a.kind,
        })),
      });
      row.httpMcpParity =
        JSON.stringify(identity(h.data)) === JSON.stringify(identity(result));
      row.metadata = {
        platform: result.platform,
        objectId: result.objectId,
        captionCharacters: result.description?.length ?? 0,
        author: result.author.handle,
        imageCount: result.assets.filter((a: any) => a.kind === "image").length,
        videoCount: result.assets.filter((a: any) => a.kind === "video").length,
      };
      row.expectedType =
        row.metadata.imageCount === test.images &&
        row.metadata.videoCount === test.videos;
      for (const asset of result.assets.filter(
        (a: any) => a.kind !== "thumbnail",
      )) {
        const item: any = {
          position: asset.position,
          kind: asset.kind,
          sourceId: asset.source?.id,
        };
        row.assets.push(item);
        try {
          let original: any;
          if (asset.kind === "image")
            original = await call("read_asset", {
              id: asset.id,
              mode: "download",
            });
          let job = (
            await call("download_asset", {
              extractionId: result.id,
              assetId: asset.id,
              quality: "720p",
            })
          ).data;
          for (
            let i = 0;
            i < 600 && ["queued", "running"].includes(job.state);
            i++
          ) {
            await new Promise((r) => setTimeout(r, 500));
            job = (await call("get_download", { id: job.id })).data;
          }
          item.jobState = job.state;
          if (job.state !== "completed") {
            item.outcome = "fail";
            item.error = job.error;
            continue;
          }
          const delivered = await call("read_asset", {
            id: job.fileAssetId,
            mode: "download",
          });
          item.mcpDelivery = delivered.data.delivery;
          const path = `${root}/${test.id}-slide-${asset.position}.${asset.kind === "video" ? "mp4" : "image"}`;
          const downloaded = await retrieve(delivered.data.url, path);
          item.artifact = {
            bytes: downloaded.bytes.length,
            sha256: hash(downloaded.bytes),
            mime: downloaded.mime,
            httpStatus: downloaded.status,
          };
          const inline = (original?.content as any[] | undefined)?.find(
            (c: any) => c.type === "image",
          );
          if (inline)
            item.inlineByteParity =
              hash(Buffer.from(inline.data, "base64")) === item.artifact.sha256;
          if (original) item.originalMcpDelivery = original.data.delivery;
          if (asset.kind === "image") {
            const info = await sharp(downloaded.bytes).metadata();
            item.artifact.width = info.width;
            item.artifact.height = info.height;
            item.artifact.format = info.format;
          } else {
            const info = probe(path);
            item.artifact.duration = Number(info.format?.duration);
            item.artifact.streams = info.streams.map((s: any) => ({
              kind: s.codec_type,
              codec: s.codec_name,
              width: s.width,
              height: s.height,
            }));
            execFileSync(process.env.FFMPEG_PATH ?? "ffmpeg", [
              "-nostdin",
              "-v",
              "error",
              "-ss",
              "0.5",
              "-i",
              path,
              "-frames:v",
              "1",
              "-update",
              "1",
              "-y",
              path + ".png",
            ]);
          }
          item.outcome = item.inlineByteParity === false ? "fail" : "pass";
        } catch {
          item.outcome = "fail";
          item.error =
            "Asset delivery/probe did not complete; see live job state.";
        }
      }
      // Reuse the automatic jobs, with exact per-video asset ownership. No fresh ASR retries.
      const latest = (await call("get_extraction", { id: result.id })).data;
      for (let t of latest.mediaTranscripts ?? []) {
        for (
          let i = 0;
          i < 180 && ["queued", "running"].includes(t.state);
          i++
        ) {
          await new Promise((r) => setTimeout(r, 1000));
          t = (await call("get_transcription", { id: t.id })).data;
        }
        const owner = result.assets.find((a: any) => a.id === t.assetId);
        row.transcripts.push({
          sourceId: owner?.source?.id,
          position: owner?.position,
          state: t.state,
          errorCode: t.errorCode,
          reason: t.reason,
          characters: t.text?.length ?? 0,
          textSha256: t.text ? hash(t.text) : null,
          segments: t.segments?.length ?? 0,
          correctOwner: !!owner && owner.kind === "video",
        });
      }
      const hashes = row.assets
        .filter((a: any) => a.outcome === "pass")
        .map((a: any) => a.artifact.sha256);
      row.distinctArtifacts = new Set(hashes).size === hashes.length;
      row.outcome =
        row.httpMcpParity &&
        row.expectedType &&
        row.distinctArtifacts &&
        row.assets.every((a: any) => a.outcome === "pass")
          ? "pass"
          : "fail";
    } catch {
      row.outcome = "fail";
      row.error = "Transport/type verification did not complete.";
    } finally {
      writeFileSync(`${root}/runtime.json`, JSON.stringify(runtime, null, 2));
      writeFileSync(
        "docs/verification/instagram-content-types.json",
        JSON.stringify(
          {
            at: new Date().toISOString(),
            revision: execFileSync("git", ["rev-parse", "HEAD"], {
              encoding: "utf8",
            }).trim(),
            dirty: true,
            client:
              "MCP SDK 1.32.1 + public HTTP; Codex CLI recorded separately",
            cases: rows,
          },
          null,
          2,
        ) + "\n",
      );
      console.log(
        JSON.stringify({
          id: row.id,
          outcome: row.outcome,
          assets: row.assets.length,
          transcripts: row.transcripts.map((t: any) => t.state),
        }),
      );
    }
  }
} finally {
  await client.close();
}
