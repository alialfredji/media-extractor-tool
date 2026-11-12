import { spawn } from "node:child_process";

// Keep a stable process-group leader after npm/cloudflared exits, so the owner
// can safely retire descendants without signalling a recycled process group.
const child = spawn(process.argv[2]!, process.argv.slice(3), {
  stdio: ["ignore", "inherit", "inherit"],
});
const report = (code: number | null) => process.send?.({ exited: true, code });
child.once("error", () => report(1));
child.once("exit", report);
setInterval(() => {}, 60000);
process.on("disconnect", () => {
  // The launching supervisor vanished. This group is ours by construction.
  process.kill(-process.pid, "SIGTERM");
});
