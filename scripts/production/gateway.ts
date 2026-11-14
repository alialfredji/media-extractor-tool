import { createServer, request, type IncomingMessage } from "node:http";
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
import { isMediaLinkRequest } from "../../apps/server/src/media-link";
import {
  createRemoteJWKSet,
  customFetch,
  jwtVerify,
  type JWTVerifyGetKey,
} from "jose";
import { fetch as proxyFetch, ProxyAgent, type Dispatcher } from "undici";

export interface GatewayConfig {
  origin: string;
  issuer: string;
  jwksUri: string;
  ownerSub: string;
  scope: string;
  proxy: string;
}

export function validateConfig(value: GatewayConfig): GatewayConfig {
  for (const key of ["origin", "issuer", "jwksUri"] as const) {
    const url = new URL(value[key]);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      throw new Error("OAuth endpoints require credential-free HTTPS.");
  }
  if (
    new URL(value.origin).origin !== value.origin ||
    !value.ownerSub ||
    !/^[a-z]+:[a-z]+$/.test(value.scope)
  )
    throw new Error("Invalid gateway identity or scope.");
  if (value.jwksUri !== `${value.issuer}/protocol/openid-connect/certs`)
    throw new Error("JWKS must belong to the configured Keycloak issuer.");
  const proxy = new URL(value.proxy);
  if (
    proxy.protocol !== "http:" ||
    proxy.username ||
    proxy.password ||
    proxy.pathname !== "/"
  )
    throw new Error("A restricted egress proxy is required.");
  return value;
}

export function createVerifier(
  config: GatewayConfig,
  suppliedKey?: JWTVerifyGetKey,
) {
  let key = suppliedKey;
  if (!key) {
    const dispatcher = new ProxyAgent(config.proxy);
    key = createRemoteJWKSet(new URL(config.jwksUri), {
      timeoutDuration: 5000,
      cooldownDuration: 30000,
      [customFetch]: createJwksFetch(dispatcher),
    });
  }
  return async (authorization: string | undefined) => {
    if (!authorization?.startsWith("Bearer ") || authorization.length > 16384)
      throw new Error("Bearer token required.");
    const { payload } = await jwtVerify(authorization.slice(7), key, {
      issuer: config.issuer,
      audience: `${config.origin}/mcp`,
      algorithms: ["RS256"],
      requiredClaims: ["sub", "scope", "exp", "iat"],
      maxTokenAge: "24h",
      clockTolerance: 5,
    });
    if (
      payload.sub !== config.ownerSub ||
      typeof payload.scope !== "string" ||
      !payload.scope.split(" ").includes(config.scope)
    )
      throw new Error("Owner permission required.");
    return payload;
  };
}

// Keep fetch and its dispatcher on the same undici protocol version.
export function createJwksFetch(dispatcher: Dispatcher): typeof fetch {
  return async (url, init) => {
    const response = await proxyFetch(String(url), {
      method: init?.method,
      headers: Object.fromEntries(new Headers(init?.headers)),
      signal: init?.signal,
      dispatcher,
      redirect: "error",
    });
    const reader = response.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (reader) {
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > 1048576)
            throw new Error("JWKS response exceeds its limit.");
          chunks.push(value);
        }
      } finally {
        await reader.cancel();
      }
    }
    return new Response(Buffer.concat(chunks).toString("utf8"), {
      status: response.status,
      headers: Object.fromEntries(response.headers),
    });
  };
}

const hopHeaders = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "authorization",
  "cookie",
  "forwarded",
  "x-forwarded-host",
  "x-forwarded-proto",
  "x-forwarded-for",
]);

function upstreamHeaders(req: IncomingMessage) {
  const headers = { ...req.headers };
  const connectionHeaders = String(headers.connection ?? "")
    .split(",")
    .map((part) => part.trim().toLowerCase());
  for (const name of [...hopHeaders, ...connectionHeaders])
    delete headers[name];
  headers.host = "127.0.0.1:4310";
  if (req.headers.origin) headers.origin = "http://127.0.0.1:4310";
  return headers;
}

export function createGateway(
  config: GatewayConfig,
  suppliedKey?: JWTVerifyGetKey,
  upstreamPort = 4310,
) {
  validateConfig(config);
  const verify = createVerifier(config, suppliedKey);
  const metadataPath = "/.well-known/oauth-protected-resource";
  const server = createServer({ maxHeaderSize: 24576 }, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    if (
      req.headers.host !== new URL(config.origin).host ||
      (req.headers.origin &&
        req.headers.origin !== config.origin &&
        !isMediaLinkRequest(req.method, req.url))
    ) {
      res.writeHead(403).end();
      return;
    }
    // Match raw paths: encoded separators, dot segments and query tricks are not metadata.
    if (
      req.method === "GET" &&
      [metadataPath, `${metadataPath}/mcp`].includes(req.url ?? "")
    ) {
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          resource: `${config.origin}/mcp`,
          authorization_servers: [config.issuer],
          scopes_supported: [config.scope],
          bearer_methods_supported: ["header"],
        }),
      );
      return;
    }
    const path = req.url?.split("?")[0];
    if (
      !(path === "/mcp" || path?.startsWith("/api/")) ||
      !["GET", "HEAD", "POST", "DELETE"].includes(req.method ?? "")
    ) {
      res.writeHead(404).end();
      return;
    }
    try {
      // The extractor validates the per-asset signature and expiry. This does
      // not grant access to any other route or forward OAuth credentials.
      if (!isMediaLinkRequest(req.method, req.url))
        await verify(req.headers.authorization);
    } catch {
      res.setHeader(
        "WWW-Authenticate",
        `Bearer resource_metadata="${config.origin}${metadataPath}", scope="${config.scope}"`,
      );
      res.writeHead(401).end();
      return;
    }
    const upstream = request(
      {
        hostname: "127.0.0.1",
        port: upstreamPort,
        method: req.method,
        path: req.url,
        headers: upstreamHeaders(req),
      },
      (response) => {
        const headers = { ...response.headers };
        for (const name of [...hopHeaders, "set-cookie"]) delete headers[name];
        res.writeHead(response.statusCode ?? 502, headers);
        response.pipe(res);
        response.on("error", () => res.destroy());
      },
    );
    upstream.setTimeout(120000, () => upstream.destroy());
    upstream.on("error", () => {
      if (!res.headersSent) res.writeHead(502).end();
      else res.destroy();
    });
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 8192) {
        upstream.destroy();
        if (!res.headersSent) res.writeHead(413).end();
      }
    });
    req.on("aborted", () => upstream.destroy());
    res.on("close", () => upstream.destroy());
    req.pipe(upstream);
  });
  server.requestTimeout = 120000;
  server.headersTimeout = 10000;
  server.maxHeadersCount = 64;
  server.maxConnections = 64;
  return server;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const config = JSON.parse(
    readFileSync("/run/config/oauth.json", "utf8"),
  ) as GatewayConfig;
  const server = createGateway(config);
  server.listen(4312, "0.0.0.0", () =>
    console.log("Owner-only OAuth gateway ready."),
  );
  for (const signal of ["SIGTERM", "SIGINT"] as const)
    process.once(signal, () => server.close(() => process.exit(0)));
}
