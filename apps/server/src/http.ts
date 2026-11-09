import express, {
  type ErrorRequestHandler,
  type Request,
  type Response,
} from "express";
import { createReadStream, existsSync } from "node:fs";
import { resolve } from "node:path";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { getInputSchema } from "@extractor/contracts";
import { createMcpServer } from "./mcp";
import { ExtractionService, ServiceError, publicError } from "./service";

function hostAllowed(req: Request) {
  try {
    const host = req.headers.host;
    if (!host || !/^(127\.0\.0\.1|localhost):\d+$/.test(host)) return false;
    const parsed = new URL(`http://${host}`);
    return Number(parsed.port || 80) === req.socket.localPort;
  } catch {
    return false;
  }
}
function requestOrigin(req: Request) {
  return `http://${req.headers.host}`;
}
const devOrigins = new Set(["http://127.0.0.1:5173", "http://localhost:5173"]);

export function createHttpApp(
  service: ExtractionService,
  options: { webDir?: string; allowDevOrigins?: boolean } = {},
) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", false);
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Cross-Origin-Resource-Policy", "same-site");
    res.setHeader("Cache-Control", "no-store");
    if (!hostAllowed(req)) {
      res.status(403).json({
        error: {
          code: "forbidden_host",
          message: "Use the local server address.",
        },
      });
      return;
    }
    const origin = req.headers.origin;
    const sameOrigin =
      origin === requestOrigin(req) ||
      origin ===
        `http://${req.headers.host?.startsWith("localhost:") ? "127.0.0.1" : "localhost"}:${req.socket.localPort}`;
    if (
      origin &&
      !sameOrigin &&
      !(options.allowDevOrigins !== false && devOrigins.has(origin))
    ) {
      res.status(403).json({
        error: {
          code: "forbidden_origin",
          message: "This origin is not allowed.",
        },
      });
      return;
    }
    if (origin) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.vary("Origin");
      res.setHeader(
        "Access-Control-Allow-Methods",
        "GET, HEAD, POST, DELETE, OPTIONS",
      );
      res.setHeader(
        "Access-Control-Allow-Headers",
        "Content-Type, Accept, MCP-Protocol-Version, MCP-Session-Id, Last-Event-ID",
      );
      res.setHeader("Access-Control-Expose-Headers", "MCP-Session-Id");
    }
    if (req.method === "OPTIONS") {
      res.sendStatus(204);
      return;
    }
    next();
  });
  app.use(
    express.json({
      limit: "8kb",
      strict: true,
      type: ["application/json", "application/*+json"],
    }),
  );
  app.get("/api/health", async (_req, res) => {
    res.json(await service.health());
  });
  app.post("/api/extractions", async (req, res) => {
    const controller = new AbortController();
    const abort = () => {
      if (!res.writableEnded) controller.abort();
    };
    res.on("close", abort);
    try {
      res.json(await service.extract(req.body, controller.signal));
    } finally {
      res.off("close", abort);
    }
  });
  app.get("/api/extractions/:id", (req, res) => {
    const input = getInputSchema.parse({
      id: req.params.id,
      section: req.query.section,
      start:
        req.query.start === undefined ? undefined : Number(req.query.start),
      limit:
        req.query.limit === undefined ? undefined : Number(req.query.limit),
    });
    res.json(service.get(input));
  });
  app.post("/api/downloads", async (req, res) => {
    res.status(202).json(await service.download(req.body));
  });
  app.get("/api/speech/settings", (_req, res) =>
    res.json(service.speechSettings()),
  );
  app.post("/api/speech/settings", (req, res) =>
    res.json(service.speechSettings(req.body)),
  );
  app.post("/api/transcriptions", async (req, res) =>
    res.status(202).json(await service.transcribe(req.body)),
  );
  app.get("/api/transcriptions/:id", (req, res) =>
    res.json(service.getTranscription(String(req.params.id))),
  );
  app.get("/api/transcriptions/:id/export", (req, res) => {
    const file = service.exportTranscription(
      String(req.params.id),
      req.query.format ?? "text",
    );
    res
      .type(file.mime)
      .attachment(
        `transcript-${file.id}.${file.format === "text" ? "txt" : file.format}`,
      )
      .send(file.text);
  });
  app.post("/api/transcriptions/:id/cancel", (req, res) =>
    res.json(service.cancelTranscription(String(req.params.id))),
  );
  app.get("/api/downloads/:id", (req, res) => {
    res.json(service.getDownload(String(req.params.id)));
  });
  app.post("/api/downloads/:id/cancel", (req, res) => {
    res.json(service.cancel(String(req.params.id)));
  });
  app.get("/api/assets/:id", async (req, res) => {
    const asset = await service.readAsset({
      id: String(req.params.id),
      mode: req.query.mode as "preview" | "download" | undefined,
    });
    const mode = req.query.mode === "download" ? "attachment" : "inline";
    const extension =
      (
        {
          "image/jpeg": "jpg",
          "image/png": "png",
          "image/webp": "webp",
          "image/gif": "gif",
          "video/mp4": "mp4",
          "video/webm": "webm",
        } as Record<string, string>
      )[asset.mime] ?? "bin";
    res.setHeader("Content-Type", asset.mime);
    res.setHeader(
      "Content-Disposition",
      `${mode}; filename="asset-${String(req.params.id).replace(/[^a-zA-Z0-9-]/g, "")}.${extension}"`,
    );
    res.setHeader("Accept-Ranges", "bytes");
    let start = 0;
    let end = asset.size - 1;
    if (req.headers.range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
      if (!match || (!match[1] && !match[2])) {
        rangeError(res, asset.size);
        return;
      }
      if (!match[1]) {
        const suffix = Number(match[2]);
        if (!Number.isSafeInteger(suffix) || suffix <= 0) {
          rangeError(res, asset.size);
          return;
        }
        start = Math.max(0, asset.size - suffix);
      } else {
        start = Number(match[1]);
        if (match[2]) end = Math.min(end, Number(match[2]));
      }
      if (
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        start > end ||
        start < 0 ||
        start >= asset.size
      ) {
        rangeError(res, asset.size);
        return;
      }
      res
        .status(206)
        .setHeader("Content-Range", `bytes ${start}-${end}/${asset.size}`);
    }
    res.setHeader("Content-Length", Math.max(0, end - start + 1));
    if (req.method === "HEAD" || asset.size === 0) {
      res.end();
      return;
    }
    if (asset.kind === "bytes") {
      res.end(asset.bytes.subarray(start, end + 1));
      return;
    }
    const stream = createReadStream(asset.file.path, { start, end });
    res.on("close", () => stream.destroy());
    stream.on("error", () => {
      if (!res.headersSent) res.status(410).end();
      else res.destroy();
    });
    stream.pipe(res);
  });
  app.post("/mcp", async (req, res) => {
    const server = createMcpServer(service, requestOrigin(req));
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch {
      if (!res.headersSent)
        res.status(500).json({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32603, message: "MCP request failed." },
        });
    }
  });
  app.all("/mcp", (_req, res) => {
    res.status(405).setHeader("Allow", "POST, OPTIONS");
    res.json({
      jsonrpc: "2.0",
      id: null,
      error: {
        code: -32000,
        message: "Use stateless Streamable HTTP POST requests.",
      },
    });
  });
  app.use("/api", (_req, _res, next) => {
    next(new ServiceError(404, "not_found", "This API route does not exist."));
  });
  if (options.webDir && existsSync(resolve(options.webDir, "index.html"))) {
    app.use(
      express.static(options.webDir, { dotfiles: "deny", fallthrough: true }),
    );
    app.get("/{*path}", (_req, res) => {
      res.sendFile(resolve(options.webDir!, "index.html"));
    });
  }
  const errors: ErrorRequestHandler = (error, _req, res, _next) => {
    if (res.headersSent) {
      res.end();
      return;
    }
    const safe =
      (error as { type?: string }).type === "entity.too.large"
        ? new ServiceError(
            413,
            "request_too_large",
            "The request exceeds 8 KiB.",
          )
        : error instanceof SyntaxError
          ? new ServiceError(400, "invalid_json", "Send a valid JSON request.")
          : publicError(error);
    res
      .status(safe.status)
      .json({ error: { code: safe.code, message: safe.message } });
  };
  app.use(errors);
  return app;
}

function rangeError(res: Response, size: number) {
  res.status(416).setHeader("Content-Range", `bytes */${size}`);
  res.end();
}
