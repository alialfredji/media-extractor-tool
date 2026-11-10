import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import express, { type RequestHandler } from "express";

const cookieName = "__Host-extractor_preview";
function matches(actual: string, expected: string) {
  const a = Buffer.from(actual),
    b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Clear history before asynchronous work; this script contains no server secret.
export const accessScript = `(() => {
 const redeem = () => {
  const fragment = location.hash;
  if (fragment) history.replaceState(null, '', location.pathname + location.search);
  if (!fragment) return;
  const match = /^#access=([A-Za-z0-9_-]{43,128})$/.exec(fragment);
  const fail = () => { const status = document.getElementById('access-status'); if (status) status.textContent = 'This access link is invalid or expired. Open the latest private ready notification.'; };
  if (!match) { fail(); return; }
  fetch('/api/preview/access', {
    method: 'POST', credentials: 'same-origin', cache: 'no-store', referrerPolicy: 'no-referrer',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: match[1] })
  }).then(response => { if (response.ok) location.replace('/'); else fail(); }).catch(fail);
 };
 addEventListener('hashchange', redeem);
 redeem();
})();`;

/** All routes, including files and MCP, share one preview boundary. */
export function previewAccess(access: {
  token: string;
  expiresAt?: number;
  origin?: string;
}): RequestHandler {
  const parse = express.json({ limit: 1024, strict: true, inflate: false });
  return (req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    const landing = () => {
      const nonce = randomBytes(18).toString("base64");
      res.setHeader(
        "Content-Security-Policy",
        `default-src 'none'; script-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
      );
      res
        .type("html")
        .send(
          `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Private preview</title></head><body><main><h1>Private preview</h1><p id="access-status">Open the private access link in your ready notification.</p></main><script nonce="${nonce}">${accessScript}</script></body></html>`,
        );
    };
    if (access.expiresAt !== undefined && Date.now() >= access.expiresAt) {
      if (
        (req.method === "GET" || req.method === "HEAD") &&
        req.originalUrl === "/"
      ) {
        res.status(410);
        landing();
        return;
      }
      res.status(410).json({
        error: {
          code: "preview_expired",
          message: "This preview has expired.",
        },
      });
      return;
    }
    const origin = access.origin;
    // Browser credentials cannot be reused as MCP Bearer tokens.
    const cookie =
      origin && access.expiresAt !== undefined
        ? createHmac("sha256", access.token)
            .update(
              JSON.stringify([
                "extractor-preview-browser-v1",
                origin,
                access.expiresAt,
              ]),
            )
            .digest("base64url")
        : undefined;
    if (req.path === "/api/preview/access" && req.method === "POST") {
      if (!cookie || req.headers.origin !== origin) {
        res.sendStatus(403);
        return;
      }
      if (!req.is("application/json")) {
        res.sendStatus(415);
        return;
      }
      parse(req, res, (error?: { type?: string }) => {
        if (error) {
          res.sendStatus(error.type === "entity.too.large" ? 413 : 400);
          return;
        }
        const body = req.body as unknown;
        if (
          !body ||
          typeof body !== "object" ||
          Array.isArray(body) ||
          Object.keys(body).length !== 1 ||
          !("token" in body) ||
          typeof body.token !== "string" ||
          !/^[A-Za-z0-9_-]{43,128}$/.test(body.token) ||
          !matches(body.token, access.token)
        ) {
          res.sendStatus(401);
          return;
        }
        if (Date.now() >= access.expiresAt!) {
          res.sendStatus(410);
          return;
        }
        res.setHeader(
          "Set-Cookie",
          `${cookieName}=${cookie}; Path=/; Secure; HttpOnly; SameSite=Strict; Expires=${new Date(access.expiresAt!).toUTCString()}`,
        );
        res.status(204).end();
      });
      return;
    }
    const authorization = req.headers.authorization ?? "";
    const cookies = (req.headers.cookie ?? "")
      .split(";")
      .map((value) => value.trim())
      .filter((value) => value.startsWith(cookieName + "="));
    if (
      (authorization.startsWith("Bearer ") &&
        matches(authorization.slice(7), access.token)) ||
      (cookie &&
        cookies.length === 1 &&
        matches(cookies[0]!.slice(cookieName.length + 1), cookie))
    ) {
      next();
      return;
    }
    if (
      (req.method === "GET" || req.method === "HEAD") &&
      req.originalUrl === "/"
    ) {
      landing();
      return;
    }
    res.status(401).json({
      error: {
        code: "unauthorized",
        message: "Open your private preview access link.",
      },
    });
  };
}
