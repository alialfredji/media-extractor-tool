import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
export async function notify(message: string) {
  // An explicit argv array supports a local Hermes runtime or SSH to the server.
  // No shell interpolation and the capability only travels on stdin.
  let argv: string[];
  try {
    const config = process.env.PREVIEW_NOTIFY_CONFIG;
    if (!config)
      return {
        success: false,
        stage: "unavailable",
        detail:
          "Set PREVIEW_NOTIFY_CONFIG to a private JSON file containing the Hermes adapter argv array. See docs/previews.md.",
      };
    argv = JSON.parse(await readFile(config, "utf8"));
    if (
      !Array.isArray(argv) ||
      !argv.length ||
      argv.some((v) => typeof v !== "string" || !v)
    )
      throw Error();
  } catch {
    return { success: false, stage: "configuration" };
  }
  return new Promise<Record<string, unknown>>((resolve) => {
    const child = spawn(argv[0]!, argv.slice(1), {
      stdio: ["pipe", "pipe", "ignore"],
    });
    let output = "";
    let done = false;
    const finish = (value: Record<string, unknown>) => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        resolve(value);
      }
    };
    const timer = setTimeout(() => {
      child.kill();
      finish({
        success: false,
        stage: "uncertain",
        detail:
          "Transport timed out; check the private conversation before retrying.",
      });
    }, 45000);
    child.stdout.on("data", (chunk) => {
      if (output.length < 16384) output += chunk;
    });
    child.on("error", () => finish({ success: false, stage: "unavailable" }));
    child.stdin.on("error", () => {});
    child.on("close", () => {
      try {
        const result = JSON.parse(output);
        const success = result.success === true;
        finish({
          success,
          stage: success ? "sent" : "failed",
          ...(success &&
          [
            process.env.PREVIEW_SLACK_CHANNEL ?? "slack:C0123456789",
            process.env.PREVIEW_SLACK_DM ?? "slack:D0123456789",
          ].includes(result.target)
            ? { target: result.target }
            : {}),
          ...(success && /^\d{10,16}\.\d{1,10}$/.test(result.message_id)
            ? { message_id: result.message_id }
            : {}),
        });
      } catch {
        finish({ success: false, stage: "uncertain" });
      }
    });
    child.stdin.end(message);
  });
}
