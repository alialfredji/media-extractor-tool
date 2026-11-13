import { beforeAll, describe, expect, it } from "vitest";
import { createServer, request as httpRequest } from "node:http";
import { Agent } from "undici";
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type JWTVerifyGetKey,
} from "jose";
import {
  createGateway,
  createJwksFetch,
  createVerifier,
  validateConfig,
  type GatewayConfig,
} from "../scripts/production/gateway";

const config: GatewayConfig = {
  origin: "https://extractor.example.test",
  issuer: "https://auth.example.test/realms/later",
  jwksUri:
    "https://auth.example.test/realms/later/protocol/openid-connect/certs",
  ownerSub: "owner-only",
  scope: "media:extract",
  proxy: "http://egress:3128",
};
let privateKey: CryptoKey;
let jwks: JWTVerifyGetKey;
beforeAll(async () => {
  const pair = await generateKeyPair("RS256");
  privateKey = pair.privateKey;
  jwks = createLocalJWKSet({
    keys: [
      {
        ...(await exportJWK(pair.publicKey)),
        kid: "test",
        alg: "RS256",
        use: "sig",
      },
    ],
  });
});
async function token(overrides: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    iss: config.issuer,
    aud: `${config.origin}/mcp`,
    sub: config.ownerSub,
    scope: config.scope,
    iat: now,
    exp: now + 300,
    ...overrides,
  })
    .setProtectedHeader({ alg: "RS256", kid: "test" })
    .sign(privateKey);
}
describe("production owner boundary", () => {
  it("retrieves bounded JWKS with the installed dispatcher's fetch implementation", async () => {
    const backend = createServer((request, response) => {
      response.setHeader("Content-Type", "application/json");
      response.end(
        request.url === "/oversized" ? "x".repeat(1048577) : '{"keys":[]}',
      );
    });
    await new Promise<void>((resolve) =>
      backend.listen(0, "127.0.0.1", resolve),
    );
    const address = backend.address();
    if (!address || typeof address === "string")
      throw new Error("No backend address");
    const dispatcher = new Agent();
    try {
      const fetcher = createJwksFetch(dispatcher);
      const response = await fetcher(`http://127.0.0.1:${address.port}/jwks`);
      expect(response).toBeInstanceOf(Response);
      expect(await response.json()).toEqual({ keys: [] });
      await expect(
        fetcher(`http://127.0.0.1:${address.port}/oversized`),
      ).rejects.toThrow("limit");
    } finally {
      await dispatcher.close();
      backend.closeAllConnections();
      await new Promise<void>((resolve) => backend.close(() => resolve()));
    }
  });
  it("streams authorized MCP calls without forwarding credentials or proxy identity headers", async () => {
    let forwarded: Record<string, unknown> | undefined;
    const backend = createServer((request, response) => {
      let body = "";
      request.setEncoding("utf8");
      request.on("data", (chunk) => {
        body += chunk;
      });
      request.on("end", () => {
        forwarded = { headers: request.headers, body, path: request.url };
        response.setHeader("Content-Type", "text/event-stream");
        response.end('data: {"jsonrpc":"2.0","id":1,"result":{}}\n\n');
      });
    });
    await new Promise<void>((resolve) =>
      backend.listen(0, "127.0.0.1", resolve),
    );
    const backendAddress = backend.address();
    if (!backendAddress || typeof backendAddress === "string")
      throw new Error("No backend address");
    const gateway = createGateway(config, jwks, backendAddress.port);
    await new Promise<void>((resolve) =>
      gateway.listen(0, "127.0.0.1", resolve),
    );
    const address = gateway.address();
    if (!address || typeof address === "string")
      throw new Error("No gateway address");
    try {
      const bearer = await token();
      const body = '{"jsonrpc":"2.0","id":1,"method":"tools/list"}';
      const result = await new Promise<string>((resolve, reject) => {
        const request = httpRequest(
          `http://127.0.0.1:${address.port}/mcp`,
          {
            method: "POST",
            headers: {
              Host: new URL(config.origin).host,
              Origin: config.origin,
              Authorization: `Bearer ${bearer}`,
              Cookie: "private-browser-session",
              "X-Forwarded-Host": "attacker.example.test",
              "Content-Type": "application/json",
              Connection: "close, x-untrusted-hop",
              "X-Untrusted-Hop": "untrusted",
              "Mcp-Session-Id": "test-session",
            },
          },
          (response) => {
            let data = "";
            response.setEncoding("utf8");
            response.on("data", (chunk) => {
              data += chunk;
            });
            response.on("end", () => resolve(data));
          },
        );
        request.on("error", reject);
        request.end(body);
      });
      expect(result).toContain('data: {"jsonrpc"');
      const value = forwarded as {
        headers: Record<string, string>;
        body: string;
        path: string;
      };
      expect(value.body).toBe(body);
      expect(value.path).toBe("/mcp");
      expect(value.headers.host).toBe("127.0.0.1:4310");
      expect(value.headers.origin).toBe("http://127.0.0.1:4310");
      expect(value.headers["mcp-session-id"]).toBe("test-session");
      for (const name of [
        "authorization",
        "cookie",
        "x-forwarded-host",
        "x-untrusted-hop",
      ])
        expect(value.headers[name]).toBeUndefined();
    } finally {
      for (const server of [gateway, backend]) {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    }
  });
  it("accepts the owner's correctly scoped resource token", async () => {
    expect(
      (await createVerifier(config, jwks)(`Bearer ${await token()}`)).sub,
    ).toBe(config.ownerSub);
  });
  for (const [name, override] of Object.entries({
    owner: { sub: "another-user" },
    audience: { aud: "https://later-api.example.test/mcp" },
    issuer: { iss: "https://attacker.example.test/realms/later" },
    scope: { scope: "notes:read" },
    expiry: { exp: 1000 },
    future: { iat: 9999999999 },
  })) {
    it(`rejects a signed token with wrong ${name}`, async () => {
      await expect(
        createVerifier(config, jwks)(`Bearer ${await token(override)}`),
      ).rejects.toThrow();
    });
  }
  it("rejects a forged signature", async () => {
    const parts = (await token()).split(".");
    const signature = Buffer.from(parts[2], "base64url");
    signature[0] ^= 255;
    parts[2] = signature.toString("base64url");
    await expect(
      createVerifier(config, jwks)(`Bearer ${parts.join(".")}`),
    ).rejects.toThrow();
  });
  it("rejects Basic auth and unbounded token headers", async () => {
    await expect(
      createVerifier(config, jwks)("Basic private"),
    ).rejects.toThrow();
    await expect(
      createVerifier(config, jwks)(`Bearer ${"x".repeat(17000)}`),
    ).rejects.toThrow();
  });
  it("pins the JWKS endpoint to its issuer", () => {
    expect(() =>
      validateConfig({
        ...config,
        jwksUri: "https://attacker.example.test/certs",
      }),
    ).toThrow();
  });
  it("publishes discovery, challenges anonymous calls and rejects cross-origin requests", async () => {
    const server = createGateway(config, jwks);
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("No server address");
    const base = `http://127.0.0.1:${address.port}`;
    const headers = { Host: new URL(config.origin).host };
    const call = (path: string, customHeaders = headers) =>
      new Promise<{ status: number; body: string; challenge?: string }>(
        (resolve, reject) => {
          const request = httpRequest(
            `${base}${path}`,
            { headers: customHeaders },
            (response) => {
              let body = "";
              response.setEncoding("utf8");
              response.on("data", (chunk) => {
                body += chunk;
              });
              response.on("end", () =>
                resolve({
                  status: response.statusCode!,
                  body,
                  challenge: response.headers["www-authenticate"],
                }),
              );
            },
          );
          request.on("error", reject);
          request.end();
        },
      );
    try {
      let r = await call("/.well-known/oauth-protected-resource");
      expect(r.status).toBe(200);
      expect(JSON.parse(r.body).resource).toBe(`${config.origin}/mcp`);
      r = await call("/mcp");
      expect(r.status).toBe(401);
      expect(r.challenge).toContain("resource_metadata=");
      r = await call("/api/assets/example");
      expect(r.status).toBe(401);
      r = await call("/mcp", {
        ...headers,
        Origin: "https://attacker.example.test",
      } as typeof headers);
      expect(r.status).toBe(403);
      r = await call("/mcp", { Host: "untrusted.example.test" });
      expect(r.status).toBe(403);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        server.close((e) => (e ? reject(e) : resolve())),
      );
    }
  });
});
