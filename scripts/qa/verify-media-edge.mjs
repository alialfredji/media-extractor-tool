// Optional Docker-backed public-edge test. No provider calls or real credentials.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { request } from "node:http";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const root = fileURLToPath(new URL("../../", import.meta.url));
const output = resolve(root, ".task-evidence/media-edge");
mkdirSync(output, { recursive: true });
const config = resolve(output, "Caddyfile");
writeFileSync(
  config,
  readFileSync(resolve(root, "deploy/public-edge.Caddyfile"), "utf8") +
    '\n:4312 {\n respond "delegated-to-gateway" 200\n}\n',
);
const image = "caddy:2.10-alpine";
const docker = (...args) =>
  execFileSync("docker", args, { encoding: "utf8", timeout: 30_000 }).trim();
const hash = docker(
  "run",
  "--rm",
  image,
  "caddy",
  "hash-password",
  "--plaintext",
  "temporary-test-only",
);
const name = `media-edge-test-${process.pid}`;
const options = [
  "--rm",
  "-v",
  `${config}:/etc/caddy/Caddyfile:ro`,
  "-e",
  "EXTRACTOR_DOMAIN=media.example.test",
  "-e",
  `EXTRACTOR_PASSWORD_HASH=${hash}`,
  "--add-host",
  "gateway:127.0.0.1",
];
docker(
  "run",
  ...options,
  image,
  "caddy",
  "validate",
  "--config",
  "/etc/caddy/Caddyfile",
);
let started = false;
try {
  docker(
    "run",
    "-d",
    "--name",
    name,
    ...options,
    "-p",
    "127.0.0.1::8080",
    image,
  );
  started = true;
  const port = Number(docker("port", name, "8080").split(":").at(-1));
  const call = (row) =>
    new Promise((resolve, reject) => {
      const req = request(
        {
          host: "127.0.0.1",
          port,
          path: row.path,
          headers: {
            Host: row.host ?? "media.example.test",
            ...(row.origin ? { Origin: row.origin } : {}),
          },
        },
        (res) => {
          let body = "";
          res.on("data", (chunk) => {
            body += chunk;
          });
          res.on("end", () => resolve({ status: res.statusCode, body }));
        },
      );
      req.on("error", reject);
      req.end();
    });
  for (let n = 0; ; n++) {
    try {
      await call({ path: "/" });
      break;
    } catch (error) {
      if (n >= 20) throw error;
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  // A fixture signature exercises edge delegation only. Real signature checks
  // are covered against the extractor and both gateways in Vitest.
  const signed =
    "/api/media/12345678-1234-1234-1234-123456789abc?expires=" +
    Date.now() +
    "&signature=" +
    "A".repeat(43) +
    "&mode=preview";
  const rows = [
    { path: signed, origin: "https://ai-client.example", expected: 200 },
    { path: "/api/assets/example", expected: 401 },
    {
      path: "/api/assets/example",
      origin: "https://ai-client.example",
      expected: 403,
    },
    { path: "/mcp", origin: "https://ai-client.example", expected: 403 },
    { path: "/", origin: "https://ai-client.example", expected: 403 },
    { path: "/mcp", origin: "https://media.example.test", expected: 200 },
    { path: signed, host: "untrusted.example", expected: 403 },
  ];
  const concurrency = 4,
    results = [];
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      for (;;) {
        const row = rows.shift();
        if (!row) break;
        const response = await call(row);
        const label =
          row.path === signed ? "/api/media/<asset>?<signed-query>" : row.path;
        assert.equal(
          response.status,
          row.expected,
          `${label}: unexpected edge status`,
        );
        results.push({
          path: label,
          origin: row.origin ?? null,
          host: row.host ?? "media.example.test",
          status: response.status,
          expected: row.expected,
          delegated: response.body === "delegated-to-gateway",
        });
      }
    }),
  );
  writeFileSync(
    resolve(output, "results.json"),
    JSON.stringify(
      {
        image: docker("image", "inspect", image, "--format", "{{.Id}}"),
        validation: "passed",
        scope:
          "Actual public-edge Caddy config with fixture gateway; real signature checks are tested separately against the extractor and OAuth/preview gateways.",
        concurrency,
        results,
      },
      null,
      2,
    ),
  );
  console.log(
    `Caddy edge: ${results.length} cases passed. Evidence: ${resolve(output, "results.json")}`,
  );
} finally {
  if (started) docker("stop", name);
}
