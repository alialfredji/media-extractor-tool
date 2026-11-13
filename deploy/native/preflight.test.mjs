import assert from "node:assert/strict";
import { test } from "node:test";
import { inspectPf } from "./preflight.mjs";

test("only reads kernel state and omits raw private topology", () => {
  const calls = [];
  const output = [
    "Status: Enabled for 0 days\n",
    'anchor "com.apple/*" all\nblock drop from 192.0.2.45 to any\n',
    "lo0 (skip)\nen0\n",
  ];
  const report = inspectPf((command, args) => {
    calls.push([command, args]);
    return { status: 0, stdout: output[calls.length - 1] };
  });
  assert.deepEqual(calls, [
    ["/sbin/pfctl", ["-s", "info"]],
    ["/sbin/pfctl", ["-s", "rules"]],
    ["/sbin/pfctl", ["-s", "Interfaces", "-v"]],
  ]);
  assert.equal(report.enabled, true);
  assert.equal(report.appleWildcardAnchorPresent, true);
  assert.equal(report.loopbackSkipMarker, true);
  assert.equal(report.rootRuleCount, 2);
  assert.equal(JSON.stringify(report).includes("192.0.2.45"), false);
});

test("permission errors and timeouts preserve unknown state", () => {
  for (const result of [
    { status: 1, stdout: "", stderr: "Permission denied" },
    { status: null, error: new Error("timeout") },
  ]) {
    const report = inspectPf(() => result);
    assert.equal(report.kernelReadable, false);
    assert.equal(report.enabled, null);
    assert.equal(report.appleWildcardAnchorPresent, null);
    assert.equal(report.loopbackSkipMarker, null);
    assert.equal(report.rootRuleCount, null);
  }
});

test("unknown PF output cannot imply that it is enabled", () => {
  const report = inspectPf(() => ({ status: 0, stdout: "unexpected format" }));
  assert.equal(report.enabled, null);
  assert.equal(report.loopbackSkipMarker, null);
});
