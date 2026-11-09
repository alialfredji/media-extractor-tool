import { readFile, writeFile, rename, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { SpeechError } from "./provider";

/** Conservative upload reservations survive restarts; failed requests may still be billed. */
export class SpeechBudget {
  private pending: Promise<unknown> = Promise.resolve();
  constructor(
    private path: string,
    readonly limitUsd: number,
    private now = Date.now,
  ) {}
  reserve(seconds: number) {
    const operation = this.pending.then(async () => {
      const day = new Date(this.now()).toISOString().slice(0, 10);
      let ledger: { day: string; reservedUsd: number } = {
        day,
        reservedUsd: 0,
      };
      try {
        const parsed = JSON.parse(await readFile(this.path, "utf8"));
        if (
          typeof parsed.day !== "string" ||
          !Number.isFinite(parsed.reservedUsd) ||
          parsed.reservedUsd < 0
        )
          throw new Error("Invalid ledger");
        if (parsed.day === day) ledger = parsed;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT")
          throw new SpeechError(
            "budget_unavailable",
            "The speech budget ledger could not be read; no audio was uploaded.",
          );
      }
      const cost = (Math.max(seconds, 10) / 3600) * 0.04;
      if (ledger.reservedUsd + cost > this.limitUsd + 1e-12)
        throw new SpeechError(
          "daily_budget_exceeded",
          "The daily estimated speech budget is exhausted. Retry after midnight UTC or change the server budget.",
        );
      ledger.reservedUsd += cost;
      await mkdir(dirname(this.path), { recursive: true, mode: 0o700 });
      await writeFile(`${this.path}.tmp`, JSON.stringify(ledger), {
        mode: 0o600,
      });
      await rename(`${this.path}.tmp`, this.path);
      return cost;
    });
    this.pending = operation.catch(() => undefined);
    return operation;
  }
}
