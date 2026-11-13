import assert from "node:assert/strict";
import { test } from "node:test";
import { parseProbe, prototype } from "./containment-prototype.mjs";

test("infrastructure failures cannot count as containment", () => {
  for (const output of [
    "",
    "file denied 2\nipv4 denied 1\nipv6 denied 1\n".repeat(2),
    "file denied 1\nipv4 denied 61\nipv6 denied 1\n".repeat(2),
    "file denied 1\nipv4 denied 1\nipv6 denied 60\n".repeat(2),
    "file allowed 1\nipv4 allowed 0\nipv6 allowed 0\n".repeat(2),
    "file denied 1\nipv6 denied 1\nipv4 denied 1\n".repeat(2),
  ]) {
    assert.throws(() => parseProbe(output));
  }
});

test("records parent and exec child policy denials separately", () => {
  const observations = parseProbe(
    "file denied 1\nipv4 denied 13\nipv6 denied 1\n".repeat(2),
  );
  assert.equal(observations.length, 6);
  assert.equal(observations[0].process, "parent");
  assert.equal(observations[3].process, "child");
  assert.ok(observations.every((row) => row.outcome === "denied"));
});

test(
  "signed App Sandbox demonstrates why the production network gate stays closed",
  {
    skip:
      process.platform !== "darwin" ||
      process.env.EXTRACTOR_NATIVE_PROTOTYPE !== "1",
    timeout: 120000,
  },
  async () => {
    const report = await prototype();
    assert.equal(report.productionReady, false);
    const [baseline, restricted, client] = report.results;
    assert.ok(baseline.observations.every((row) => row.outcome === "allowed"));
    assert.ok(restricted.observations.every((row) => row.outcome === "denied"));
    for (const row of client.observations) {
      assert.equal(
        row.outcome,
        row.operation === "file" ? "denied" : "allowed",
      );
    }
  },
);
