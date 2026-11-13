import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtemp, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const network = vi.hoisted(() => vi.fn());
vi.mock("@extractor/transport", () => ({ fetchBounded: network }));
vi.mock("./process", () => ({
  checkDependencies: vi.fn(),
  probe: vi.fn(async () => ({
    duration: 1200,
    hasAudio: true,
    width: 960,
    height: 540,
    codecs: "h264,aac",
    format: "mov",
  })),
}));
import { download, normalize, identifySubstackUrl } from "./index";
const url = "https://example.substack.com/p/video";
const id = "00000000-0000-4000-8000-000000000001";
const post = {
  id: 1,
  slug: "video",
  audience: "everyone",
  body_html: "Video",
  videoUpload: { id, width: 1920, height: 1080, duration: 1200 },
};
const directories: string[] = [];
beforeEach(() => {
  network.mockReset();
});
afterEach(async () => {
  for (const path of directories.splice(0))
    await rm(path, { recursive: true, force: true });
});
async function options() {
  const outputDir = await mkdtemp(join(tmpdir(), "substack-download-"));
  directories.push(outputDir);
  return {
    url,
    outputDir,
    maxBytes: 512 * 1024 * 1024,
    asset: normalize(post, { url }, identifySubstackUrl(url)).assets[0],
  };
}
function fixtureNetwork(denyMedium = false) {
  network.mockImplementation(
    async (
      value: string,
      options: {
        validateUrl: (v: string) => URL;
        headers?: Record<string, string>;
      },
    ) => {
      options.validateUrl(value);
      if (value.includes("/api/v1/posts/"))
        return {
          url: value,
          bytes: Buffer.from(JSON.stringify(post)),
          mime: "application/json",
        };
      if (options.headers?.range) {
        if (denyMedium && value.includes("medium.mp4"))
          throw new Error("Provider returned HTTP 403.");
        return {
          url: value.includes("/src?")
            ? "https://stream.mux.com/playback/high.mp4?fixture=keep"
            : value,
          bytes: Buffer.from([0]),
          mime: "video/mp4",
          totalSize: value.includes("medium.mp4") ? 220214026 : 849033631,
        };
      }
      if (!value.includes("medium.mp4?fixture=keep"))
        throw new Error("Wrong media rendition or lost fetch parameters");
      return { url: value, bytes: Buffer.from("mp4"), mime: "video/mp4" };
    },
  );
}
it("chooses the highest authorized rendition inside the existing byte cap and keeps fetch parameters", async () => {
  fixtureNetwork();
  const result = await download(await options());
  expect(result).toMatchObject({
    size: 3,
    mime: "video/mp4",
    width: 960,
    height: 540,
  });
  expect(network.mock.calls.some(([value]) => value.includes("low.mp4"))).toBe(
    false,
  );
  expect(network.mock.calls.at(-1)?.[0]).toBe(
    "https://stream.mux.com/playback/medium.mp4?fixture=keep",
  );
});
it("does not try another rendition after an access denial", async () => {
  fixtureNetwork(true);
  const input = await options();
  await expect(download(input)).rejects.toThrow(/403/);
  expect(network.mock.calls.some(([value]) => value.includes("low.mp4"))).toBe(
    false,
  );
  expect(await readdir(input.outputDir)).toEqual([]);
});
it("rejects a changed selected upload before resolving media", async () => {
  network.mockResolvedValue({
    bytes: Buffer.from(
      JSON.stringify({
        ...post,
        videoUpload: {
          ...post.videoUpload,
          id: "00000000-0000-4000-8000-000000000002",
        },
      }),
    ),
  });
  await expect(download(await options())).rejects.toThrow(/no longer belongs/);
  expect(network).toHaveBeenCalledTimes(1);
});
