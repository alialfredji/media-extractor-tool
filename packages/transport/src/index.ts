import { lookup } from "node:dns/promises";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { Agent, ProxyAgent, fetch } from "undici";
import { request } from "node:http";
import type { Socket } from "node:net";

// In a remote deployment, the container has no direct egress. The separate
// CONNECT guard independently checks domains and DNS before opening a socket.
export function egressProxy(): URL | undefined {
  const value = process.env.EXTRACTOR_EGRESS_PROXY;
  if (!value) return undefined;
  const url = new URL(value);
  if (
    url.protocol !== "http:" ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw new Error("Invalid isolated egress proxy configuration.");
  return url;
}

export function proxyTunnel(
  proxy: URL,
  authority: string,
  signal: AbortSignal,
): Promise<Socket> {
  signal.throwIfAborted();
  return new Promise((accept, reject) => {
    const req = request(proxy, {
      method: "CONNECT",
      path: authority,
      signal,
      timeout: 10_000,
    });
    req.on("timeout", () => req.destroy(new Error("Egress proxy timed out.")));
    req.on("error", () =>
      reject(new Error("Isolated egress proxy unavailable.")),
    );
    req.on("connect", (res, socket, head) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        reject(new Error("Isolated egress proxy rejected the destination."));
      } else {
        if (head.length) socket.unshift(head);
        const abort = () => socket.destroy();
        signal.addEventListener("abort", abort, { once: true });
        socket.once("close", () => signal.removeEventListener("abort", abort));
        if (signal.aborted) socket.destroy();
        accept(socket as Socket);
      }
    });
    req.end();
  });
}

const denied = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  denied.addSubnet(address, prefix, "ipv4");
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !denied.check(address, "ipv4");
  // Only global unicast IPv6, excluding transition mechanisms and documentation.
  if (family !== 6 || !/^[23][0-9a-f]{3}:/i.test(address)) return false;
  return !/^(?:2001:(?:0:|db8:|10:|20:)|2002:)/i.test(address);
}
export async function resolvePublic(
  hostname: string,
  signal: AbortSignal = AbortSignal.timeout(10_000),
) {
  signal.throwIfAborted();
  let onAbort: (() => void) | undefined;
  const addresses = await Promise.race([
    lookup(hostname, { all: true, verbatim: true }),
    new Promise<never>((_accept, reject) => {
      onAbort = () =>
        reject(new Error("Destination lookup cancelled or timed out."));
      signal.addEventListener("abort", onAbort, { once: true });
    }),
  ]).finally(() => {
    if (onAbort) signal.removeEventListener("abort", onAbort);
  });
  if (!addresses.length || addresses.some((x) => !isPublicAddress(x.address)))
    throw new Error("The destination resolves to a non-public address.");
  return addresses.sort((a, b) => a.family - b.family);
}
export async function fetchBounded(
  value: string,
  options: {
    validateUrl: (value: string) => URL;
    signal?: AbortSignal;
    maxBytes?: number;
    method?: "GET" | "POST";
    body?: string;
    userAgent?: string;
    headers?: Record<string, string>;
    headersForUrl?: (url: URL) => Record<string, string>;
    onResponseCookies?: (url: URL, cookies: string[]) => void;
  },
) {
  let current = value;
  const signal = options.signal
    ? AbortSignal.any([options.signal, AbortSignal.timeout(20_000)])
    : AbortSignal.timeout(20_000);
  for (let redirect = 0; redirect <= 4; redirect++) {
    signal.throwIfAborted();
    const url = options.validateUrl(current);
    const proxy = egressProxy();
    // Internal-only containers cannot resolve public DNS. The only egress
    // relay resolves, rejects non-public/mixed answers and pins its socket.
    const addresses = proxy ? [] : await resolvePublic(url.hostname, signal);
    signal.throwIfAborted();
    const pinned = ((_host: string, opts: any, callback: any) =>
      opts.all
        ? callback(null, addresses)
        : callback(
            null,
            addresses[0].address,
            addresses[0].family,
          )) as LookupFunction;
    const dispatcher = proxy
      ? new ProxyAgent(proxy.href)
      : new Agent({
          connect: { lookup: pinned, timeout: 10_000 },
        });
    try {
      const response = await fetch(url, {
        dispatcher,
        redirect: "manual",
        signal,
        method: options.method ?? "GET",
        body: options.body,
        headers: {
          ...(options.userAgent ? { "user-agent": options.userAgent } : {}),
          "accept-language": "en-US,en;q=0.9",
          ...options.headers,
          ...options.headersForUrl?.(url),
          ...(options.body ? { "content-type": "application/json" } : {}),
        },
      });
      options.onResponseCookies?.(url, response.headers.getSetCookie());
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        await response.body?.cancel();
        if (!location || redirect === 4)
          throw new Error("Invalid redirect or redirect limit exceeded.");
        current = new URL(location, url).href;
        continue;
      }
      if (!response.ok || !response.body) {
        await response.body?.cancel();
        throw new Error(`Provider returned HTTP ${response.status}.`);
      }
      const maximum = options.maxBytes ?? 5 * 1024 * 1024;
      if (Number(response.headers.get("content-length")) > maximum) {
        await response.body.cancel();
        throw new Error("Response exceeds size limit.");
      }
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > maximum) {
          await response.body.cancel().catch(() => {});
          throw new Error("Response exceeds size limit.");
        }
        chunks.push(Buffer.from(chunk));
      }
      return {
        bytes: Buffer.concat(chunks),
        ...(Object.keys(options.headers ?? {}).some(
          (name) => name.toLowerCase() === "range",
        )
          ? {
              totalSize: (() => {
                const total = response.headers
                  .get("content-range")
                  ?.match(/^bytes\s+\d+-\d+\/(\d+)$/i)?.[1];
                const number = Number(total);
                return total && Number.isSafeInteger(number) && number > 0
                  ? number
                  : null;
              })(),
            }
          : {}),
        mime:
          response.headers.get("content-type")?.split(";")[0].toLowerCase() ??
          "",
        url: url.href,
      };
    } finally {
      await dispatcher.destroy();
    }
  }
  throw new Error("Redirect limit exceeded.");
}
