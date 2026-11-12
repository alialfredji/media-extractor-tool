import { expect, it } from "vitest";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatPreviewNotification } from "../scripts/preview/runtime";
import { notify } from "../scripts/preview/notify";

it("retains only exact approved receipt targets and passes synthetic content on stdin", async () => {
  const dir = await mkdtemp(join(tmpdir(), "preview-notify-test-"));
  const config = join(dir, "argv.json");
  const previous = process.env.PREVIEW_NOTIFY_CONFIG;
  process.env.PREVIEW_NOTIFY_CONFIG = config;
  try {
    for (const target of [
      "slack:C0CGY0A8DV3",
      "slack:D0CB18KLQJ2",
      "slack:C0CGY0A8DV4",
      "slack:D0CB18KLQJ3",
      "slack:C0CGY0A8DV3\n",
    ]) {
      // Local synthetic transport only: no Hermes, network or real grants.
      const code = `let body = ''; process.stdin.on('data', chunk => body += chunk); process.stdin.on('end', () => console.log(JSON.stringify({success: body === 'https://preview.example/#access=synthetic_marker', target: ${JSON.stringify(target)}})));`;
      await writeFile(config, JSON.stringify([process.execPath, "-e", code]));
      const receipt = await notify(
        "https://preview.example/#access=synthetic_marker",
      );
      expect(receipt.success).toBe(true);
      expect(receipt.target).toBe(
        ["slack:C0CGY0A8DV3", "slack:D0CB18KLQJ2"].includes(target)
          ? target
          : undefined,
      );
    }
  } finally {
    if (previous === undefined) delete process.env.PREVIEW_NOTIFY_CONFIG;
    else process.env.PREVIEW_NOTIFY_CONFIG = previous;
    await rm(dir, { recursive: true, force: true });
  }
});

it("formats English review bullets with a labeled synthetic link and Stockholm winter expiry", () => {
  expect(
    formatPreviewNotification(
      "preview-tools",
      "https://preview.example/#access=synthetic_marker",
      Date.parse("2026-11-13T07:32:45Z"),
      "- Updated notification wording.\n\n• Blocker: downloads remain unverified.\nPlease review the wording.",
    ),
  ).toBe(
    "Media Extractor — preview-tools\n" +
      "• Preview: <https://preview.example/#access=synthetic_marker|Open preview>\n" +
      "• Expires: 13 Nov 2026 at 08:32 CET (Europe/Stockholm)\n" +
      "• Updated notification wording.\n" +
      "• Blocker: downloads remain unverified.\n" +
      "• Please review the wording.",
  );
});

it("uses Stockholm summer time independently of the host timezone and omits empty notes", () => {
  expect(
    formatPreviewNotification(
      "review",
      "https://preview.example/#access=synthetic_marker",
      Date.parse("2026-07-01T06:02:59Z"),
      " \n ",
    ),
  ).toBe(
    "Media Extractor — review\n" +
      "• Preview: <https://preview.example/#access=synthetic_marker|Open preview>\n" +
      "• Expires: 1 Jul 2026 at 08:02 CEST (Europe/Stockholm)",
  );
});
