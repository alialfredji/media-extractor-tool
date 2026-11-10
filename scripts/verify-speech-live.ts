import assert from "node:assert/strict";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { extractionSchema, transcriptionSchema } from "@extractor/contracts";

// Opt-in, bounded live check against the running local app. This can upload
// public sample audio to the configured provider and consume its normal budget.
const origin = "http://127.0.0.1:4310";
const root = resolve(import.meta.dirname, "..");
const sample = process.argv.includes("--short")
  ? "https://www.youtube.com/shorts/GolBkTYpHJo"
  : "https://www.youtube.com/watch?v=jNQXAC9IVRw";
const fresh = process.argv.includes("--fresh");
const started = Date.now();
async function json(path: string, body?: unknown) {
  const response = await fetch(`${origin}${path}`, {
    ...(body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
    signal: AbortSignal.timeout(70_000),
  });
  assert(response.ok, `Local API returned HTTP ${response.status}`);
  return response.json();
}
const health = await json("/api/health");
assert(
  health.speech.configured,
  "Configure speech credentials before this live check.",
);
const extraction = extractionSchema.parse(
  await json("/api/extractions", { url: sample }),
);
const initial = extraction.mediaTranscripts?.[0];
assert(initial, "No per-media transcript was created.");
let job = fresh
  ? transcriptionSchema.parse(
      await json("/api/transcriptions", {
        extractionId: extraction.id,
        assetId: initial.assetId,
        fresh: true,
      }),
    )
  : initial;
const jobId = job.id;
while (
  ["queued", "running"].includes(job.state) &&
  Date.now() - started < 240_000
) {
  await new Promise((accept) => setTimeout(accept, 1000));
  job = transcriptionSchema.parse(await json(`/api/transcriptions/${jobId}`));
}
const client = new Client({
  name: "live-speech-verification",
  version: "1.0.0",
});
try {
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${origin}/mcp`)),
  );
  const mcp = await client.callTool({
    name: "get_transcription",
    arguments: { id: job.id },
  });
  assert(!mcp.isError, "MCP rejected the transcript read.");
  assert.deepEqual(
    mcp.structuredContent,
    job,
    "HTTP and MCP transcript/job states differ.",
  );
  const legacy = await client.callTool({
    name: "get_extraction",
    arguments: { id: extraction.id, section: "transcript" },
  });
  const exports: Record<string, boolean> = {};
  if (job.text) {
    for (const format of [
      "text",
      ...(job.segments.length ? ["srt", "vtt"] : []),
    ]) {
      const result = await client.callTool({
        name: "get_transcription",
        arguments: { id: job.id, format },
      });
      assert(!result.isError, `MCP export failed: ${format}`);
      const content = result.structuredContent as { text: string };
      const response = await fetch(
        `${origin}/api/transcriptions/${job.id}/export?format=${format}`,
      );
      assert(
        response.ok && (await response.text()) === content.text,
        `Export parity failed: ${format}`,
      );
      exports[format] = true;
    }
  }
  const report = {
    verifiedAt: new Date().toISOString(),
    sample,
    fixture: false,
    freshSpeechRequested: fresh,
    initialMethod: initial.method,
    state: job.state,
    captionState: job.captionState,
    audioState: job.audioState,
    method: job.method,
    provider: job.provider,
    model: job.model,
    text: job.text,
    language: job.language,
    segments: job.segments,
    errorCode: job.errorCode,
    reason: job.reason,
    completedChunks: job.completedChunks,
    totalChunks: job.totalChunks,
    httpMcpParity: true,
    legacyTranscriptUsesPreferredSource:
      (legacy.structuredContent as { text?: string })?.text ===
      (extraction.transcript.state === "available"
        ? extraction.transcript.text
        : job.text),
    exports,
    scratchDirectoriesRemaining: (
      await readdir(resolve(root, "data/artifacts"))
    ).filter((name) => name.startsWith("work-speech-")),
    elapsedMs: Date.now() - started,
  };
  await mkdir(resolve(root, "data/verification"), { recursive: true });
  await writeFile(
    resolve(
      root,
      `data/verification/speech-live${fresh ? "-fresh" : ""}${process.argv.includes("--short") ? "-short" : ""}.json`,
    ),
    JSON.stringify(report, null, 2),
  );
  console.log(
    JSON.stringify({
      ...report,
      text: undefined,
      segments: job.segments.length,
    }),
  );
  assert.equal(
    job.state,
    "complete",
    `Live speech did not complete: ${job.errorCode ?? job.state}`,
  );
  assert(job.text?.trim(), "Completed speech returned no text.");
  if (fresh)
    assert.equal(
      job.method,
      "speech",
      "Fresh speech did not reach the recognizer.",
    );
} finally {
  await client.close();
}
