import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  chmod,
  mkdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { request } from "node:http";

export const stateRoot =
  process.env.PREVIEW_STATE_ROOT ??
  join(homedir(), ".local/state/media-extractor-previews");
export const delay = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));
export async function identity(cwd: string) {
  const path = await realpath(cwd);
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], {
    cwd: path,
    encoding: "utf8",
  }).trim();
  const canonical = await realpath(root);
  return {
    path: canonical,
    id: createHash("sha256").update(canonical).digest("hex").slice(0, 16),
  };
}
export function source(cwd: string) {
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  return {
    path: cwd,
    branch: git("branch", "--show-current"),
    head: git("rev-parse", "HEAD"),
    dirty: !!git("status", "--porcelain"),
  };
}
export async function privateDir(dir: string) {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await chmod(dir, 0o700);
}
export async function save(file: string, value: unknown) {
  await writeFile(file + ".tmp", JSON.stringify(value, null, 2) + "\n", {
    mode: 0o600,
  });
  await rename(file + ".tmp", file);
}
export async function read<T>(file: string): Promise<T | undefined> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch {
    return undefined;
  }
}
export async function lock(dir: string, waitMs = 15000) {
  const end = Date.now() + waitMs;
  for (;;) {
    try {
      await mkdir(dir, { mode: 0o700 });
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      if (Date.now() >= end)
        throw Error(
          `Lock busy: ${dir}. If interrupted, confirm no preview command is starting before removing this lock directory.`,
        );
      await delay(100);
    }
  }
  return () => rm(dir, { recursive: true, force: true });
}
export function ttl(value = "48h") {
  const match = /^(\d+)(s|m|h)$/.exec(value);
  const ms = match
    ? Number(match[1]) * ({ s: 1000, m: 60000, h: 3600000 }[match[2]!] ?? 0)
    : 0;
  if (!ms || ms > 7 * 86400000)
    throw Error("TTL must be 1s–168h (for example 48h).");
  return ms;
}
export function call(
  socketPath: string,
  body: unknown,
  timeout = 180000,
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const req = request(
      { socketPath, path: "/", method: "POST", timeout },
      (res) => {
        let text = "";
        res.on("data", (chunk) => {
          text += chunk;
        });
        res.on("end", () => {
          try {
            const result = JSON.parse(text);
            if (res.statusCode !== 200) reject(Error(result.error));
            else resolve(result);
          } catch (e) {
            reject(e);
          }
        });
      },
    );
    req.on("error", reject);
    req.on("timeout", () =>
      req.destroy(
        Error(
          "Preview control timed out; inspect status before retrying delivery.",
        ),
      ),
    );
    req.end(JSON.stringify(body));
  });
}
