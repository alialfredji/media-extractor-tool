import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { lock, privateDir, save } from "../scripts/preview/state";
import { notify } from "../scripts/preview/notify";

it("serializes allocation, bounds waiting and saves private state", async () => {
  const dir = await mkdtemp(join(tmpdir(), "preview-state-"));
  try {
    await privateDir(dir);
    expect((await stat(dir)).mode & 0o777).toBe(0o700);
    const release = await lock(join(dir, "lock"));
    await expect(lock(join(dir, "lock"), 20)).rejects.toThrow("Lock busy");
    await release();
    await (
      await lock(join(dir, "lock"))
    )();
    await save(join(dir, "state.json"), { status: "fixture" });
    expect((await stat(join(dir, "state.json"))).mode & 0o777).toBe(0o600);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
it("keeps delivery unavailable, failed, malformed and successful receipts distinct and redacted", async () => {
  const dir = await mkdtemp(join(tmpdir(), "preview-notify-"));
  try {
    vi.stubEnv("PREVIEW_NOTIFY_CONFIG", "");
    expect(await notify("fixture")).toMatchObject({
      success: false,
      stage: "unavailable",
    });
    const config = join(dir, "notify.json");
    vi.stubEnv("PREVIEW_NOTIFY_CONFIG", config);
    for (const [output, expected] of [
      ["not-json", { success: false, stage: "uncertain" }],
      [
        JSON.stringify({ success: false, secret: "synthetic" }),
        { success: false, stage: "failed" },
      ],
      [
        JSON.stringify({
          success: true,
          target: "slack:D0123456789",
          message_id: "1730000000.123456",
          secret: "synthetic",
        }),
        {
          success: true,
          stage: "sent",
          target: "slack:D0123456789",
          message_id: "1730000000.123456",
        },
      ],
    ] as const) {
      await writeFile(
        config,
        JSON.stringify([
          process.execPath,
          "-e",
          `process.stdin.resume(); process.stdin.on('end',()=>process.stdout.write(${JSON.stringify(output)}))`,
        ]),
      );
      expect(await notify("fixture")).toEqual(expected);
    }
  } finally {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  }
});

it("reports a timed-out send as uncertain without retrying", async () => {
  const dir = await mkdtemp(join(tmpdir(), "preview-notify-timeout-"));
  try {
    const config = join(dir, "notify.json");
    await writeFile(
      config,
      JSON.stringify([process.execPath, "-e", "setInterval(()=>{},1000)"]),
    );
    vi.stubEnv("PREVIEW_NOTIFY_CONFIG", config);
    vi.useFakeTimers();
    const result = notify("fixture");
    // Allow the configuration file read to finish and the subprocess timer to register.
    await vi.waitFor(() => expect(vi.getTimerCount()).toBeGreaterThan(0));
    await vi.advanceTimersByTimeAsync(45000);
    expect(await result).toMatchObject({ success: false, stage: "uncertain" });
  } finally {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  }
});
