import { spawn } from "node:child_process";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const source = join(
  dirname(fileURLToPath(import.meta.url)),
  "containment-probe.c",
);

function run(command, args) {
  return new Promise((accept, reject) => {
    const child = spawn(command, args, {
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    });
    let stdout = "";
    let size = 0;
    const stop = () => {
      if (child.pid) {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          // The process group may already have exited.
        }
      }
    };
    const timer = setTimeout(stop, 15000);
    child.stdout.on("data", (chunk) => {
      size += chunk.length;
      if (size > 16384) stop();
      else stdout += chunk;
    });
    // Do not expose signing diagnostics, identities or arbitrary tool output.
    child.stderr.resume();
    child.on("error", () => {
      clearTimeout(timer);
      reject(new Error(`Cannot start ${command}.`));
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      if (code !== 0 || size > 16384)
        reject(
          new Error(`${command} failed (exit ${code}, signal ${signal}).`),
        );
      else accept(stdout);
    });
  });
}

async function listener(host) {
  const server = createServer((socket) => socket.end());
  await new Promise((accept, reject) => {
    server.once("error", reject);
    server.listen(0, host, accept);
  });
  return { server, port: String(server.address().port) };
}

export function parseProbe(output) {
  const lines = output.trim().split("\n");
  const names = ["file", "ipv4", "ipv6", "file", "ipv4", "ipv6"];
  if (lines.length !== names.length)
    throw new Error("Incomplete probe output.");
  return lines.map((line, index) => {
    const match = /^(file|ipv4|ipv6) (allowed|denied) (\d+)$/.exec(line);
    if (!match || match[1] !== names[index])
      throw new Error("Invalid probe output.");
    const error = Number(match[3]);
    // Refusal, timeout and missing paths do not prove policy enforcement.
    if (
      (match[2] === "allowed" && error !== 0) ||
      (match[2] === "denied" && ![1, 13].includes(error))
    )
      throw new Error("Probe did not establish an allow or policy denial.");
    return {
      process: index < 3 ? "parent" : "child",
      operation: match[1],
      outcome: match[2],
      errno: error,
    };
  });
}

export async function prototype() {
  if (process.platform !== "darwin") throw new Error("macOS is required.");
  const temporary = await mkdtemp(join(tmpdir(), "extractor-containment-"));
  const listeners = [];
  try {
    const ipv4 = await listener("127.0.0.1");
    listeners.push(ipv4.server);
    const ipv6 = await listener("::1");
    listeners.push(ipv6.server);
    const canary = join(temporary, "unrelated-canary");
    await writeFile(canary, "Synthetic unrelated file; contains no secrets.\n");
    await chmod(canary, 0o644);
    const results = [];
    for (const mode of [
      "unconfined",
      "sandbox-server",
      "sandbox-client-server",
    ]) {
      const contents = join(temporary, `${mode}.app`, "Contents");
      await mkdir(join(contents, "MacOS"), { recursive: true });
      const executable = join(contents, "MacOS", "probe");
      await writeFile(
        join(contents, "Info.plist"),
        `<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>com.media-extractor.${mode}</string><key>CFBundleExecutable</key><string>probe</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>`,
      );
      await run("xcrun", [
        "clang",
        "-Wall",
        "-Wextra",
        "-Werror",
        source,
        "-o",
        executable,
      ]);
      if (mode !== "unconfined") {
        const entitlements = join(temporary, `${mode}.plist`);
        await writeFile(
          entitlements,
          `<?xml version="1.0"?><plist version="1.0"><dict><key>com.apple.security.app-sandbox</key><true/><key>com.apple.security.network.server</key><true/>${mode === "sandbox-client-server" ? "<key>com.apple.security.network.client</key><true/>" : ""}</dict></plist>`,
        );
        await run("codesign", [
          "--force",
          "--sign",
          "-",
          "--entitlements",
          entitlements,
          join(temporary, `${mode}.app`),
        ]);
        await run("codesign", [
          "--verify",
          "--strict",
          join(temporary, `${mode}.app`),
        ]);
      }
      const observations = parseProbe(
        await run(executable, [canary, ipv4.port, ipv6.port]),
      );
      if (
        mode === "unconfined" &&
        observations.some((row) => row.outcome !== "allowed")
      )
        throw new Error("Unconfined control could not access every fixture.");
      results.push({ mode, observations });
    }
    return {
      schemaVersion: 1,
      testedAt: new Date().toISOString(),
      platform: process.platform,
      architecture: process.arch,
      productionReady: false,
      scope:
        "Synthetic file and loopback fixtures; parent and exec child. Not a deployment attestation.",
      results,
    };
  } finally {
    await Promise.all(
      listeners.map((server) => new Promise((done) => server.close(done))),
    );
    await rm(temporary, { recursive: true, force: true });
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    if (process.argv.length !== 3)
      throw new Error(
        "Usage: node deploy/native/containment-prototype.mjs <report.json>",
      );
    const report = await prototype();
    // Exclusive creation prevents accidentally replacing an earlier evidence file.
    await writeFile(
      resolve(process.argv[2]),
      `${JSON.stringify(report, null, 2)}\n`,
      { flag: "wx", mode: 0o600 },
    );
    console.log(
      "Containment experiment recorded; production gate remains closed.",
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
