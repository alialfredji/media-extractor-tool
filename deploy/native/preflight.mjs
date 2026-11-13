import { spawnSync } from "node:child_process";
import { open } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

// This allowlist is intentionally read-only. Never load, flush or enable PF here.
const commands = [
  ["-s", "info"],
  ["-s", "rules"],
  ["-s", "Interfaces", "-v"],
];

export function inspectPf(run) {
  const results = commands.map((args) => run("/sbin/pfctl", [...args]));
  const [info, rules, interfaces] = results;
  const successful = (result) => result.status === 0 && !result.error;
  const infoText = successful(info) ? info.stdout : "";
  const ruleText = successful(rules) ? rules.stdout : "";
  const interfaceText = successful(interfaces) ? interfaces.stdout : "";
  const enabled = /Status:\s*Enabled\b/.test(infoText)
    ? true
    : /Status:\s*Disabled\b/.test(infoText)
      ? false
      : null;
  const loopback = interfaceText
    .split("\n")
    .find((line) => /^lo0\b/.test(line));
  return {
    kernelReadable: results.every(successful),
    enabled,
    appleWildcardAnchorPresent: successful(rules)
      ? /^anchor "com\.apple\/\*"(?:\s|$)/m.test(ruleText)
      : null,
    rootRuleCount: successful(rules)
      ? ruleText.split("\n").filter((line) => line.trim()).length
      : null,
    loopbackListed: successful(interfaces) ? Boolean(loopback) : null,
    loopbackSkipMarker: loopback ? /\bskip\b/i.test(loopback) : null,
    // Raw PF output can include private topology and is never serialized.
    commands: results.map((result, index) => ({
      arguments: commands[index],
      succeeded: successful(result),
    })),
  };
}

export function preflight() {
  if (process.platform !== "darwin") throw new Error("macOS is required.");
  const packetFilter = inspectPf((command, args) =>
    spawnSync(command, args, {
      encoding: "utf8",
      timeout: 5000,
      maxBuffer: 1024 * 1024,
      env: { PATH: "/usr/bin:/bin:/usr/sbin:/sbin", LC_ALL: "C" },
      stdio: ["ignore", "pipe", "pipe"],
    }),
  );
  return {
    schemaVersion: 1,
    inspectedAt: new Date().toISOString(),
    privileged: process.getuid() === 0,
    productionReady: false,
    scope:
      "Read-only local PF inventory. No rule or service changes. Not containment proof.",
    packetFilter,
  };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    if (process.argv.length !== 3)
      throw new Error(
        "Usage: node deploy/native/preflight.mjs <new-report.json>",
      );
    const report = preflight();
    const file = await open(resolve(process.argv[2]), "wx", 0o600);
    try {
      await file.writeFile(`${JSON.stringify(report, null, 2)}\n`);
      const uid = Number(process.env.SUDO_UID);
      const gid = Number(process.env.SUDO_GID);
      if (
        report.privileged &&
        Number.isSafeInteger(uid) &&
        uid > 0 &&
        Number.isSafeInteger(gid) &&
        gid >= 0
      )
        await file.chown(uid, gid);
    } finally {
      await file.close();
    }
    console.log(
      report.packetFilter.kernelReadable
        ? "Read-only PF inventory saved. Production gate remains closed."
        : "Inventory saved; kernel PF inspection requires local administrator access.",
    );
    if (!report.packetFilter.kernelReadable) process.exitCode = 2;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
