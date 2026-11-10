import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pinned = "8.30.1";
try {
  const version = execFileSync("gitleaks", ["version"], {
    encoding: "utf8",
  }).trim();
  if (version !== pinned)
    throw new Error(
      `gitleaks ${pinned} required; found ${version}. See README.md.`,
    );
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
const staging = process.argv.includes("--staged");
const excluded = new Set([
  "node_modules",
  "dist",
  "data",
  ".git",
  "debug-captures",
  "test-results",
  "playwright-report",
]);
const files = [];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (excluded.has(name)) continue;
    // index.ts explicitly loads this ignored, server-only runtime file. Scan
    // source/example files normally; --staged still scans it if force-added.
    if (dir === root && name === ".env.local") continue;
    const path = join(dir, name);
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) continue;
    if (stat.isDirectory()) walk(path);
    else files.push(relative(root, path));
  }
}
if (staging) {
  const staged = execFileSync(
    "git",
    ["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"],
    { cwd: root, encoding: "utf8" },
  );
  files.push(...staged.split("\0").filter(Boolean));
  console.log("Staged paths to inspect:\n" + files.join("\n"));
} else walk(root);
const temporary = mkdtempSync(join(tmpdir(), "media-extractor-tool-secrets-"));
try {
  for (const file of files) {
    const destination = resolve(temporary, file);
    if (!destination.startsWith(temporary + "/"))
      throw new Error("Invalid scan path");
    mkdirSync(dirname(destination), { recursive: true });
    if (staging) {
      const content = execFileSync("git", ["show", `:${file}`], {
        cwd: root,
        maxBuffer: 32 * 1024 * 1024,
      });
      const { writeFileSync } = await import("node:fs");
      writeFileSync(destination, content);
    } else if (existsSync(join(root, file)))
      cpSync(join(root, file), destination);
  }
  const result = spawnSync(
    "gitleaks",
    ["dir", temporary, "--redact", "--no-banner"],
    { stdio: "inherit" },
  );
  process.exitCode = result.status ?? 1;
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
