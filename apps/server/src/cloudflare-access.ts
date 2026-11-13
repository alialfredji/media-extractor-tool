import type { RequestHandler } from "express";
import {
  createRemoteJWKSet,
  customFetch,
  jwtVerify,
  type JWTVerifyGetKey,
} from "jose";
import { fetch, ProxyAgent } from "undici";

export type CloudflareAccessConfig = {
  publicOrigin: string;
  issuer: string;
  audience: string;
  ownerEmail: string;
  egressProxy: string;
};

export function validateCloudflareAccess(config: CloudflareAccessConfig) {
  const origin = new URL(config.publicOrigin);
  if (
    origin.origin !== config.publicOrigin ||
    origin.protocol !== "https:" ||
    origin.port ||
    origin.username ||
    origin.password ||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(
      origin.hostname,
    ) ||
    /(?:^|\.)(?:local|localhost|internal|localdomain)$/.test(origin.hostname) ||
    origin.hostname.endsWith(".home.arpa")
  )
    throw new Error("Production public origin must be a public HTTPS origin.");
  if (
    !/^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.cloudflareaccess\.com$/.test(
      config.issuer,
    )
  )
    throw new Error(
      "Access issuer must be the exact Cloudflare team HTTPS origin.",
    );
  if (!/^[a-f0-9]{64}$/.test(config.audience))
    throw new Error(
      "Access audience must be the application's 64-character AUD tag.",
    );
  if (
    config.ownerEmail.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(config.ownerEmail)
  )
    throw new Error("Access requires one exact owner email address.");
  const proxy = new URL(config.egressProxy);
  if (
    proxy.protocol !== "http:" ||
    proxy.hostname !== "127.0.0.1" ||
    !proxy.port ||
    proxy.username ||
    proxy.password ||
    proxy.pathname !== "/" ||
    proxy.search ||
    proxy.hash
  )
    throw new Error(
      "Production egress proxy must be an explicit loopback HTTP port.",
    );
  return { ...config, ownerEmail: config.ownerEmail.toLowerCase() };
}

function assertionKeys(config: CloudflareAccessConfig) {
  const url = `${config.issuer}/cdn-cgi/access/certs`;
  return createRemoteJWKSet(new URL(url), {
    timeoutDuration: 5000,
    cacheMaxAge: 600_000,
    cooldownDuration: 30_000,
    [customFetch]: async (target, options) => {
      // Key discovery never follows token-controlled jku/x5u URLs or redirects.
      if (target !== url) throw new Error("Unexpected signing-key endpoint.");
      const dispatcher = new ProxyAgent(config.egressProxy);
      try {
        const response = await fetch(target, {
          ...options,
          headers: Object.fromEntries(options.headers.entries()),
          dispatcher,
        });
        if (response.status !== 200 || !response.body) {
          await response.body?.cancel();
          throw new Error("Signing keys unavailable.");
        }
        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let length = 0;
        try {
          while (true) {
            const chunk = await reader.read();
            if (chunk.done) break;
            length += chunk.value.length;
            if (length > 64 * 1024)
              throw new Error("Signing keys exceed limit.");
            chunks.push(chunk.value);
          }
        } finally {
          await reader.cancel();
        }
        return new Response(Buffer.concat(chunks), { status: 200 });
      } finally {
        await dispatcher.close();
      }
    },
  });
}

export function cloudflareAccess(
  supplied: CloudflareAccessConfig,
  keys?: JWTVerifyGetKey,
): RequestHandler {
  const config = validateCloudflareAccess(supplied);
  const verifyKey = keys ?? assertionKeys(config);
  const metadataUrl = `${config.publicOrigin}/.well-known/oauth-protected-resource/mcp`;
  return async (req, res, next) => {
    if (
      ["GET", "HEAD"].includes(req.method) &&
      [
        "/.well-known/oauth-protected-resource",
        "/.well-known/oauth-protected-resource/mcp",
      ].includes(req.path)
    ) {
      res.json({
        resource: `${config.publicOrigin}/mcp`,
        authorization_servers: [config.publicOrigin],
        bearer_methods_supported: ["header"],
      });
      return;
    }
    const token = req.headers["cf-access-jwt-assertion"];
    if (
      typeof token === "string" &&
      token.length > 0 &&
      token.length <= 16_384
    ) {
      try {
        const { payload } = await jwtVerify(token, verifyKey, {
          algorithms: ["RS256"],
          issuer: config.issuer,
          audience: config.audience,
          requiredClaims: ["exp", "iat", "sub", "email", "type"],
          maxTokenAge: 900,
          clockTolerance: 5,
        });
        if (
          typeof payload.email === "string" &&
          payload.email.toLowerCase() === config.ownerEmail &&
          typeof payload.sub === "string" &&
          payload.sub.length > 0 &&
          payload.type === "app" &&
          typeof payload.iat === "number" &&
          typeof payload.exp === "number" &&
          payload.exp > payload.iat &&
          payload.exp - payload.iat <= 900
        ) {
          next();
          return;
        }
      } catch {
        // Never return or log assertion contents, verifier errors, or key URLs.
      }
    }
    res.setHeader(
      "WWW-Authenticate",
      `Bearer resource_metadata="${metadataUrl}"`,
    );
    res.status(401).json({
      error: {
        code: "unauthorized",
        message: "Sign in through the configured access provider.",
      },
    });
  };
}
