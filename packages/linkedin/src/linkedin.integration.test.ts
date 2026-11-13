import { describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import {
  downloadLinkedInVideo,
  acquireLinkedInAudio,
  extractLinkedIn,
  parseLinkedInPage,
} from "./index";
import { fetchBounded } from "@extractor/transport";

vi.mock("@extractor/transport", () => ({ fetchBounded: vi.fn() }));

const requested =
  "https://www.linkedin.com/posts/old_activity-1234567890123456789-AbCd";
const remapped =
  "https://www.linkedin.com/posts/new_activity-1234567890123456789-AbCd";
const manifest = "https://media.licdn.com/dms/document/manifest";
const images = "https://media.licdn.com/dms/document/images";
const texts = "https://media.licdn.com/dms/document/texts";
const image1 = "https://media.licdn.com/dms/image/one";
const image2 = "https://media.licdn.com/dms/image/two";
const cover = "https://media.licdn.com/dms/image/cover";
const json = (url: string, data: unknown) => ({
  url,
  mime: "application/json",
  bytes: Buffer.from(JSON.stringify(data)),
});

describe("LinkedIn bounded extraction integration fixtures", () => {
  it("reports sign-in redirects without fetching authentication pages or widening the host boundary", async () => {
    vi.mocked(fetchBounded).mockImplementation(async (_url, options) => {
      expect(() => options.validateUrl("https://evil.test/login")).toThrow(
        /Unsupported/,
      );
      options.validateUrl(
        "https://www.linkedin.com/uas/login?session_redirect=public-post",
      );
      throw new Error("Unexpected authentication fetch");
    });
    await expect(extractLinkedIn({ url: requested })).rejects.toThrow(
      "LinkedIn login required.",
    );
  });
  it("resolves a shortlink only into an identified public object", async () => {
    const html = `<script type="application/ld+json">${JSON.stringify({ "@type": "SocialMediaPosting", "@id": remapped, articleBody: "Resolved post" })}</script>`;
    vi.mocked(fetchBounded).mockResolvedValue({
      url: remapped,
      mime: "text/html",
      bytes: Buffer.from(html),
    });
    const result = await extractLinkedIn({ url: "https://lnkd.in/example" });
    expect(result.canonicalUrl).toBe(remapped);
    expect(result.submittedUrl).toBe("https://lnkd.in/example");
    vi.mocked(fetchBounded).mockResolvedValue({
      url: "https://evil.test/posts/example",
      mime: "text/html",
      bytes: Buffer.from(html),
    });
    await expect(
      extractLinkedIn({ url: "https://lnkd.in/example" }),
    ).rejects.toThrow();
  });
  it("keeps verified cover images when the image manifest fails but page text survives", async () => {
    const config = JSON.stringify({
      doc: {
        totalPageCount: 2,
        manifestUrl: manifest,
        coverPages: [{ config: { src: cover } }],
      },
    }).replaceAll('"', "&quot;");
    const html = `<script type="application/ld+json">${JSON.stringify({ "@type": "SocialMediaPosting", "@id": remapped })}</script><article data-activity-urn="urn:li:activity:1234567890123456789"><iframe data-native-document-config="${config}"></iframe></article>`;
    vi.mocked(fetchBounded).mockImplementation(async (url) => {
      if (url === requested)
        return { url: remapped, mime: "text/html", bytes: Buffer.from(html) };
      if (url === manifest)
        return json(url, {
          perResolutions: [{ width: 800, imageManifestUrl: images }],
          transcriptManifestUrl: texts,
        });
      if (url === images) throw new Error("unavailable");
      if (url === texts)
        return json(url, { pages: ["First page", "Second page"] });
      throw new Error("unexpected fixture URL");
    });
    const result = await extractLinkedIn({ url: requested });
    expect(result.document?.pages).toEqual([
      {
        position: 1,
        text: "First page",
        imageAssetId: "document-page-1",
        textState: "available",
      },
      {
        position: 2,
        text: "Second page",
        imageAssetId: null,
        textState: "available",
      },
    ]);
    expect(
      result.assets.find((asset) => asset.id === "document-page-1")?.url,
    ).toBe(cover);
    expect(result.diagnostics.partialFailures).toContain(
      "Document image manifest unavailable.",
    );
  });

  it("ignores related document iframes outside the verified root article", async () => {
    const relatedConfig = JSON.stringify({
      doc: { totalPageCount: 1, manifestUrl: manifest },
    }).replaceAll('"', "&quot;");
    const html = `<script type="application/ld+json">${JSON.stringify({ "@type": "SocialMediaPosting", "@id": remapped })}</script><article data-activity-urn="urn:li:activity:9999999999999999999"><iframe data-native-document-config="${relatedConfig}"></iframe></article><article data-activity-urn="urn:li:activity:1234567890123456789"><p>Root post without document</p></article>`;
    vi.mocked(fetchBounded).mockImplementation(async (url) => {
      if (url === requested)
        return { url: remapped, mime: "text/html", bytes: Buffer.from(html) };
      throw new Error(`Unexpected document request: ${url}`);
    });
    const result = await extractLinkedIn({ url: requested });
    expect(result.document).toBeUndefined();
    expect(
      result.assets.filter((asset) => asset.id.startsWith("document-page-")),
    ).toEqual([]);
    expect(result.diagnostics.partialFailures).toContain(
      "Document iframe is not owned by the root post.",
    );
  });

  it("uses a remapped same-post URL and preserves image pages when text manifest fails", async () => {
    const config = JSON.stringify({
      doc: { totalPageCount: 2, manifestUrl: manifest, coverPages: [] },
    }).replaceAll('"', "&quot;");
    const html = `<script type="application/ld+json">${JSON.stringify({ "@type": "SocialMediaPosting", "@id": remapped, headline: "Document" })}</script><article data-activity-urn="urn:li:activity:1234567890123456789"><iframe data-native-document-config="${config}"></iframe></article>`;
    vi.mocked(fetchBounded).mockImplementation(async (url) => {
      if (url === requested)
        return { url: remapped, mime: "text/html", bytes: Buffer.from(html) };
      if (url === manifest)
        return json(url, {
          perResolutions: [{ width: 800, imageManifestUrl: images }],
          transcriptManifestUrl: texts,
        });
      if (url === images) return json(url, { pages: [image1, image2] });
      if (url === texts) throw new Error("unavailable");
      throw new Error("unexpected fixture URL");
    });
    const result = await extractLinkedIn({ url: requested });
    expect(result.canonicalUrl).toBe(remapped);
    expect(result.document?.pages.map((page) => page.imageAssetId)).toEqual([
      "document-page-1",
      "document-page-2",
    ]);
    expect(result.diagnostics.partialFailures).toContain(
      "Document text manifest unavailable.",
    );
  });

  it("rejects a redirect to another public object before trusting its JSON-LD", async () => {
    const other = requested.replace(
      "1234567890123456789",
      "9999999999999999999",
    );
    vi.mocked(fetchBounded).mockResolvedValue({
      url: other,
      mime: "text/html",
      bytes: Buffer.from(
        `<script type="application/ld+json">${JSON.stringify({ "@type": "SocialMediaPosting", "@id": other })}</script>`,
      ),
    });
    await expect(extractLinkedIn({ url: requested })).rejects.toThrow(
      /different public object/,
    );
  });

  it("rejects ftyp-prefixed playlist bytes and accepts real local MP4 source bytes", async () => {
    const directory = await mkdtemp(join(tmpdir(), "linkedin-mp4-fixture-"));
    const source = "https://dms.licdn.com/playlist/vid/v2/id/mp4-720p/file/0/1";
    const extraction = parseLinkedInPage(
      `<script type="application/ld+json">${JSON.stringify({ "@type": "VideoObject", "@id": requested, contentUrl: source })}</script>`,
      requested,
    );
    const asset = extraction.assets.find((item) => item.kind === "video")!;
    const input = {
      url: requested,
      asset,
      outputDir: directory,
      quality: "best" as const,
    };
    try {
      const fake = Buffer.concat([
        Buffer.from([0, 0, 0, 24]),
        Buffer.from("ftypisom0000"),
        Buffer.from("#EXTM3U\n#EXTINF:1,external\nfile:///etc/passwd\n"),
      ]);
      vi.mocked(fetchBounded).mockResolvedValue({
        url: source,
        mime: "video/mp4",
        bytes: fake,
      });
      await expect(downloadLinkedInVideo(input)).rejects.toThrow();
      const fixturePath = join(directory, "valid.mp4");
      execFileSync(
        "ffmpeg",
        [
          "-v",
          "error",
          "-f",
          "lavfi",
          "-i",
          "color=black:s=16x16:d=1",
          "-c:v",
          "mpeg4",
          "-movflags",
          "+faststart",
          "-y",
          fixturePath,
        ],
        { timeout: 10000 },
      );
      const real = await readFile(fixturePath);
      vi.mocked(fetchBounded).mockResolvedValue({
        url: source,
        mime: "video/mp4",
        bytes: real,
      });
      const file = await downloadLinkedInVideo(input);
      expect(file.mime).toBe("video/mp4");
      expect(file.width).toBe(16);
      expect(await readFile(file.path)).toEqual(real);
      const second = {
        ...asset,
        id: "second-video",
        source: { id: source + "?selected=second", owner: "root" as const },
      };
      await downloadLinkedInVideo({ ...input, asset: second });
      expect(vi.mocked(fetchBounded).mock.lastCall?.[0]).toBe(second.source.id);
      const audio = await acquireLinkedInAudio({
        ...input,
        asset: second,
        assetId: second.id,
        signal: new AbortController().signal,
        maxBytes: 1_000_000,
        maxDuration: 5,
      });
      expect(audio.hasAudio).toBe(false);
      expect(audio.path).toBeNull();
      const renewed = source + "?renewed=1";
      const page = (contentUrl: string) => ({
        url: requested,
        mime: "text/html",
        bytes: Buffer.from(
          `<script type="application/ld+json">${JSON.stringify({ "@type": "VideoObject", "@id": requested, contentUrl })}</script>`,
        ),
      });
      vi.mocked(fetchBounded)
        .mockReset()
        .mockRejectedValueOnce(new Error("Provider returned HTTP 403."))
        .mockResolvedValueOnce(page(renewed))
        .mockResolvedValueOnce({
          url: renewed,
          mime: "video/mp4",
          bytes: real,
        });
      await downloadLinkedInVideo(input);
      expect(vi.mocked(fetchBounded).mock.lastCall?.[0]).toBe(renewed);
      vi.mocked(fetchBounded)
        .mockReset()
        .mockRejectedValueOnce(new Error("Provider returned HTTP 403."))
        .mockResolvedValueOnce(page(source + "/different"));
      await expect(downloadLinkedInVideo(input)).rejects.toThrow(
        /selected source changed/,
      );
      expect(fetchBounded).toHaveBeenCalledTimes(2);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
