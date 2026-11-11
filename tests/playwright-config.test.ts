import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

it("owns an explicitly selected browser-test port without reusing another worktree server", async () => {
  vi.stubEnv("PLAYWRIGHT_PORT", "15220");
  const { default: config } = await import("../playwright.config");
  expect(config.use?.baseURL).toBe("http://127.0.0.1:15220");
  expect(config.webServer).toMatchObject({
    url: "http://127.0.0.1:15220",
    command: expect.stringContaining("--port 15220 --strictPort"),
    reuseExistingServer: false,
  });
});

it("rejects invalid port configuration before creating a shell command", async () => {
  vi.stubEnv("PLAYWRIGHT_PORT", "15220;exit 1");
  await expect(import("../playwright.config")).rejects.toThrow(
    "PLAYWRIGHT_PORT",
  );
});
