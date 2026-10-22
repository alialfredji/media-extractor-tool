import { describe, it, expect } from "vitest";
import { extractionSchema, downloadInputSchema } from "./index";
import { fixtures } from "./fixtures";
describe("v1 contracts", () => {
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
