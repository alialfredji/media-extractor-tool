import { describe, expect, it } from "vitest";
import { resolvePlatform } from "./platforms";

describe("Threads registry", () => {
  it("routes a supported public post to the Threads adapter", () => {
    const found = resolvePlatform(
      "https://www.threads.com/@zuck/post/DeZtp-TkQHh",
    );
    expect(found.adapter.id).toBe("threads");
    expect(found.identity.canonicalUrl).toBe(
      "https://www.threads.com/@zuck/post/DeZtp-TkQHh",
    );
  });
});
