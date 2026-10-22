import { beforeEach, expect, it, vi } from "vitest";
import { lookup } from "node:dns/promises";
import { Agent, fetch } from "undici";
import { safeFetch, resolvePublic } from "./network";
vi.mock("node:dns/promises", () => ({ lookup: vi.fn() }));
vi.mock("undici", () => ({
  Agent: vi.fn(
    class {
      destroy = vi.fn(async () => {});
    },
  ),
  fetch: vi.fn(),
}));
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(lookup).mockResolvedValue([
    { address: "8.8.8.8", family: 4 },
  ] as any);
});
it("rejects a DNS answer containing any private address before connecting", async () => {
  vi.mocked(lookup).mockResolvedValue([
    { address: "8.8.8.8", family: 4 },
    { address: "127.0.0.1", family: 4 },
  ] as any);
  await expect(
    safeFetch("https://www.youtube.com/watch?v=jNQXAC9IVRw"),
  ).rejects.toThrow(/non-public/);
  expect(fetch).not.toHaveBeenCalled();
});
it("revalidates redirect destinations and never follows an untrusted host", async () => {
  vi.mocked(fetch).mockResolvedValue(
    new Response(null, {
      status: 302,
      headers: { location: "https://127.0.0.1/private" },
    }) as any,
  );
  await expect(
    safeFetch("https://www.youtube.com/watch?v=jNQXAC9IVRw"),
  ).rejects.toThrow(/host/);
  expect(fetch).toHaveBeenCalledTimes(1);
});
it("pins the validated address instead of making another DNS lookup", async () => {
  vi.mocked(fetch).mockResolvedValue(new Response("ok") as any);
  await safeFetch("https://www.youtube.com/watch?v=jNQXAC9IVRw");
  const config = vi.mocked(Agent).mock.calls[0][0] as any;
  const callback = vi.fn();
  config.connect.lookup("www.youtube.com", { all: false }, callback);
  expect(callback).toHaveBeenCalledWith(null, "8.8.8.8", 4);
  expect(lookup).toHaveBeenCalledTimes(1);
});
it("enforces streamed bytes even without a content-length header", async () => {
  vi.mocked(fetch).mockResolvedValue(new Response("too large") as any);
  await expect(
    safeFetch("https://i.ytimg.com/test", { kind: "image", maxBytes: 3 }),
  ).rejects.toThrow(/size/);
});
it("bounds DNS waits and respects cancellation before requesting", async () => {
  vi.mocked(lookup).mockImplementation(() => new Promise(() => {}));
  const controller = new AbortController();
  const waiting = resolvePublic("www.youtube.com", controller.signal);
  controller.abort();
  await expect(waiting).rejects.toThrow(/cancelled/);
  expect(fetch).not.toHaveBeenCalled();
  await expect(
    safeFetch("https://www.youtube.com", { signal: controller.signal }),
  ).rejects.toThrow();
});
