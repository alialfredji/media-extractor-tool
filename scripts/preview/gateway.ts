import express from "express";
import { createServer, request, ServerResponse } from "node:http";
import type { Duplex } from "node:stream";
import { accessScript, previewAccess } from "../../apps/server/src/access";
import { isMediaLinkRequest } from "../../apps/server/src/media-link";

export interface GatewayOptions {
  token: string;
  expiresAt: number;
  origin: string;
  apiPort: number;
  uiPort: number;
}
/** The only tunnel target. API and Vite remain loopback-only. */
export function previewGateway(options: GatewayOptions) {
  const app = express();
  const sockets = new Set<Duplex>();
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    if (
      ![
        new URL(options.origin).host,
        `127.0.0.1:${req.socket.localPort}`,
      ].includes(req.headers.host ?? "") ||
      (req.headers.origin &&
        req.headers.origin !== options.origin &&
        !isMediaLinkRequest(req.method, req.url)) ||
      (req.headers.upgrade && req.headers.origin !== options.origin)
    ) {
      res.sendStatus(403);
      return;
    }
    if (req.path.startsWith("/unlock/")) {
      res.sendStatus(404);
      return;
    }
    next();
  });
  const access = previewAccess(options);
  app.use((req, res, next) => {
    if (
      Date.now() < options.expiresAt &&
      isMediaLinkRequest(req.method, req.url)
    )
      next();
    else access(req, res, next);
  });
  app.use((req, res) => {
    const port = /^\/(api(?:\/|$)|mcp(?:\/|$))/.test(req.url)
      ? options.apiPort
      : options.uiPort;
    const upgrade = req.headers.upgrade?.toLowerCase() === "websocket";
    const headers: Record<string, string> = {
      host: `127.0.0.1:${port}`,
      origin: `http://127.0.0.1:${port}`,
    };
    for (const name of [
      "accept",
      "content-type",
      "content-length",
      "range",
      "mcp-protocol-version",
      "mcp-session-id",
      "last-event-id",
      ...(upgrade
        ? [
            "upgrade",
            "connection",
            "sec-websocket-key",
            "sec-websocket-version",
            "sec-websocket-protocol",
          ]
        : []),
    ]) {
      const value = req.headers[name];
      if (typeof value === "string") headers[name] = value;
    }
    const upstream = request(
      {
        hostname: "127.0.0.1",
        port,
        path: req.url,
        method: req.method,
        headers,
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
              "cache-control",
            ].includes(name)
          )
            res.setHeader(name, value);
        if (
          isMediaLinkRequest(req.method, req.url) &&
          response.headers["access-control-allow-origin"] === "*"
        )
          res.setHeader("Access-Control-Allow-Origin", "*");
        if (response.headers["content-type"]?.includes("text/html")) {
          // Reopened links must clear fragments before Vite or app modules run,
          // including direct/encoded index.html requests with an existing cookie.
          res.removeHeader("content-length");
          let html = "";
          response.on("data", (chunk) => {
            html += chunk.toString();
            if (Buffer.byteLength(html) > 2 * 1024 * 1024) {
              response.destroy();
              res.status(502).end();
            }
          });
          response.on("end", () => {
            res
              .status(response.statusCode ?? 502)
              .end(
                html.replace(
                  /<head(?:\s[^>]*)?>/i,
                  (head) => `${head}<script>${accessScript}</script>`,
                ),
              );
          });
        } else {
          res.writeHead(response.statusCode ?? 502);
          response.pipe(res);
        }
        res.on("close", () => response.destroy());
      },
    );
    upstream.on("upgrade", (response, socket, head) => {
      sockets.add(socket);
      socket.on("close", () => sockets.delete(socket));
      const lines = [`HTTP/1.1 ${response.statusCode} Switching Protocols`];
      for (const [name, value] of Object.entries(response.headers))
        if (value && name !== "set-cookie") lines.push(`${name}: ${value}`);
      req.socket.write(lines.join("\r\n") + "\r\n\r\n");
      if (head.length) req.socket.write(head);
      const incoming = (req as typeof req & { upgradeHead?: Buffer })
        .upgradeHead;
      if (incoming?.length) socket.write(incoming);
      req.socket.pipe(socket).pipe(req.socket);
      req.socket.on("close", () => socket.destroy());
      socket.on("error", () => req.socket.destroy());
    });
    upstream.on("error", () => {
      if (!res.headersSent) res.writeHead(502);
      res.end("Local app unavailable.");
    });
    res.on("close", () => upstream.destroy());
    // Bound requests while retaining streaming responses and cancellation.
    let bytes = 0;
    req.on("data", (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > 8192) {
        upstream.destroy();
        res.status(413).end();
      }
    });
    if (upgrade) upstream.end();
    else req.pipe(upstream);
  });
  const server = createServer(app);
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  server.on("upgrade", (req, socket, head) => {
    const res = new ServerResponse(req);
    res.setHeader("Connection", "close");
    res.assignSocket(socket as Parameters<typeof res.assignSocket>[0]);
    res.on("finish", () => socket.end());
    (req as typeof req & { upgradeHead?: Buffer }).upgradeHead = head;
    app(req, res);
  });
  const revokeConnections = () => {
    for (const socket of sockets) socket.destroy();
  };
  const timer = setInterval(() => {
    if (Date.now() >= options.expiresAt) revokeConnections();
  }, 250);
  timer.unref();
  server.on("close", () => {
    clearInterval(timer);
    revokeConnections();
  });
  return { server, revokeConnections };
}
