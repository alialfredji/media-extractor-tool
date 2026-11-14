import { expect, it } from "vitest";
import { MediaLinks, isMediaLinkRequest } from "./media-link";

it("binds links to their asset, method, mode, process and absolute expiry", () => {
  const links = new MediaLinks();
  const now = Date.now();
  const id = "12345678-1234-1234-1234-123456789abc";
  const issued = links.issue(
    id,
    "preview",
    new Date(now + 60_000).toISOString(),
    now,
  );
  expect(Date.parse(issued.expiresAt)).toBe(now + 60_000);
  expect(links.verify("GET", issued.path, now)).toBe(true);
  expect(links.verify("HEAD", issued.path, now)).toBe(true);
  expect(links.verify("POST", issued.path, now)).toBe(false);
  expect(links.verify("GET", issued.path, now + 60_000)).toBe(false);
  expect(new MediaLinks().verify("GET", issued.path, now)).toBe(false);
  for (const path of [
    issued.path.replace(id, id.replace("a", "b")),
    issued.path.replace("mode=preview", "mode=download"),
    issued.path + "&extra=1",
    issued.path.replace("/api/media/", "/api/assets/"),
    issued.path.replace("12345678", "%31%32%33%34%35%36%37%38"),
  ])
    expect(links.verify("GET", path, now)).toBe(false);
  expect(isMediaLinkRequest("GET", "/api/media/arbitrary")).toBe(false);
  expect(
    Date.parse(
      links.issue(id, "download", new Date(now + 3600_000).toISOString(), now)
        .expiresAt,
    ),
  ).toBe(now + 600_000);
});
