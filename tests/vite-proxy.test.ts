import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";

const root = join(import.meta.dirname, "..");
const servers: Server[] = [];
const children: ChildProcess[] = [];

async function listen(server: Server) {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return (server.address() as { port: number }).port;
}

async function upstream(name: string) {
  const port = await listen(
    createServer((req, res) => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ target: name, path: req.url }));
    }),
  );
  return `http://127.0.0.1:${port}`;
}

async function vite(env: Record<string, string>) {
  const probe = createServer();
  const port = await listen(probe);
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  servers.splice(servers.indexOf(probe), 1);

  const child = spawn(
    process.execPath,
    [join(root, "node_modules/vite/bin/vite.js")],
    {
      cwd: join(root, "apps/web"),
      env: {
        ...process.env,
        PREVIEW_UI_PORT: String(port),
        ...env,
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  children.push(child);
  let output = "";
  child.stdout?.on("data", (chunk) => (output += chunk.toString()));
  child.stderr?.on("data", (chunk) => (output += chunk.toString()));
  const base = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 100; attempt++) {
    if (child.exitCode !== null) throw Error(`Vite exited: ${output}`);
    try {
      if ((await fetch(base, { signal: AbortSignal.timeout(300) })).ok)
        return base;
    } catch {
      // Wait for the owned Vite listener.
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw Error(`Vite did not start: ${output}`);
}

afterEach(async () => {
  await Promise.all(
    children.splice(0).map(
      (child) =>
        new Promise<void>((resolve) => {
          if (child.exitCode !== null) return resolve();
          child.once("exit", () => resolve());
          child.kill("SIGTERM");
        }),
    ),
  );
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
          server.closeAllConnections();
        }),
    ),
  );
});

it("routes direct preview Vite API and MCP requests to its allocated server despite an inherited alias", async () => {
  const stale = await upstream("stale");
  const allocated = await upstream("allocated");
  const base = await vite({
    EXTRACTOR_DEV_API_ORIGIN: stale,
    EXTRACTOR_PORT: new URL(allocated).port,
    PREVIEW_PUBLIC_HOST: "preview.example",
  });
  const paths = ["/api/health", "/mcp"];
  const routed = await Promise.all(
    paths.map(async (path) => (await fetch(base + path)).json()),
  );
  expect(routed).toEqual(paths.map((path) => ({ target: "allocated", path })));
});

it("keeps the explicit API origin for standalone Vite development", async () => {
  const standalone = await upstream("standalone");
  const base = await vite({
    EXTRACTOR_DEV_API_ORIGIN: standalone,
    EXTRACTOR_PORT: "4310",
    PREVIEW_PUBLIC_HOST: "",
  });
  for (const path of ["/api/health", "/mcp"])
    expect(await (await fetch(base + path)).json()).toEqual({
      target: "standalone",
      path,
    });
});
