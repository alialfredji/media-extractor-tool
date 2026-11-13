import { execFileSync } from "node:child_process";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ExtractionService } from "../apps/server/src/service";
import { createHttpApp } from "../apps/server/src/http";
import type { Extraction, Download } from "@extractor/contracts";
const dir = "docs/verification/substack";
mkdirSync(dir, { recursive: true });
const inventory = [
  ...readFileSync("plans/substack-qa.md", "utf8").matchAll(
    /\| (S\d+)\s*\| ([^|]+)\| (https:[^\s|]+)/g,
  ),
].map((m) => ({ id: m[1], label: m[2].trim(), url: m[3] }));
inventory.push(
  {
    id: "S19",
    label: "Open publication share",
    url: "https://open.substack.com/pub/learngrowmonetize/p/39-substack-creators-best-advice",
  },
  {
    id: "S20",
    label: "Custom publication",
    url: "https://www.lennysnewsletter.com/p/how-we-built-grok-bot-in-a-month",
  },
  {
    id: "S21",
    label: "Profile scope",
    url: "https://substack.com/@hamadakram",
  },
  {
    id: "S22",
    label: "Originally unavailable candidate; public object observed",
    url: "https://substack.com/@hamadakram/note/c-1",
  },
);
inventory.push({
  id: "S23",
  label: "Public podcast with source captions",
  url: "https://dwarkesh.substack.com/p/robert-caro",
});
inventory.push(
  {
    id: "S24",
    label: "Observed public Note reply target",
    url: "https://substack.com/@hamadakram/note/c-334810553?commentId=355430281",
  },
  {
    id: "S25",
    label: "Publication directory scope",
    url: "https://learngrowmonetize.substack.com/",
  },
  {
    id: "S26",
    label: "Archive scope",
    url: "https://learngrowmonetize.substack.com/archive",
  },
);
inventory.push(
  {
    id: "YT01",
    label: "YouTube video regression",
    url: "https://www.youtube.com/watch?v=jNQXAC9IVRw",
  },
  {
    id: "YT02",
    label: "YouTube Short regression",
    url: "https://www.youtube.com/shorts/GolBkTYpHJo",
  },
  {
    id: "YT03",
    label: "YouTube Community regression",
    url: "https://www.youtube.com/post/Ugkxa-p54YTQ_wRftrCOOUSYSMwGjwElnXi1",
  },
);
const revision = execFileSync("git", ["rev-parse", "HEAD"], {
  encoding: "utf8",
}).trim();
const dirty = !!execFileSync("git", ["status", "--porcelain"], {
  encoding: "utf8",
}).trim();
const service = new ExtractionService({
  dataDir: "/tmp/substack-qa-artifacts",
});
await service.ready;
const server = createHttpApp(service).listen(0, "127.0.0.1");
await new Promise<void>((r) => server.once("listening", () => r()));
const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const client = new Client({ name: "substack-live-qa-sdk", version: "1" });
await client.connect(
  new StreamableHTTPClientTransport(new URL(origin + "/mcp")),
);
const records: unknown[] = [];
const files: unknown[] = [];
const retrieved = new Set<string>();
try {
  for (const item of inventory) {
    const outcomes: Record<string, unknown> = {};
    for (const transport of ["http", "mcp"]) {
      try {
        let extraction: Extraction;
        if (transport === "http") {
          const r = await fetch(origin + "/api/extractions", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ url: item.url, detail: "full" }),
          });
          const d = await r.json();
          if (!r.ok) throw new Error(JSON.stringify(d));
          extraction = d;
        } else {
          const r = await client.callTool({
            name: "extract_media",
            arguments: { url: item.url, detail: "full" },
          });
          if (r.isError) throw new Error(JSON.stringify(r.content));
          extraction = r.structuredContent as unknown as Extraction;
        }
        outcomes[transport] = {
          state: extraction.diagnostics.warnings.length ? "partial" : "passed",
          objectId: extraction.objectId,
          kind: extraction.kind,
          body: extraction.body?.length,
          assets: extraction.assets.map((a) => ({
            kind: a.kind,
            id: a.source?.id,
            position: a.position,
          })),
          warnings: extraction.diagnostics.warnings,
          transcripts: extraction.mediaTranscripts?.map((t) => ({
            state: t.state,
            method: t.method,
            segments: t.segments.length,
            reason: t.reason,
          })),
        };
        if (["S03", "S08", "S23", "S24"].includes(item.id)) {
          try {
            const r =
              transport === "http"
                ? await (
                    await fetch(
                      origin + `/api/extractions/${extraction.id}/comments`,
                    )
                  ).json()
                : await client.callTool({
                    name: "get_comments",
                    arguments: { id: extraction.id },
                  });
            outcomes[transport + "Comments"] = r;
          } catch (e) {
            outcomes[transport + "Comments"] = { error: String(e) };
          }
        }
        for (const asset of extraction.assets) {
          const key =
            transport +
            ":" +
            asset.kind +
            (item.id === "S07" ||
            item.id === "S06" ||
            (item.id === "S23" && asset.kind === "audio")
              ? ":" + item.id + ":" + asset.source?.id
              : "");
          if (retrieved.has(key)) continue;
          if (asset.kind === "thumbnail") continue;
          retrieved.add(key);
          try {
            let id = asset.id;
            if (["video", "audio", "document"].includes(asset.kind)) {
              const args = { extractionId: extraction.id, assetId: id };
              let job: Download =
                transport === "http"
                  ? await (
                      await fetch(origin + "/api/downloads", {
                        method: "POST",
                        headers: { "content-type": "application/json" },
                        body: JSON.stringify(args),
                      })
                    ).json()
                  : ((
                      await client.callTool({
                        name: "download_asset",
                        arguments: args,
                      })
                    ).structuredContent as unknown as Download);
              for (
                let n = 0;
                n < 600 && ["queued", "running"].includes(job.state);
                n++
              ) {
                await new Promise((r) => setTimeout(r, 250));
                job =
                  transport === "http"
                    ? await (
                        await fetch(origin + "/api/downloads/" + job.id)
                      ).json()
                    : ((
                        await client.callTool({
                          name: "get_download",
                          arguments: { id: job.id },
                        })
                      ).structuredContent as unknown as Download);
              }
              if (!job.fileAssetId) throw new Error(job.error ?? job.state);
              id = job.fileAssetId;
            }
            let fileUrl = origin + `/api/assets/${id}`;
            if (transport === "mcp") {
              const r = await client.callTool({
                name: "read_asset",
                arguments: { id },
              });
              if (r.isError) throw new Error(JSON.stringify(r.content));
              fileUrl = (r.structuredContent as { url: string }).url;
            }
            const r = await fetch(fileUrl);
            if (!r.ok) throw new Error("File HTTP " + r.status);
            const bytes = Buffer.from(await r.arrayBuffer());
            files.push({
              sample: item.id,
              transport,
              kind: asset.kind,
              mime: r.headers.get("content-type"),
              size: bytes.length,
              sha256: createHash("sha256").update(bytes).digest("hex"),
              state: "retrieved",
            });
          } catch (e) {
            files.push({
              sample: item.id,
              transport,
              kind: asset.kind,
              state: "failed",
              reason: String(e).replace(/https?:\S+/g, "[redacted URL]"),
            });
          }
        }
      } catch (e) {
        outcomes[transport] = {
          state: "blocked",
          reason: String(e)
            .slice(0, 500)
            .replace(/https?:\S+/g, "[redacted URL]"),
        };
      }
    }
    records.push({ ...item, outcomes });
    writeFileSync(
      dir + "/live.json",
      JSON.stringify(
        {
          date: new Date().toISOString(),
          revision,
          dirty,
          limits: {
            retentionSeconds: 3600,
            maxImageBytes: 16777216,
            maxDownloadBytes: 536870912,
            speech: "not configured",
          },
          kind: "live-provider HTTP/MCP SDK; not actual AI-client acceptance",
          records,
          files,
        },
        null,
        2,
      ) + "\n",
    );
    console.log(
      item.id,
      JSON.stringify(
        Object.fromEntries(
          Object.entries(outcomes)
            .filter(([k]) => ["http", "mcp"].includes(k))
            .map(([k, v]) => [k, (v as { state: string }).state]),
        ),
      ),
    );
  }
} finally {
  await client.close();
  server.closeAllConnections();
  await new Promise<void>((r) => server.close(() => r()));
  await service.close();
}
