import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readdir, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fetchBounded } from "@extractor/transport";
import { runMediaCommand } from "@extractor/youtube";
import { extractX } from "./index";
import { downloadXVideo } from "./media";
import { normalizeX } from "./parse";

vi.mock("@extractor/transport", () => ({ fetchBounded: vi.fn() }));
vi.mock("@extractor/youtube", () => ({ runMediaCommand: vi.fn() }));

const url = "https://x.com/test/status/123";
const oldUrl = "https://video.twimg.com/old/vid/320x480/a.mp4";
const freshUrl = "https://video.twimg.com/fresh/vid/320x480/a.mp4";
const bytes = Buffer.from("synthetic media bytes");
function payload(id = "a", mediaUrl = oldUrl) {
  return {
    code: 200,
    tweet: {
      id: "123",
      text: "Root text",
      media: {
        all: [{ id, type: "video", url: mediaUrl, width: 320, height: 480 }],
      },
    },
  };
}
function response(value: unknown, source = url) {
  return {
    bytes: Buffer.from(JSON.stringify(value)),
    mime: "application/json",
    url: source,
  };
}

describe("X acquisition and provider failure paths", () => {
  let directory: string;
  beforeEach(async () => {
    vi.resetAllMocks();
    vi.stubEnv("X_FXTWITTER_ENABLED", "true");
    directory = await mkdtemp(join(tmpdir(), "x-acquisition-test-"));
    vi.mocked(runMediaCommand).mockResolvedValue(
      JSON.stringify({
        streams: [
          { codec_type: "video", codec_name: "h264", width: 320, height: 480 },
        ],
      }),
    );
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(directory, { recursive: true, force: true });
  });

  it("refreshes the exact owned asset and probes only the contained local file", async () => {
    const fetcher = vi
      .mocked(fetchBounded)
      .mockRejectedValueOnce(new Error("Expired URL"))
      .mockResolvedValueOnce(response({}))
      .mockResolvedValueOnce(response(payload("a", freshUrl)))
      .mockResolvedValueOnce({ bytes, mime: "video/mp4", url: freshUrl });
    const file = await downloadXVideo({
      url,
      asset: normalizeX(url, payload(), "fixture").assets[0],
      outputDir: directory,
      quality: "480p",
      maxBytes: 1024,
    });
    expect(fetcher.mock.calls.map(([u]) => u)).toEqual([
      oldUrl,
      "https://cdn.syndication.twimg.com/tweet-result?id=123&lang=en&token=0",
      "https://api.fxtwitter.com/status/123",
      freshUrl,
    ]);
    expect(fetcher.mock.calls[3][1].maxBytes).toBe(1024);
    expect(await readFile(file.path)).toEqual(bytes);
    expect(file.path.startsWith((await realpath(directory)) + "/")).toBe(true);
    expect(runMediaCommand).toHaveBeenCalledWith(
      "ffprobe",
      expect.arrayContaining(["-protocol_whitelist", "file,pipe", file.path]),
      expect.anything(),
    );
  });

  it("does not substitute a sibling when the selected asset disappears", async () => {
    const fetcher = vi
      .mocked(fetchBounded)
      .mockRejectedValueOnce(new Error("Expired URL"))
      .mockResolvedValueOnce(response({}))
      .mockResolvedValueOnce(response(payload("sibling", freshUrl)));
    await expect(
      downloadXVideo({
        url,
        asset: normalizeX(url, payload(), "fixture").assets[0],
        outputDir: directory,
      }),
    ).rejects.toThrow(/Selected media no longer available/);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(runMediaCommand).not.toHaveBeenCalled();
    expect(await readdir(directory)).toEqual([]);
  });

  it("does not refresh or leave files after acquisition is cancelled", async () => {
    const controller = new AbortController();
    vi.mocked(fetchBounded).mockImplementationOnce(async () => {
      controller.abort();
      throw new Error("Cancelled");
    });
    await expect(
      downloadXVideo({
        url,
        asset: normalizeX(url, payload(), "fixture").assets[0],
        outputDir: directory,
        signal: controller.signal,
      }),
    ).rejects.toThrow();
    expect(fetchBounded).toHaveBeenCalledTimes(1);
    expect(await readdir(directory)).toEqual([]);
  });

  it("removes downloaded bytes after a failed local probe", async () => {
    vi.mocked(fetchBounded).mockResolvedValue({
      bytes,
      mime: "video/mp4",
      url: oldUrl,
    });
    vi.mocked(runMediaCommand).mockRejectedValue(new Error("Invalid media"));
    await expect(
      downloadXVideo({
        url,
        asset: normalizeX(url, payload(), "fixture").assets[0],
        outputDir: directory,
      }),
    ).rejects.toThrow("Invalid media");
    expect(await readdir(directory)).toEqual([]);
  });

  it("rejects actual video dimensions above the requested cap", async () => {
    vi.mocked(fetchBounded).mockResolvedValue({
      bytes,
      mime: "video/mp4",
      url: oldUrl,
    });
    vi.mocked(runMediaCommand).mockResolvedValue(
      JSON.stringify({
        streams: [
          {
            codec_type: "video",
            codec_name: "h264",
            width: 1920,
            height: 1080,
          },
        ],
      }),
    );
    await expect(
      downloadXVideo({
        url,
        asset: normalizeX(url, payload(), "fixture").assets[0],
        outputDir: directory,
        quality: "480p",
      }),
    ).rejects.toThrow(/resolution cap/);
    expect(await readdir(directory)).toEqual([]);
  });

  it("keeps syndication text when richer provider identity is wrong", async () => {
    vi.mocked(fetchBounded)
      .mockResolvedValueOnce(
        response({ id_str: "123", text: "Syndication text" }),
      )
      .mockResolvedValueOnce(
        response({ code: 200, tweet: { id: "999", text: "Wrong post" } }),
      );
    const result = await extractX({ url });
    expect(result.description).toBe("Syndication text");
    expect(result.diagnostics.sources).toEqual(["x_syndication"]);
    expect(result.diagnostics.partialFailures).toContain(
      "FxTwitter content identity invalid.",
    );
  });

  it("does not call FxTwitter when enrichment is disabled", async () => {
    vi.stubEnv("X_FXTWITTER_ENABLED", "false");
    vi.mocked(fetchBounded).mockResolvedValueOnce(
      response({ id_str: "123", text: "Public text" }),
    );
    expect((await extractX({ url })).description).toBe("Public text");
    expect(fetchBounded).toHaveBeenCalledTimes(1);
  });

  it("attaches each caption track to its own root or quoted video", async () => {
    const p = payload();
    const media = {
      ...p.tweet.media.all[0],
      subtitles: [{ url: "https://video.twimg.com/root.vtt", language: "en" }],
    };
    const data = {
      code: 200,
      tweet: {
        ...p.tweet,
        media: { all: [media] },
        quote: {
          id: "456",
          text: "Quote",
          media: {
            all: [
              {
                ...media,
                id: "quoted",
                subtitles: [
                  { url: "https://video.twimg.com/quote.vtt", language: "sv" },
                ],
              },
            ],
          },
        },
      },
    };
    vi.mocked(fetchBounded)
      .mockResolvedValueOnce(response({}))
      .mockResolvedValueOnce(response(data))
      .mockResolvedValueOnce({
        bytes: Buffer.from(
          "WEBVTT\n\n00:00.000 --> 00:01.000\nRoot captions\n\n",
        ),
        mime: "text/vtt",
        url: "https://video.twimg.com/root.vtt",
      })
      .mockResolvedValueOnce({
        bytes: Buffer.from(
          "WEBVTT\n\n00:00.000 --> 00:02.000\nQuoted captions\n\n",
        ),
        mime: "text/vtt",
        url: "https://video.twimg.com/quote.vtt",
      });
    const result = await extractX({ url });
    expect(
      result.assets.map((a) => [
        a.source?.owner,
        a.captions?.language,
        a.captions?.text,
      ]),
    ).toEqual([
      ["root", "en", "Root captions"],
      ["related", "sv", "Quoted captions"],
    ]);
    expect(result.transcript.text).toBeNull();
  });
});
