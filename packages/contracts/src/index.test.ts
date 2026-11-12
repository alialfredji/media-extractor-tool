import { describe, it, expect } from "vitest";
import { extractionSchema, downloadInputSchema, assetSchema } from "./index";
import { fixtures } from "./fixtures";
describe("v1 contracts", () => {
  it("preserves bounded X post context and animated media identity", () => {
    const value = structuredClone(fixtures[0]);
    Object.assign(value, {
      postContext: [
        {
          role: "quote",
          id: "123456789012345678",
          url: "https://x.com/i/status/123456789012345678",
          text: "quoted",
          author: "Writer",
          assetSourceIds: ["related:123456789012345678:s0:0"],
        },
      ],
    });
    Object.assign(value.assets[0], { animated: true });
    const parsed = extractionSchema.parse(value);
    expect(parsed.postContext?.[0].role).toBe("quote");
    expect(parsed.assets[0].animated).toBe(true);
    expect(
      extractionSchema.safeParse({
        ...value,
        postContext: [
          { ...value.postContext![0], text: "x".repeat(1_000_001) },
        ],
      }).success,
    ).toBe(false);
  });
  it("retains legacy root caption acceptance while bounding new per-media captions", () => {
    const value = structuredClone(fixtures[0]);
    value.transcript.text = "a".repeat(1_000_001);
    expect(extractionSchema.safeParse(value).success).toBe(true);
    expect(
      assetSchema.safeParse({ ...value.assets[1], captions: value.transcript })
        .success,
    ).toBe(false);
  });
  it("bounds per-media caption text and real segment counts", () => {
    const value = {
      ...fixtures[0].assets[1],
      captions: { ...fixtures[0].transcript, text: "a".repeat(1_000_001) },
    };
    expect(assetSchema.safeParse(value).success).toBe(false);
    value.captions.text = "bounded";
    value.captions.segments = Array.from({ length: 20_001 }, () => ({
      start: 1,
      duration: 1,
      text: "bounded",
    }));
    expect(assetSchema.safeParse(value).success).toBe(false);
  });
  it("validates representative video, Short, single-image and carousel results", () => {
    for (const value of fixtures)
      expect(extractionSchema.parse(value)).toEqual(value);
    expect(fixtures[0].counts.views).toBeNull();
    expect(fixtures[0].counts.likes).toBe(0);
    expect(fixtures[3].assets).toHaveLength(3);
  });
  it("rejects impossible transcript states and missing asset identity", () => {
    expect(
      extractionSchema.safeParse({
        ...fixtures[0],
        transcript: { state: "complete" },
      }).success,
    ).toBe(false);
    expect(downloadInputSchema.safeParse({ extractionId: "x" }).success).toBe(
      false,
    );
  });
});
