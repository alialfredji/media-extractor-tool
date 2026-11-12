import { describe, expect, it } from "vitest";
import { identifyInstagramUrl } from "./index";

describe("Instagram input identity", () => {
  it("canonicalizes a post and a Reel without retaining query data", () => {
    expect(
      identifyInstagramUrl("https://instagram.com/p/AbC_123-/?igsh=secret"),
    ).toEqual({
      objectId: "AbC_123-",
      kind: "post",
      canonicalUrl: "https://www.instagram.com/p/AbC_123-/",
    });
    expect(
      identifyInstagramUrl("https://www.instagram.com/reel/DfF3eqGSKKc/"),
    ).toEqual({
      objectId: "DfF3eqGSKKc",
      kind: "reel",
      canonicalUrl: "https://www.instagram.com/reel/DfF3eqGSKKc/",
    });
  });

  it.each([
    "http://www.instagram.com/p/AbC123/",
    "https://user@www.instagram.com/p/AbC123/",
    "https://www.instagram.com:444/p/AbC123/",
    "https://www.instagram.com.evil.test/p/AbC123/",
    "https://www.instagram.com/stories/user/123/",
    "https://www.instagram.com/live/123/",
    "https://www.instagram.com/p/../../admin/",
    "https://www.instagram.com/p/no%2fslash/",
    "https://www.instagram.com/p/a/extra/",
  ])("rejects unsupported or unsafe input %s", (url) => {
    expect(() => identifyInstagramUrl(url)).toThrow();
  });
});
