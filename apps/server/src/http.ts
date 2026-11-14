import express, {
  type ErrorRequestHandler,
  type Request,
  type Response,
} from "express";
import { createReadStream, existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { getInputSchema } from "@extractor/contracts";
import { createMcpServer } from "./mcp";
import { ExtractionService, ServiceError, publicError } from "./service";
import { accessScript, previewAccess } from "./access";
import { validateResourceOrigin } from "./runtime";
import { isMediaLinkRequest } from "./media-link";

function hostAllowed(req: Request, publicOrigin?: string) {
  try {
    const host = req.headers.host;
    if (publicOrigin) return host === new URL(publicOrigin).host;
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
if (
  /^http:\/\/(?:127\.0\.0\.1|localhost):\d{4,5}$/.test(
    process.env.EXTRACTOR_DEV_ORIGIN ?? "",
  )
)
  devOrigins.add(process.env.EXTRACTOR_DEV_ORIGIN!);

export function createHttpApp(
  service: ExtractionService,
  options: {
    webDir?: string;
    allowDevOrigins?: boolean;
    devUiOrigin?: string;
    publicOrigin?: string;
    resourceOrigin?: string;
    access?: { token: string; expiresAt?: number };
    deployment?: {
      platform: string;
      label?: string;
      prUrl?: string;
      pr: number;
      sha: string;
      expiresAt?: string;
    };
  } = {},
) {
  const additionalDevOrigin = options.devUiOrigin
    ? new URL(options.devUiOrigin)
    : undefined;
  if (
    additionalDevOrigin &&
    (additionalDevOrigin.protocol !== "http:" ||
      !["127.0.0.1", "localhost"].includes(additionalDevOrigin.hostname) ||
      !additionalDevOrigin.port ||
      additionalDevOrigin.username ||
      additionalDevOrigin.password ||
      additionalDevOrigin.pathname !== "/" ||
      additionalDevOrigin.search ||
      additionalDevOrigin.hash)
  )
    throw new Error("Development UI origin must be a loopback HTTP origin.");
  const resourceOrigin =
    options.resourceOrigin === undefined
      ? undefined
      : validateResourceOrigin(options.resourceOrigin);
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", false);
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Cross-Origin-Resource-Policy", "same-site");
    res.setHeader("Cache-Control", "no-store");
    if (!hostAllowed(req, options.publicOrigin)) {
      res.status(403).json({
        error: {
          code: "forbidden_host",
          message: "Use the configured server address.",
        },
      });
      return;
    }
    const origin = req.headers.origin;
    const sameOrigin =
      origin === (options.publicOrigin ?? requestOrigin(req)) ||
      (!options.publicOrigin &&
        origin ===
          `http://${req.headers.host?.startsWith("localhost:") ? "127.0.0.1" : "localhost"}:${req.socket.localPort}`);
    if (
      origin &&
      !isMediaLinkRequest(req.method, req.originalUrl) &&
      !sameOrigin &&
      !(
        !options.publicOrigin &&
        options.allowDevOrigins !== false &&
        (devOrigins.has(origin) || origin === additionalDevOrigin?.origin)
      )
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
        "Content-Type, Accept, Authorization, MCP-Protocol-Version, MCP-Session-Id, Last-Event-ID",
      );
      res.setHeader("Access-Control-Expose-Headers", "MCP-Session-Id");
    }
    if (req.method === "OPTIONS") {
      res.sendStatus(204);
      return;
    }
    next();
  });
  const access = options.access
    ? previewAccess({ ...options.access, origin: options.publicOrigin })
    : undefined;
  app.use((req, res, next) => {
    if (req.path.startsWith("/api/media/")) {
      if (
        options.access?.expiresAt !== undefined &&
        Date.now() >= options.access.expiresAt
      ) {
        res.sendStatus(410);
        return;
      }
      service.verifyMediaLink(req.method, req.originalUrl);
      next();
    } else if (access) access(req, res, next);
    else next();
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
  app.get("/api/deployment", (_req, res) => {
    res.json(options.deployment ?? null);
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
      detail: req.query.detail,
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
    res.json(
      service.getTranscription(String(req.params.id), {
        detail: req.query.detail as "summary" | "full" | undefined,
        start:
          req.query.start === undefined ? undefined : Number(req.query.start),
        limit:
          req.query.limit === undefined ? undefined : Number(req.query.limit),
      }),
    ),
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
  app.get("/api/extractions/:id/comments", async (req, res) =>
    res.json(
      await service.comments({
        id: String(req.params.id),
        start: req.query.start === undefined ? 0 : Number(req.query.start),
        limit: req.query.limit === undefined ? 50 : Number(req.query.limit),
      }),
    ),
  );
  // Validate again at the decoded route boundary so encoded path spellings can
  // never reach the shared handler as an unsigned media request.
  app.get("/api/media/:id", (req, _res, next) => {
    service.verifyMediaLink(req.method, req.originalUrl);
    next();
  });
  app.get(["/api/assets/:id", "/api/media/:id"], async (req, res) => {
    if (isMediaLinkRequest(req.method, req.originalUrl)) {
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader("X-Robots-Tag", "noindex, nofollow");
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
      // Gateways normalize Origin before proxying. Capability reads use no
      // cookies, so a wildcard lets clients fetch these bytes across origins.
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader(
        "Access-Control-Expose-Headers",
        "Content-Length, Content-Range, Accept-Ranges",
      );
    }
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
          "audio/mp4": "m4a",
          "audio/mpeg": "mp3",
          "audio/ogg": "ogg",
          "audio/wav": "wav",
          "text/plain": "txt",
          "application/json": "json",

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
    const server = createMcpServer(
      service,
      options.publicOrigin ?? resourceOrigin ?? requestOrigin(req),
    );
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
    const staticWeb = express.static(options.webDir, {
      dotfiles: "deny",
      fallthrough: true,
      index: false,
    });
    app.use((req, res, next) => {
      if (options.access) {
        try {
          // Match static's decoded path too: index:false alone still serves
          // direct (including encoded) HTML files without our bootstrap.
          if (/\.html?(?:\/|$)/i.test(decodeURIComponent(req.path))) {
            next();
            return;
          }
        } catch {
          // Let static retain its existing malformed-URL handling.
        }
      }
      staticWeb(req, res, next);
    });
    app.get("/{*path}", (_req, res) => {
      if (options.access) {
        // Existing cookies can bypass the landing; clear/exchange a reopened link
        // before the application's modules execute as well.
        const html = readFileSync(
          resolve(options.webDir!, "index.html"),
          "utf8",
        );
        res
          .type("html")
          .send(
            html.replace("<head>", `<head><script>${accessScript}</script>`),
          );
      } else res.sendFile(resolve(options.webDir!, "index.html"));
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
