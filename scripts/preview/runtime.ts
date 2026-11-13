import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { createServer as netServer } from "node:net";
import { chmod, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { previewGateway } from "./gateway";
import { delay, lock, privateDir, save, source, stateRoot } from "./state";
import { notify } from "./notify";

interface Owned {
  child: ChildProcess;
  identity: string;
  name: string;
  exited: boolean;
  completed: Promise<number | null>;
}
export function formatPreviewNotification(
  branch: string,
  link: string,
  expiresAt: number,
  note: string,
) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZoneName: "short",
    timeZone: "Europe/Stockholm",
  }).formatToParts(expiresAt);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((value) => value.type === type)!.value;
  const expiry = `${part("day")} ${part("month")} ${part("year")} at ${part("hour")}:${part("minute")} ${part("timeZoneName")} (Europe/Stockholm)`;
  const notes = note
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^[-*•]\s+/, ""))
    .filter(Boolean)
    .map((line) => `• ${line}`);
  return [
    `Media Extractor — ${branch}`,
    `• Preview: <${link}|Open preview>`,
    `• Expires: ${expiry}`,
    ...notes,
  ].join("\n");
}
export function processIdentity(pid: number) {
  try {
    return execFileSync(
      "ps",
      ["-p", String(pid), "-o", "lstart=", "-o", "pgid="],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    ).trim();
  } catch {
    return "";
  }
}
export async function freePorts(count: number) {
  const servers = Array.from({ length: count }, () => netServer());
  try {
    for (const s of servers)
      await new Promise<void>((resolve, reject) => {
        s.once("error", reject);
        s.listen(0, "127.0.0.1", resolve);
      });
    return servers.map((s) => (s.address() as { port: number }).port);
  } finally {
    await Promise.all(
      servers.map(
        (s) => new Promise<void>((resolve) => s.close(() => resolve())),
      ),
    );
  }
}
export async function run(
  dir: string,
  mode: "dev" | "build",
  lifetime: number,
  note: string,
) {
  process.umask(0o077);
  const cwd = process.cwd();
  if (existsSync(join(cwd, ".env.local")))
    process.loadEnvFile(join(cwd, ".env.local"));
  const owned: Owned[] = [];
  let app: Owned | undefined;
  let ending = false,
    busy = true;
  let stage = "starting";
  const options = {
    token: randomBytes(32).toString("base64url"),
    expiresAt: Date.now() + lifetime,
    origin: "https://pending.invalid",
    apiPort: 0,
    uiPort: 0,
  };
  let gateway = previewGateway(options);
  const linkFile = join(dir, "open-preview.txt");
  let delivery: Record<string, unknown> = { success: false, stage: "not_sent" };
  let gatewayPort = 0;
  const status = () => ({
    status: stage,
    mode,
    source: source(cwd),
    mutable: mode === "dev",
    origin: options.origin,
    expiresAt: new Date(options.expiresAt).toISOString(),
    ports: { api: options.apiPort, ui: options.uiPort, gateway: gatewayPort },
    privateLinkFile: linkFile,
    delivery,
    processes: owned.map((o) => ({
      name: o.name,
      pid: o.child.pid,
      identity: o.identity,
    })),
  });
  const persist = () => save(join(dir, "status.json"), status());
  const launch = (
    command: string,
    args: string[],
    name: string,
    env = process.env,
  ) => {
    const child = spawn(
      process.execPath,
      [
        "--import",
        "tsx",
        join(import.meta.dirname, "child.ts"),
        command,
        ...args,
      ],
      {
        cwd,
        env,
        detached: true,
        stdio: ["ignore", "pipe", "pipe", "ipc"],
      },
    );
    let finish!: (code: number | null) => void;
    const completed = new Promise<number | null>((resolve) => {
      finish = resolve;
    });
    const item: Owned = {
      child,
      exited: false,
      completed,
      identity: child.pid ? processIdentity(child.pid) : "",
      name,
    };
    owned.push(item);
    const ended = (code: number | null) => {
      item.exited = true;
      finish(code);
    };
    child.on(
      "message",
      (message: { exited?: boolean; code: number | null }) => {
        if (message.exited) ended(message.code);
      },
    );
    child.on("exit", ended);
    child.on("error", () => ended(1));
    // Bounded tail only, no raw stream persistence (tools may echo credentials).
    let tail = "";
    const capture = (chunk: Buffer) => {
      tail = (
        tail + chunk.toString().replace(/#access=[^\s]+/g, "#access=[redacted]")
      ).slice(-65536);
    };
    child.stdout!.on("data", capture);
    child.stderr!.on("data", capture);
    child.on("error", () => {});
    return { item, tail: () => tail };
  };
  const terminate = async (item: Owned) => {
    const pid = item.child.pid;
    // Never use a persisted PID for signalling. Match the live child and start identity.
    if (
      pid &&
      item.child.exitCode === null &&
      item.child.signalCode === null &&
      item.identity &&
      processIdentity(pid) === item.identity
    ) {
      try {
        process.kill(-pid, "SIGTERM");
      } catch {
        /* already exited */
      }
      for (
        let i = 0;
        i < 30 &&
        item.child.exitCode === null &&
        item.child.signalCode === null;
        i++
      )
        await delay(100);
      if (processIdentity(pid) === item.identity) {
        try {
          process.kill(-pid, "SIGKILL");
        } catch {
          /* already exited */
        }
      }
    }
    const index = owned.indexOf(item);
    if (index >= 0) owned.splice(index, 1);
  };
  const control = createServer(async (req, res) => {
    try {
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 4096) throw Error("Control request too large");
      }
      const input = JSON.parse(body);
      if (input.command === "status") {
        res.end(JSON.stringify(await healthyStatus()));
        return;
      }
      if (input.command === "stop") {
        res.end(JSON.stringify({ status: "stopping" }));
        void stop("stopped");
        return;
      }
      if (busy)
        throw Error(
          "Preview operation in progress; inspect status before retrying.",
        );
      if (Date.now() >= options.expiresAt || ending)
        throw Error("Preview expired; use up for a fresh grant.");
      busy = true;
      try {
        if (input.command === "refresh") {
          if (!input.notifyOnly) {
            stage = "refreshing";
            await persist();
            gateway.revokeConnections();
            if (app) await terminate(app);
            await startApp();
            gateway.revokeConnections();
            await new Promise<void>((resolve) =>
              gateway.server.close(() => resolve()),
            );
            const updated = (await import(
              `./gateway.ts?refresh=${Date.now()}`
            )) as typeof import("./gateway");
            gateway = updated.previewGateway(options);
            await new Promise<void>((resolve, reject) => {
              gateway.server.once("error", reject);
              gateway.server.listen(gatewayPort, "127.0.0.1", resolve);
            });
          }
          await readiness();
          stage = "ready";
          await deliver(
            input.note ?? "Preview refreshed; the app briefly restarted.",
          );
        } else if (input.command === "extend") {
          if (
            !Number.isFinite(input.ttl) ||
            input.ttl <= 0 ||
            input.ttl > 7 * 86400000
          )
            throw Error("Invalid TTL");
          options.expiresAt = Date.now() + input.ttl;
          gateway.revokeConnections();
          await persist();
          await deliver(
            "Preview extended. Reopen this private link to renew browser access.",
          );
        } else throw Error("Unknown preview command");
        await persist();
        res.end(JSON.stringify(status()));
      } finally {
        busy = false;
      }
    } catch {
      res.statusCode = 409;
      res.end(
        JSON.stringify({
          error:
            "Preview operation failed. Inspect status; a failed refresh requires stop then up.",
        }),
      );
    }
  });
  const stop = async (reason: string) => {
    if (ending) return;
    ending = true;
    stage = reason;
    gateway.revokeConnections();
    gateway.server.close();
    control.close();
    for (const item of [...owned].reverse()) await terminate(item);
    await rm(linkFile, { force: true });
    await rm(join(dir, "artifacts"), { recursive: true, force: true });
    await persist();
    process.exit(reason.startsWith("failed") ? 1 : 0);
  };
  for (const signal of ["SIGTERM", "SIGINT"] as const)
    process.once(signal, () => {
      void stop("stopped");
    });
  const probe = async (url: string, headers?: Record<string, string>) => {
    try {
      return (
        (await fetch(url, { headers, signal: AbortSignal.timeout(3000) }))
          .status === 200
      );
    } catch {
      return false;
    }
  };
  const healthyStatus = async () => {
    const value = status();
    if (Date.now() >= options.expiresAt) value.status = "expired";
    else if (
      stage === "ready" &&
      (!(await probe(`http://127.0.0.1:${gatewayPort}/api/health`, {
        Host: new URL(options.origin).host,
        Authorization: `Bearer ${options.token}`,
      })) ||
        owned.some((o) => o.exited))
    )
      value.status = "unavailable";
    return value;
  };
  const readiness = async () => {
    for (let i = 0; i < 60; i++) {
      if (
        await probe(options.origin + "/api/health", {
          Authorization: `Bearer ${options.token}`,
        })
      ) {
        const anonymous = await fetch(options.origin + "/api/health", {
          signal: AbortSignal.timeout(5000),
        });
        if (anonymous.status !== 401) throw Error("Anonymous boundary failed");
        return;
      }
      if (owned.some((o) => o.exited)) throw Error("Child exited");
      await delay(1000);
    }
    throw Error("Public readiness timeout");
  };
  const deliver = async (message: string) => {
    const link = options.origin + "/#access=" + options.token;
    await writeFile(linkFile, link + "\n", { mode: 0o600 });
    delivery = await notify(
      formatPreviewNotification(
        source(cwd).branch,
        link,
        options.expiresAt,
        message,
      ),
    );
  };
  const appEnv = () => {
    const env = { ...process.env };
    // This is the existing local runtime behind an authenticated gateway, not the remote container runtime.
    for (const key of [
      "EXTRACTOR_PUBLIC_ORIGIN",
      "EXTRACTOR_TOKEN_FILE",
      "EXTRACTOR_EXPIRES_AT",
      "EXTRACTOR_REVISION",
      "EXTRACTOR_PR",
      "EXTRACTOR_PR_URL",
    ])
      delete env[key];
    return {
      ...env,
      EXTRACTOR_HOST: "127.0.0.1",
      EXTRACTOR_PORT: String(options.apiPort),
      EXTRACTOR_DATA_DIR: join(dir, "artifacts"),
      SPEECH_BUDGET_DIR: join(dir, "speech-budget"),
      PREVIEW_UI_PORT: String(options.uiPort),
      PREVIEW_PUBLIC_HOST: new URL(options.origin).host,
    };
  };
  const startApp = async () => {
    const env = appEnv();
    if (mode === "build") {
      const build = launch("npm", ["run", "build"], "build", env).item;
      const code = await Promise.race([
        build.completed,
        delay(120000).then(() => 1),
      ]);
      await terminate(build);
      if (code !== 0) throw Error("Build failed");
    }
    app = launch(
      "npm",
      mode === "dev" ? ["run", "dev"] : ["start"],
      "app",
      env,
    ).item;
    for (let i = 0; i < 60; i++) {
      if (app.exited) throw Error("App exited");
      if (
        (await probe(`http://127.0.0.1:${options.apiPort}/api/health`)) &&
        (mode === "build" ||
          (await probe(`http://127.0.0.1:${options.uiPort}/`)))
      )
        return;
      await delay(500);
    }
    throw Error("App readiness timeout");
  };
  const watchdog = setInterval(() => {
    if (Date.now() >= options.expiresAt) void stop("expired");
    else if (!busy && owned.some((o) => o.exited))
      void stop("failed_child_exit");
  }, 500);
  watchdog.unref();
  try {
    await privateDir(dir);
    await privateDir(join(dir, "artifacts"));
    await privateDir(join(dir, "speech-budget"));
    await rm(join(dir, "control.sock"), { force: true });
    await new Promise<void>((resolve, reject) => {
      control.once("error", reject);
      control.listen(join(dir, "control.sock"), resolve);
    });
    await chmod(join(dir, "control.sock"), 0o600);
    await new Promise<void>((resolve, reject) => {
      gateway.server.once("error", reject);
      gateway.server.listen(0, "127.0.0.1", resolve);
    });
    gatewayPort = (gateway.server.address() as { port: number }).port;
    stage = "starting_tunnel";
    await persist();
    const tunnel = launch(
      "cloudflared",
      [
        "tunnel",
        "--config",
        "/dev/null",
        "--no-autoupdate",
        "--url",
        `http://127.0.0.1:${gatewayPort}`,
        "--metrics",
        "127.0.0.1:0",
      ],
      "tunnel",
    );
    for (let i = 0; i < 90; i++) {
      const match = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(
        tunnel.tail(),
      );
      if (match) {
        options.origin = match[0];
        break;
      }
      if (tunnel.item.exited) throw Error("Tunnel exited");
      await delay(1000);
    }
    if (options.origin === "https://pending.invalid")
      throw Error("Tunnel URL timeout");
    stage = "starting_app";
    await persist();
    const release = await lock(join(stateRoot, "allocation.lock"), 120000);
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const ports = await freePorts(2);
        options.apiPort = ports[0]!;
        options.uiPort = mode === "build" ? ports[0]! : ports[1]!;
        try {
          await startApp();
          break;
        } catch (error) {
          if (app) await terminate(app);
          if (attempt === 2) throw error;
        }
      }
    } finally {
      await release();
    }
    stage = "verifying";
    await persist();
    await readiness();
    stage = "ready";
    await persist();
    await deliver(note);
    await persist();
    busy = false;
  } catch {
    await stop("failed_" + stage);
  }
}
// Avoid execution on test imports.
if (process.argv[2] === "--daemon") {
  await run(
    process.argv[3]!,
    process.argv[4] as "dev" | "build",
    Number(process.argv[5]),
    process.argv[6] ??
      "Open the link, test extraction/download, then request a small revision.",
  );
}
