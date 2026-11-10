import { expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

it("permits local runtime credentials, rejects example/source secrets and still rejects force-staged runtime credentials", async () => {
  const root = await mkdtemp(resolve(tmpdir(), "speech-secret-scan-"));
  try {
    await mkdir(resolve(root, "scripts"));
    const script = resolve(root, "scripts/secrets.mjs");
    await copyFile(
      resolve(import.meta.dirname, "../scripts/secrets.mjs"),
      script,
    );
    // Synthetic token, generated only in a disposable directory, never a user key.
    const token = ["gsk_", randomBytes(26).toString("hex")].join("");
    const content = `GROQ_API_KEY=${token}\n`;
    await writeFile(resolve(root, ".env.local"), content, { mode: 0o600 });
    const scan = (staged = false) =>
      spawnSync(process.execPath, [script, ...(staged ? ["--staged"] : [])], {
        cwd: root,
        encoding: "utf8",
      });
    expect(scan().status).toBe(0);
    await writeFile(resolve(root, ".env.example"), content);
    expect(scan().status).toBe(1);
    await rm(resolve(root, ".env.example"));
    await writeFile(
      resolve(root, "accidental-source.ts"),
      `export const GROQ_API_KEY = "${token}";`,
    );
    expect(scan().status).toBe(1);
    await rm(resolve(root, "accidental-source.ts"));
    expect(spawnSync("git", ["init", "--quiet"], { cwd: root }).status).toBe(0);
    expect(
      spawnSync("git", ["add", "--force", ".env.local"], { cwd: root }).status,
    ).toBe(0);
    expect(scan(true).status).toBe(1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
