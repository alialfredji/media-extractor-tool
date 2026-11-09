import { createServer, request } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export function previewGateway(options: {
  token: string;
  expiresAt: number;
  hostname: string;
  upstreamPort: number;
}) {
  const tokenMatches = (value: string) => {
    const a = Buffer.from(value);
    const b = Buffer.from(options.token);
    return a.length === b.length && timingSafeEqual(a, b);
  };
  return createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    if (Date.now() >= options.expiresAt) {
      res.writeHead(410);
      res.end("This preview has expired.");
      return;
    }
    const localHost = `127.0.0.1:${req.socket.localPort}`;
    if (
      ![
        options.hostname,
        localHost,
        `localhost:${req.socket.localPort}`,
      ].includes(req.headers.host ?? "")
    ) {
      res.writeHead(403);
      res.end("Host not allowed.");
      return;
    }
    const origin = req.headers.origin;
    if (
      origin &&
      ![
        `https://${options.hostname}`,
        `http://${localHost}`,
        `http://localhost:${req.socket.localPort}`,
      ].includes(origin)
    ) {
      res.writeHead(403);
      res.end("Origin not allowed.");
      return;
    }
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname.startsWith("/unlock/")) {
      if (
        req.method !== "GET" ||
        !tokenMatches(url.pathname.slice("/unlock/".length))
      ) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.setHeader(
        "Set-Cookie",
        `extractor_preview=${options.token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${Math.max(0, Math.floor((options.expiresAt - Date.now()) / 1000))}`,
      );
      res.writeHead(303, { Location: "/" });
      res.end();
      return;
    }
    const cookie =
      req.headers.cookie
        ?.split(";")
        .map((s) => s.trim())
        .find((s) => s.startsWith("extractor_preview="))
        ?.slice("extractor_preview=".length) ?? "";
    if (!tokenMatches(cookie)) {
      if (url.pathname.startsWith("/api/") || url.pathname === "/mcp") {
        res.writeHead(401);
        res.end("Private preview.");
        return;
      }
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
      );
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(
        '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Private Media Extractor Tool preview</title><main style="font:18px/1.6 system-ui;max-width:36rem;margin:12vh auto;padding:24px"><h1>Private preview</h1><p>Open the private sign-in link in your reminder to try Media Extractor Tool.</p><p>This preview expires automatically.</p></main></html>',
      );
      return;
    }
    if (
      url.pathname === "/mcp" ||
      !["GET", "HEAD", "POST"].includes(req.method ?? "")
    ) {
      res.writeHead(404);
      res.end();
      return;
    }
    const chunks: Buffer[] = [];
    let length = 0;
    try {
      for await (const chunk of req) {
        length += chunk.length;
        if (length > 8192) {
          res.writeHead(413);
          res.end("Request too large.");
          return;
        }
        chunks.push(Buffer.from(chunk));
      }
    } catch {
      res.writeHead(400);
      res.end("Invalid request.");
      return;
    }
    const body = Buffer.concat(chunks);
    const headers: Record<string, string> = {
      Host: `127.0.0.1:${options.upstreamPort}`,
      Origin: `http://127.0.0.1:${options.upstreamPort}`,
    };
    for (const name of ["accept", "content-type", "range"])
      if (typeof req.headers[name] === "string")
        headers[name] = req.headers[name];
    if (body.length) headers["content-length"] = String(body.length);
    const upstream = request(
      {
        hostname: "127.0.0.1",
        port: options.upstreamPort,
        path: url.pathname + url.search,
        method: req.method,
        headers,
        timeout: 65000,
      },
      (response) => {
        for (const [name, value] of Object.entries(response.headers))
          if (
            value &&
            ![
              "set-cookie",
              "connection",
              "transfer-encoding",
              "access-control-allow-origin",
            ].includes(name)
          )
            res.setHeader(name, value);
        res.writeHead(response.statusCode ?? 502);
        response.pipe(res);
        res.on("close", () => response.destroy());
      },
    );
    upstream.on("timeout", () => upstream.destroy());
    upstream.on("error", () => {
      if (!res.headersSent) res.writeHead(502);
      res.end("Local app unavailable.");
    });
    res.on("close", () => upstream.destroy());
    upstream.end(body);
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const root = resolve(import.meta.dirname, "..");
  const token = randomBytes(32).toString("hex");
  const hostname = process.env.PREVIEW_HOSTNAME ?? "tunnel-4311.alfredji.com";
  const expiresAt = Date.now() + 75 * 60 * 1000;
  await mkdir(resolve(root, "data"), { recursive: true });
  await writeFile(
    resolve(root, "data/preview-access.json"),
    JSON.stringify({ url: `https://${hostname}/unlock/${token}`, expiresAt }),
    { mode: 0o600 },
  );
  const server = previewGateway({
    token,
    expiresAt,
    hostname,
    upstreamPort: 4310,
  });
  server.listen(4311, "127.0.0.1", () =>
    console.log(
      "Protected preview gateway: http://127.0.0.1:4311 (private link saved locally)",
    ),
  );
  const expiry = setTimeout(() => server.close(), expiresAt - Date.now());
  expiry.unref();
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.once(signal, () => server.close(() => process.exit(0)));
}
