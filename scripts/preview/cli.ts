import { rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import { join, resolve } from "node:path";
import {
  call,
  delay,
  identity,
  lock,
  privateDir,
  read,
  stateRoot,
  ttl,
} from "./state";

export function parse(args: string[]) {
  const command = args.shift();
  if (
    !command ||
    !["up", "refresh", "status", "extend", "stop"].includes(command)
  )
    throw Error(
      "Usage: npm run preview -- up [--mode dev|build] [--ttl 48h] [--note text] | refresh [--notify-only] [--note text] | status [--json] | extend [--ttl 48h] | stop",
    );
  let mode: "dev" | "build" = "dev",
    lifetime = ttl(),
    note = "",
    notifyOnly = false;
  while (args.length) {
    const option = args.shift();
    if (option === "--json" && command === "status") continue;
    if (option === "--notify-only" && command === "refresh") {
      notifyOnly = true;
      continue;
    }
    const value = args.shift();
    if (!value) throw Error("Missing option value");
    if (
      option === "--mode" &&
      command === "up" &&
      ["dev", "build"].includes(value)
    )
      mode = value as typeof mode;
    else if (option === "--ttl" && ["up", "extend"].includes(command))
      lifetime = ttl(value);
    else if (
      option === "--note" &&
      ["up", "refresh"].includes(command) &&
      value.length <= 1000
    )
      note = value;
    else throw Error("Invalid option or value");
  }
  return { command, mode, ttl: lifetime, note, notifyOnly };
}
async function main() {
  const input = parse(process.argv.slice(2));
  const tree = await identity(process.cwd());
  const dir = join(stateRoot, tree.id);
  await privateDir(stateRoot);
  await privateDir(dir);
  const socket = join(dir, "control.sock");
  if (input.command === "status") {
    try {
      console.log(JSON.stringify(await call(socket, input, 10000), null, 2));
    } catch {
      const saved = await read<Record<string, unknown>>(
        join(dir, "status.json"),
      );
      const last = String(saved?.status ?? "unavailable");
      console.log(
        JSON.stringify(
          {
            ...saved,
            status:
              ["stopped", "expired"].includes(last) ||
              last.startsWith("failed_")
                ? last
                : "unavailable",
            supervisorAvailable: false,
            detail:
              "No responding supervisor. Use up to create a fresh preview; no saved PID is trusted.",
          },
          null,
          2,
        ),
      );
    }
    return;
  }
  if (input.command === "stop") {
    try {
      await call(socket, input);
    } catch (error) {
      if (
        !["ENOENT", "ECONNREFUSED"].includes(
          (error as NodeJS.ErrnoException).code ?? "",
        )
      )
        throw error;
      console.log(
        JSON.stringify({
          status: "stopped",
          detail: "No responding supervisor; no saved PID was signalled.",
        }),
      );
      return;
    }
    for (let i = 0; i < 100; i++) {
      const saved = await read<Record<string, unknown>>(
        join(dir, "status.json"),
      );
      if (saved?.status === "stopped") {
        console.log(JSON.stringify({ status: "stopped" }));
        return;
      }
      await delay(100);
    }
    throw Error("Shutdown is still in progress; inspect status.");
  }
  const release = await lock(join(dir, "command.lock"));
  try {
    if (input.command !== "up") {
      const result = await call(socket, input);
      console.log(JSON.stringify(result, null, 2));
      return;
    }
    try {
      const current = await call(socket, { command: "status" }, 10000);
      if (current.status === "ready") {
        console.log(JSON.stringify(current, null, 2));
        return;
      }
      throw Error(
        "An existing supervisor is not ready. Inspect status and stop it before starting another.",
      );
    } catch (error) {
      if (
        !["ENOENT", "ECONNREFUSED"].includes(
          (error as NodeJS.ErrnoException).code ?? "",
        )
      )
        throw error;
    }
    await rm(join(dir, "status.json"), { force: true });
    const child = spawn(
      process.execPath,
      [
        "--import",
        "tsx",
        resolve(import.meta.dirname, "runtime.ts"),
        "--daemon",
        dir,
        input.mode,
        String(input.ttl),
        input.note,
      ],
      { cwd: tree.path, detached: true, stdio: "ignore", env: process.env },
    );
    child.unref();
    for (let i = 0; i < 480; i++) {
      await delay(1000);
      const saved = await read<Record<string, unknown>>(
        join(dir, "status.json"),
      );
      if (saved?.status === "ready") {
        const current = await call(socket, { command: "status" }, 10000);
        // Initial send can take 45 seconds; report only after its receipt is persisted.
        if ((current.delivery as { stage: string }).stage !== "not_sent") {
          console.log(JSON.stringify(current, null, 2));
          return;
        }
      }
      if (
        String(saved?.status).startsWith("failed") ||
        ["expired", "stopped"].includes(String(saved?.status))
      )
        throw Error(
          `Preview startup failed at ${saved?.status}. Check prerequisites in docs/previews.md.`,
        );
    }
    throw Error(
      "Startup still pending. Inspect status before retrying; do not assume delivery.",
    );
  } finally {
    await release();
  }
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === resolve(import.meta.filename)
) {
  main().catch((error) => {
    console.error(
      error instanceof Error ? error.message : "Preview command failed",
    );
    process.exitCode = 1;
  });
}
