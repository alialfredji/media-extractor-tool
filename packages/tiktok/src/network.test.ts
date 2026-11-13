import { beforeEach, expect, it, vi } from "vitest";
import { lookup } from "node:dns/promises";
import { fetch } from "undici";
import { safeFetch, TikTokSession } from "./network";

vi.mock("node:dns/promises", () => ({ lookup: vi.fn() }));
vi.mock("undici", () => ({
  Agent: vi.fn(
    class {
      destroy = vi.fn(async () => {});
    },
  ),
  ProxyAgent: vi.fn(
    class {
      destroy = vi.fn(async () => {});
    },
  ),
  fetch: vi.fn(),
}));
beforeEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  vi.mocked(lookup).mockResolvedValue([
    { address: "8.8.8.8", family: 4 },
  ] as any);
});
it("carries anonymous page cookies to video, but not redirected CDN domains", async () => {
  const session = new TikTokSession();
  vi.mocked(fetch)
    .mockResolvedValueOnce(
      new Response("page", {
        headers: {
          "set-cookie": "ttwid=anonymous; Domain=.tiktok.com; Path=/; Secure",
        },
      }) as any,
    )
    .mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: "https://p.tiktokcdn.com/video" },
      }) as any,
    )
    .mockResolvedValueOnce(new Response("video") as any);
  await safeFetch("https://www.tiktok.com/@i/video/7672082875675675926", {
    session,
  });
  await safeFetch("https://v16-webapp-prime.tiktok.com/video", {
    session,
    kind: "media",
  });
  const calls = vi.mocked(fetch).mock.calls;
  expect((calls[1][1]?.headers as Record<string, string>).cookie).toBe(
    "ttwid=anonymous",
  );
  expect(
    (calls[2][1]?.headers as Record<string, string>).cookie,
  ).toBeUndefined();
  expect(
    new TikTokSession().headers(new URL("https://www.tiktok.com")),
  ).toEqual({});
});
it("rejects login cookies, foreign domains, host-only widening and oversized values", () => {
  const session = new TikTokSession();
  session.receive(new URL("https://www.tiktok.com"), [
    "sessionid=private; Domain=.tiktok.com; Path=/; Secure",
    "ttwid=wrong; Domain=evil.test; Path=/; Secure",
    "msToken=hostonly; Path=/; Secure",
    "tt_chain_token=" +
      "x".repeat(2000) +
      "; Domain=.tiktok.com; Path=/; Secure",
  ]);
  expect(session.headers(new URL("https://www.tiktok.com"))).toEqual({
    cookie: "msToken=hostonly",
  });
  expect(session.headers(new URL("https://v16.tiktok.com"))).toEqual({});
  session.receive(new URL("https://p.tiktokcdn.com"), [
    "ttwid=foreign; Domain=.tiktok.com; Path=/; Secure",
  ]);
  expect(session.headers(new URL("https://www.tiktok.com"))).toEqual({
    cookie: "msToken=hostonly",
  });
  expect(session.headers(new URL("https://tiktok.com.evil.test"))).toEqual({});
});
