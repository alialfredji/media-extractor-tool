import { timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";

/** All routes, including files and MCP, share one preview boundary. */
export function previewAccess(access: {
  token: string;
  expiresAt?: number;
}): RequestHandler {
  return (req, res, next) => {
    const authorization = req.headers.authorization ?? "";
    let supplied = "";
    if (authorization.startsWith("Bearer ")) supplied = authorization.slice(7);
    else if (authorization.startsWith("Basic ")) {
      const value = Buffer.from(authorization.slice(6), "base64").toString(
        "utf8",
      );
      if (value.startsWith("preview:")) supplied = value.slice(8);
    }
    const expected = Buffer.from(access.token);
    const actual = Buffer.from(supplied);
    if (
      actual.length !== expected.length ||
      !timingSafeEqual(actual, expected)
    ) {
      res.setHeader(
        "WWW-Authenticate",
        'Basic realm="Private extractor preview", charset="UTF-8"',
      );
      res.status(401).json({
        error: {
          code: "unauthorized",
          message: "Sign in to this private preview.",
        },
      });
      return;
    }
    if (access.expiresAt && Date.now() >= access.expiresAt) {
      res.status(410).json({
        error: {
          code: "preview_expired",
          message: "This preview has expired.",
        },
      });
      return;
    }
    next();
  };
}
