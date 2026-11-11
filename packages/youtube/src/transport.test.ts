import { afterEach, expect, it, vi } from "vitest";
import { createServer, request } from "node:http";
import { connect, type Socket } from "node:net";
import {
  proxyTunnel,
  isPublicAddress,
  fetchBounded,
} from "../../transport/src/index";

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(cleanup.splice(0).map((fn) => fn()));
});

it("uses a local relay for bounded requests and revalidates redirect policy", async () => {
  const sockets = new Set<Socket>();
  const origin = createServer((req, res) => {
    if (req.url === "/redirect") {
      res.writeHead(302, { location: "http://rejected.example/media" }).end();
    } else if (req.url === "/stall") {
      // Cancellation must close this connection without receiving a body.
    } else res.writeHead(200, { "content-type": "text/plain" }).end("fixture");
  });
  const proxy = createServer();
  for (const server of [origin, proxy]) {
    server.on("connection", (socket) => {
      sockets.add(socket);
      socket.once("close", () => sockets.delete(socket));
    });
    server.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.once("listening", resolve));
    cleanup.push(
      () =>
        new Promise<void>((resolve) => {
          for (const socket of sockets) socket.destroy();
          server.close(() => resolve());
        }),
    );
  }
  const address = origin.address(),
    proxyAddress = proxy.address();
  if (
    !address ||
    typeof address === "string" ||
    !proxyAddress ||
    typeof proxyAddress === "string"
  )
    throw new Error("No listener");
  proxy.on("request", (req, res) => {
    const url = new URL(req.url ?? "/", "http://allowed.example");
    if (url.hostname !== "allowed.example") {
      res.writeHead(403).end();
      return;
    }
    const upstream = request(
      { hostname: "127.0.0.1", port: address.port, path: url.pathname },
      (response) => {
        res.writeHead(response.statusCode ?? 500, response.headers);
        response.pipe(res);
      },
    );
    res.on("close", () => upstream.destroy());
    upstream.on("error", () => res.destroy());
    req.pipe(upstream);
  });
  proxy.on("connect", (req, socket, head) => {
    if (req.url !== "allowed.example:80" && req.url !== "allowed.example") {
      socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
      return;
    }
    const upstream = connect(address.port, "127.0.0.1", () => {
      socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head.length) upstream.write(head);
      socket.pipe(upstream).pipe(socket);
    });
    socket.on("close", () => upstream.destroy());
    upstream.on("error", () => socket.destroy());
  });
  vi.stubEnv("EXTRACTOR_EGRESS_PROXY", `http://127.0.0.1:${proxyAddress.port}`);
  const validateUrl = (value: string) => {
    const url = new URL(value);
    if (url.hostname !== "allowed.example")
      throw new Error("Rejected fixture destination");
    return url;
  };
  expect(
    (
      await fetchBounded("http://allowed.example/media", { validateUrl })
    ).bytes.toString(),
  ).toBe("fixture");
  await expect(
    fetchBounded("http://allowed.example/redirect", { validateUrl }),
  ).rejects.toThrow(/Rejected fixture destination/);
  await expect(
    fetchBounded("http://allowed.example/stall", {
      validateUrl,
      signal: AbortSignal.timeout(50),
    }),
  ).rejects.toThrow();
  await vi.waitFor(() => expect(sockets.size).toBe(0));
});
async function relay(status: number | "hang") {
  const sockets = new Set<Socket>();
  const server = createServer();
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
  });
  server.on("connect", (_req, socket) => {
    if (status !== "hang") socket.write(`HTTP/1.1 ${status} Fixture\r\n\r\n`);
  });
  server.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  cleanup.push(
    () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => resolve());
      }),
  );
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No listener");
  return new URL(`http://127.0.0.1:${address.port}`);
}

it("establishes a CONNECT tunnel and closes it on cancellation", async () => {
  const controller = new AbortController();
  const socket = await proxyTunnel(
    await relay(200),
    "media.example:443",
    controller.signal,
  );
  controller.abort();
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(socket.destroyed).toBe(true);
});
it("rejects failed CONNECT and bounded cancellation of stalled relays", async () => {
  await expect(
    proxyTunnel(
      await relay(403),
      "media.example:443",
      AbortSignal.timeout(1000),
    ),
  ).rejects.toThrow(/rejected/);
  await expect(
    proxyTunnel(
      await relay("hang"),
      "media.example:443",
      AbortSignal.timeout(30),
    ),
  ).rejects.toThrow();
});
it("rejects private and mixed-family local addresses independently of provider policy", () => {
  for (const address of [
    "127.0.0.1",
    "10.1.1.1",
    "::1",
    "::ffff:127.0.0.1",
    "2001:db8::1",
  ])
    expect(isPublicAddress(address)).toBe(false);
  expect(isPublicAddress("8.8.8.8")).toBe(true);
});
