import { expect, it } from "vitest";
import { resolvePlatform } from "./platforms";

it.each([
  ["https://www.instagram.com/p/DUabc123456/", "instagram"],
  ["https://lenny.substack.com/p/company-brain", "substack"],
  ["https://www.lennysnewsletter.com/p/company-brain", "substack"],
])(
  "routes %s without letting custom-domain candidates shadow explicit platforms",
  (url, platform) => {
    expect(resolvePlatform(url).adapter.id).toBe(platform);
  },
);
