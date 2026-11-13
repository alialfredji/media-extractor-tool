import { randomUUID } from "node:crypto";
import {
  mkdir,
  readdir,
  rm,
  writeFile,
  realpath,
  stat,
} from "node:fs/promises";
import { resolve, sep } from "node:path";
import { z } from "zod";
import {
  assetInputSchema,
  downloadInputSchema,
  extractInputSchema,
  extractionSchema,
  getInputSchema,
  transcribeInputSchema,
  speechSettingsSchema,
  type Transcription,
  type Asset,
  type Download,
  type Extraction,
  type ExtractInput,
  type FileInfo,
  type GetInput,
} from "@extractor/contracts";
import {
  platformAdapters,
  resolvePlatform,
  youtubeAdapter,
  type PlatformAdapter,
} from "./platforms";

import { SpeechJobs, type SpeechOptions } from "./speech/jobs";
import { groqProvider, SpeechError } from "./speech/provider";
import { exportTranscript } from "./speech/export";

export class ServiceError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export function publicError(error: unknown): ServiceError {
  if (error instanceof ServiceError) return error;
  if (error instanceof SpeechError)
    return new ServiceError(
      error.code === "transcription_not_found" ? 404 : 409,
      error.code,
      error.message,
    );
  if (error instanceof z.ZodError)
    return new ServiceError(
      400,
      "invalid_request",
      "Check the request fields and supported limits.",
    );
  const detail = error instanceof Error ? error.message : "";
  // Only fixed public copy crosses this boundary, never subprocess stderr or URLs.
  const failures: Array<[RegExp, number, string, string]> = [
    [
      /^Threads content unavailable/i,
      404,
      "content_unavailable",
      "Threads did not expose this content publicly. It may be unavailable, deleted, private or require sign-in. Public acquisition could not resolve usable content.",
    ],
    [
      /Instagram public content unavailable/i,
      // Content could not be processed anonymously. A gateway 502 incorrectly
      // describes an infrastructure failure and Cloudflare replaces its body.
      422,
      "instagram_public_content_unavailable",
      "Instagram did not expose anonymous public content. The post may be private, deleted, login-only or blocked. No login or bypass is used.",
    ],
    [
      /Unsupported X content/i,
      422,
      "unsupported_content",
      "This X URL family is recognized but has no public extractor. Use a public post or profile URL.",
    ],
    [
      /Public X content unavailable/i,
      502,
      "content_unavailable",
      "The public X providers did not return this content. It may be unavailable or restricted; retry later.",
    ],
    [
      /TikTok profile\/page or live capture is unsupported/,
      422,
      "unsupported_tiktok_page",
      "TikTok profiles, collections and live capture are not supported in this draft. Submit a video or photo post.",
    ],
    [
      /TikTok public post unavailable/,
      502,
      "tiktok_unavailable",
      "TikTok public data is unavailable. Restriction, removal and missing public data cannot be distinguished.",
    ],
    [
      /HTTP (?:Error )?403|YouTube denied/i,
      422,
      "media_rejected",
      "The source provider denied public access (403). Try another public link or retry later.",
    ],
    [
      /HTTP (?:Error )?(?:404|410)\b/i,
      422,
      "source_unavailable",
      "The source provider reports that this content is unavailable or removed.",
    ],
    [
      /HTTP (?:Error )?429|rate limited/i,
      429,
      "rate_limited",
      "The provider is limiting requests. Wait a few minutes, then retry.",
    ],
    [
      /requires authentication|sign in|login required|confirm you.re not a bot/i,
      422,
      "authentication_required",
      "The provider requires sign-in for this download.",
    ],
    [
      /requested format|compatible MP4 format|quality.*not available|resolution cap/i,
      422,
      "quality_unavailable",
      "This quality is unavailable. Try Best.",
    ],
    [
      /timed out|timeout/i,
      424,
      "download_timeout",
      "The provider request timed out. Try again shortly.",
    ],
    [
      /size limit|byte limit|byte budget|exceeds.*limit|too large|transfer limit/i,
      413,
      "download_too_large",
      "This download exceeds the size limit. Try a lower quality.",
    ],
    [
      /could not start.*ENOENT|required binary.*missing/i,
      503,
      "missing_dependency",
      "A download dependency is missing. Install yt-dlp and FFmpeg.",
    ],
    [
      /does not support.*options|update.*binary|unsupported option/i,
      503,
      "outdated_dependency",
      "The downloader needs an update. Update yt-dlp, then retry.",
    ],
  ];
  for (const [pattern, status, code, text] of failures)
    if (pattern.test(detail)) return new ServiceError(status, code, text);
  return new ServiceError(
    // Expected provider failures are failed dependencies, not a broken gateway.
    // Public proxies can replace 502/504 JSON with their own HTML error page.
    424,
    "provider_failed",
    "The provider could not complete this request. Try again or check whether the source is public.",
  );
}

export type ServiceDependencies = Omit<PlatformAdapter, "id">;
export interface ServiceOptions {
  dataDir: string;
  speech?: SpeechOptions;
  adapters?: readonly PlatformAdapter[];
  retentionMs?: number;
  maxResults?: number;
  maxJobs?: number;
  maxQueue?: number;
  maxArtifactBytes?: number;
  maxDownloadBytes?: number;
  maxImageBytes?: number;
  extractionTimeoutMs?: number;
  downloadTimeoutMs?: number;
  now?: () => number;
  dependencies?: Partial<ServiceDependencies>;
}
interface StoredAsset {
  asset: Asset;
  extractionId: string;
  file?: FileInfo;
  directory?: string;
}
interface Job {
  value: Download;
  controller: AbortController;
  touched: number;
  directory?: string;
}
export type AssetData =
  | { kind: "bytes"; bytes: Buffer; mime: string; size: number }
  | { kind: "file"; file: FileInfo; size: number; mime: string };

/** One shared, ephemeral service for HTTP and MCP. IDs, never paths, cross the boundary. */
export class ExtractionService {
  readonly ready: Promise<void>;
  readonly retentionMs: number;
  private readonly speech: SpeechJobs;
  private readonly dependencies: ServiceDependencies;
  private readonly adapters: readonly PlatformAdapter[];
  private adapterFor(platform: string) {
    const adapter = this.adapters.find((item) => item.id === platform);
    if (!adapter)
      throw new ServiceError(
        400,
        "unsupported_platform",
        "This platform is not enabled.",
      );
    return adapter;
  }
  private readonly results = new Map<
    string,
    { value: Extraction; touched: number }
  >();
  private readonly assets = new Map<string, StoredAsset>();
  private readonly jobs = new Map<string, Job>();
  private readonly extractionControllers = new Set<AbortController>();
  private readonly mediaControllers = new Set<AbortController>();
  private readonly queue: string[] = [];
  private running = 0;
  private artifactBytes = 0;
  private reservedBytes = 0;
  private closed = false;
  private readonly timer: NodeJS.Timeout;

  constructor(private readonly options: ServiceOptions) {
    this.retentionMs = options.retentionMs ?? 60 * 60 * 1000;
    this.dependencies = { ...youtubeAdapter, ...options.dependencies };
    this.adapters = options.adapters ?? [
      { id: "youtube", ...this.dependencies },
    ];
    if (!options.dependencies && !options.adapters)
      this.adapters = platformAdapters;
    this.speech = new SpeechJobs(
      options.speech ?? {
        provider: groqProvider(
          process.env.GROQ_API_KEY,
          undefined,
          process.env.EXTRACTOR_EGRESS_PROXY,
        ),
      },
      {
        dataDir: options.dataDir,
        changed: (value) => {
          const stored = this.results.get(value.extractionId);
          if (!stored) return;
          stored.value.mediaTranscripts ??= [];
          const index = stored.value.mediaTranscripts.findIndex(
            (t) => t.assetId === value.assetId,
          );
          const snapshot = structuredClone(value);
          if (index >= 0) stored.value.mediaTranscripts[index] = snapshot;
          else stored.value.mediaTranscripts.push(snapshot);
          stored.touched = this.now();
        },
        reserve: (bytes) => {
          if (
            this.artifactBytes + this.reservedBytes + bytes >
            (options.maxArtifactBytes ?? 2 * 1024 * 1024 * 1024)
          )
            throw new SpeechError(
              "storage_full",
              "Local processing storage is full. Retry after jobs complete.",
            );
          this.reservedBytes += bytes;
        },
        release: (bytes) => {
          this.reservedBytes -= bytes;
        },
      },
    );
    this.ready = this.initialize();
    this.timer = setInterval(
      () => {
        void this.cleanup().catch(() => undefined);
      },
      Math.min(this.retentionMs, 60_000),
    );
    this.timer.unref();
  }
  private now() {
    return this.options.now?.() ?? Date.now();
  }
  private async initialize() {
    await mkdir(this.options.dataDir, { recursive: true, mode: 0o700 });
    // This is an app-owned scratch directory; old in-memory IDs cannot survive a restart.
    for (const entry of await readdir(this.options.dataDir, {
      withFileTypes: true,
    })) {
      if (entry.name.startsWith("work-"))
        await rm(resolve(this.options.dataDir, entry.name), {
          recursive: true,
          force: true,
        });
    }
  }
  async health() {
    await this.ready;
    return {
      status: "ok",
      platforms: this.adapters.map(({ id }) => id),
      dependencies: await this.dependencies.check(),
      retentionMs: this.retentionMs,
      persistence: "ephemeral",
      speech: this.speech.health(),
      runningDownloads: this.running,
      queuedDownloads: this.queue.length,
    };
  }
  async extract(
    input: ExtractInput,
    signal?: AbortSignal,
  ): Promise<Extraction> {
    await this.ready;
    if (this.closed)
      throw new ServiceError(
        503,
        "shutting_down",
        "The server is shutting down.",
      );
    const parsed = extractInputSchema.parse(input);
    let identity: { canonicalUrl: string };
    let adapter: PlatformAdapter;
    try {
      ({ identity, adapter } = resolvePlatform(parsed.url, this.adapters));
    } catch {
      throw new ServiceError(
        400,
        "unsupported_url",
        "Enter a supported public HTTPS media URL. Supported: YouTube, Instagram, LinkedIn, Threads, X and TikTok posts (TikTok integration incomplete).",
      );
    }
    if (this.extractionControllers.size >= 4)
      throw new ServiceError(
        429,
        "busy",
        "Four extractions are already running. Try again shortly.",
      );
    const controller = new AbortController();
    this.extractionControllers.add(controller);
    const abort = () => controller.abort();
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) controller.abort();
    const timeout = setTimeout(
      abort,
      this.options.extractionTimeoutMs ?? 60_000,
    );
    try {
      const extracted = extractionSchema.parse(
        await adapter.extract(
          {
            ...parsed,
            url: adapter.id === "x" ? parsed.url : identity.canonicalUrl,
          },
          { signal: controller.signal },
        ),
      );
      if (extracted.platform !== adapter.id)
        throw new Error("Adapter platform mismatch");
      if (controller.signal.aborted)
        throw new ServiceError(
          408,
          "extraction_cancelled",
          "Extraction was cancelled or exceeded its time limit.",
        );
      const remap = new Map(
        extracted.assets.map((asset) => [asset.id, randomUUID()]),
      );
      const value = {
        ...extracted,
        id: randomUUID(),
        submittedUrl: parsed.url,
        assets: extracted.assets.map((asset) => ({
          ...asset,
          source: asset.source ?? { id: asset.id, owner: "root" as const },
          id: remap.get(asset.id)!,
          ...(asset.thumbnailId
            ? { thumbnailId: remap.get(asset.thumbnailId) }
            : {}),
        })),
        context: extracted.context?.map((item) => ({
          ...item,
          assetIds: item.assetIds.map((id) => remap.get(id)!),
        })),
        conversation: extracted.conversation
          ? {
              ...extracted.conversation,
              items: extracted.conversation.items.map((item) => ({
                ...item,
                assetIds: item.assetIds.map((id) => remap.get(id)!),
              })),
            }
          : undefined,
      };
      if (extracted.document)
        value.document = {
          ...extracted.document,
          pages: extracted.document.pages.map((page) => ({
            ...page,
            imageAssetId: page.imageAssetId
              ? (remap.get(page.imageAssetId) ?? null)
              : null,
          })),
        };
      await this.cleanup();
      while (this.results.size >= (this.options.maxResults ?? 100))
        await this.removeResult(this.results.keys().next().value!);
      this.results.set(value.id, { value, touched: this.now() });
      for (const asset of value.assets)
        this.assets.set(asset.id, { asset, extractionId: value.id });
      // Captions complete synchronously; missing captions queue speech without
      // holding the extraction request or linking job life to the open browser.
      for (const asset of value.assets.filter(
        (a) => a.kind === "video" || a.kind === "audio",
      )) {
        try {
          this.speech.start(value, asset.id, adapter);
        } catch {
          value.diagnostics.warnings.push(
            "Automatic speech could not be queued. Retry transcription later.",
          );
        }
      }
      return this.extractionView(value);
    } catch (error) {
      if (controller.signal.aborted)
        throw new ServiceError(
          408,
          "extraction_cancelled",
          "Extraction was cancelled or exceeded its time limit.",
        );
      throw publicError(error);
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", abort);
      this.extractionControllers.delete(controller);
    }
  }
  get(input: GetInput) {
    const { id, section, start, limit } = getInputSchema.parse(input);
    const stored = this.results.get(id);
    if (!stored || this.now() - stored.touched > this.retentionMs)
      throw new ServiceError(
        404,
        "not_found",
        "This extraction expired or does not exist. Extract the source again.",
      );
    const result = this.extractionView(stored.value);
    if (section === "all") return structuredClone(result);
    if (section === "assets" || section === "media")
      return {
        id,
        start,
        limit,
        total: result.assets.length,
        assets: result.assets.slice(start, start + limit),
      };
    if (section === "related")
      return {
        id,
        start,
        limit,
        total: result.relatedItems?.length ?? 0,
        items: result.relatedItems?.slice(start, start + limit) ?? [],
      };
    if (section === "detail") return { id, rich: result.rich ?? null };
    if (section === "replies")
      return {
        id,
        coverage: result.replies ?? {
          state: "unavailable",
          reason: "Reply acquisition is unavailable.",
        },
        items: [],
      };
    if (section === "conversation") {
      const conversation = result.conversation;
      return {
        id,
        ...conversation,
        start,
        limit,
        total: conversation?.items.length ?? 0,
        items: conversation?.items.slice(start, start + limit) ?? [],
      };
    }
    if (section === "context")
      return {
        id,
        start,
        limit,
        total: result.context?.length ?? 0,
        items: result.context?.slice(start, start + limit) ?? [],
      };
    if (section === "text")
      return {
        id,
        title: result.title,
        description: result.description,
        transcript: result.transcript.text,
      };
    if (section === "transcript")
      return { id, ...structuredClone(result.transcript) };
    if (section === "segments")
      return {
        id,
        start,
        limit,
        total: result.transcript.segments.length,
        segments: structuredClone(
          result.transcript.segments.slice(start, start + limit),
        ),
      };
    if (
      section === "comments" ||
      section === "documents" ||
      section === "relations"
    ) {
      const items =
        section === "comments"
          ? (result.comments?.items ?? [])
          : section === "documents"
            ? (result.document?.pages ?? [])
            : result.relations;
      const maximum =
        section === "comments" ? 50 : section === "documents" ? 100 : 1000;
      const boundedLimit = Math.min(limit, maximum);
      return {
        id,
        section,
        start,
        limit: boundedLimit,
        total: items.length,
        hasMore: start + boundedLimit < items.length,
        ...(section === "comments"
          ? {
              comments: result.comments
                ? { ...result.comments, items: undefined }
                : null,
            }
          : {}),
        ...(section === "documents"
          ? {
              document: result.document
                ? { ...result.document, pages: undefined }
                : null,
            }
          : {}),
        items: structuredClone(items.slice(start, start + boundedLimit)),
      };
    }
    return { id, providerData: structuredClone(result.providerData ?? null) };
  }
  private extractionView(value: Extraction): Extraction {
    const result = structuredClone(value);
    if (result.platform === "tiktok")
      for (const asset of result.assets) asset.url = null;
    const videos = result.assets.filter(
      (a) => a.kind === "video" || a.kind === "audio",
    );
    const video = videos.length === 1 ? videos[0] : undefined;
    if (
      video?.source?.owner === "root" &&
      result.transcript.state !== "available"
    ) {
      const speech = result.mediaTranscripts?.find(
        (t) => t.assetId === video.id,
      );
      if (
        speech?.method === "captions" &&
        video.captions?.state === "available"
      )
        result.transcript = structuredClone(video.captions);
      else if (speech?.method === "speech" && speech.text)
        result.transcript = {
          state: "available",
          reason: speech.state === "partial" ? speech.reason : null,
          text: speech.text,
          segments: speech.segments,
          language: speech.language,
          autogenerated: true,
          label: `${speech.provider} · ${speech.model}`,
        };
    }
    if (result.platform === "instagram")
      for (const asset of result.assets) asset.url = null;
    return result;
  }
  speechSettings(input?: unknown) {
    return input === undefined
      ? this.speech.health()
      : this.speech.settings(speechSettingsSchema.parse(input).concurrency);
  }
  async transcribe(input: unknown) {
    await this.ready;
    if (this.closed)
      throw new ServiceError(
        503,
        "shutting_down",
        "The server is shutting down.",
      );
    const { extractionId, assetId, fresh, language } =
      transcribeInputSchema.parse(input);
    this.get({ id: extractionId });
    const asset = this.asset(assetId);
    if (
      asset.extractionId !== extractionId ||
      !["video", "audio"].includes(asset.asset.kind) ||
      asset.file
    )
      throw new ServiceError(
        400,
        "invalid_asset",
        "Select a source media asset from this extraction.",
      );
    const extraction = this.results.get(extractionId)!.value;
    return this.speech.start(
      extraction,
      assetId,
      this.adapterFor(extraction.platform),
      fresh,
      language,
    );
  }
  getTranscription(id: string): Transcription {
    const value = this.speech.get(id);
    this.get({ id: value.extractionId });
    return value;
  }
  cancelTranscription(id: string) {
    this.getTranscription(id);
    return this.speech.cancel(id);
  }
  exportTranscription(id: string, format: unknown) {
    return exportTranscript(
      this.getTranscription(id),
      z.enum(["text", "srt", "vtt"]).parse(format),
    );
  }
  private asset(id: string): StoredAsset {
    const stored = this.assets.get(id);
    if (!stored)
      throw new ServiceError(
        404,
        "asset_not_found",
        "This asset expired or does not exist.",
      );
    this.get({ id: stored.extractionId });
    return stored;
  }
  async readAsset(input: z.input<typeof assetInputSchema>): Promise<AssetData> {
    const { id } = assetInputSchema.parse(input);
    const stored = this.asset(id);
    if (stored.file)
      return {
        kind: "file",
        file: { ...stored.file },
        mime: stored.file.mime,
        size: stored.file.size,
      };
    if (["video", "audio"].includes(stored.asset.kind) || !stored.asset.url)
      throw new ServiceError(
        409,
        "download_required",
        "Prepare the video download before reading it.",
      );
    if (this.mediaControllers.size >= 4)
      throw new ServiceError(
        429,
        "busy",
        "Four image reads are already running. Try again shortly.",
      );
    const controller = new AbortController();
    this.mediaControllers.add(controller);
    const timeout = setTimeout(() => controller.abort(), 20_000);
    try {
      const image = await this.adapterFor(
        this.results.get(stored.extractionId)!.value.platform,
      ).image(stored.asset.url, {
        signal: controller.signal,
        maxBytes: this.options.maxImageBytes ?? 16 * 1024 * 1024,
      });
      return {
        kind: "bytes",
        bytes: image.bytes,
        mime: image.mime,
        size: image.bytes.length,
      };
    } catch (error) {
      throw publicError(error);
    } finally {
      clearTimeout(timeout);
      this.mediaControllers.delete(controller);
    }
  }
  async download(input: unknown): Promise<Download> {
    await this.ready;
    if (this.closed)
      throw new ServiceError(
        503,
        "shutting_down",
        "The server is shutting down.",
      );
    const { extractionId, assetId, quality } = downloadInputSchema.parse(input);
    this.get({ id: extractionId });
    const stored = this.asset(assetId);
    if (
      stored.extractionId !== extractionId ||
      !stored.asset.actions.includes("download")
    )
      throw new ServiceError(
        400,
        "invalid_asset",
        "Select a downloadable asset from this extraction.",
      );
    await this.cleanup();
    while (this.jobs.size >= (this.options.maxJobs ?? 100)) {
      const oldest = [...this.jobs].find(
        ([, job]) => !["queued", "running"].includes(job.value.state),
      );
      if (!oldest)
        throw new ServiceError(
          429,
          "queue_full",
          "The download queue is full. Try again after a job completes.",
        );
      await this.removeJob(oldest[0]);
    }
    if (this.queue.length >= (this.options.maxQueue ?? 20))
      throw new ServiceError(
        429,
        "queue_full",
        "The download queue is full. Try again after a job completes.",
      );
    const value: Download = {
      id: randomUUID(),
      extractionId,
      assetId,
      quality: stored.asset.kind === "video" ? quality : "best",
      state: "queued",
      progress: null,
      error: null,
      fileAssetId: null,
      mime: null,
      size: null,
      width: null,
      height: null,
      codecs: null,
      createdAt: new Date(this.now()).toISOString(),
    };
    this.jobs.set(value.id, {
      value,
      controller: new AbortController(),
      touched: this.now(),
    });
    this.queue.push(value.id);
    queueMicrotask(() => this.pump());
    return { ...value };
  }
  getDownload(id: string): Download {
    const job = this.jobs.get(id);
    if (!job || this.now() - job.touched > this.retentionMs)
      throw new ServiceError(
        404,
        "download_not_found",
        "This download expired or does not exist.",
      );
    return { ...job.value };
  }
  cancel(id: string): Download {
    const job = this.jobs.get(id);
    this.getDownload(id);
    if (job && ["queued", "running"].includes(job.value.state)) {
      job.controller.abort();
      job.value.state = "cancelled";
      job.value.progress = null;
      job.touched = this.now();
      const index = this.queue.indexOf(id);
      if (index >= 0) this.queue.splice(index, 1);
    }
    return this.getDownload(id);
  }
  private pump() {
    while (!this.closed && this.running < 2 && this.queue.length) {
      const job = this.jobs.get(this.queue.shift()!);
      if (!job || job.value.state !== "queued") continue;
      this.running++;
      void this.run(job).finally(() => {
        this.running--;
        this.pump();
      });
    }
  }
  private async run(job: Job) {
    job.value.state = "running";
    const stored = this.assets.get(job.value.assetId);
    const budget = ["video", "audio"].includes(stored?.asset.kind ?? "")
      ? (this.options.maxDownloadBytes ?? 512 * 1024 * 1024)
      : (this.options.maxImageBytes ?? 16 * 1024 * 1024);
    // The video provider permits source plus conversion output concurrently.
    const workspaceBudget = ["video", "audio"].includes(
      stored?.asset.kind ?? "",
    )
      ? budget * 2
      : budget;
    let reserved = false;
    let retained = false;
    const timeout = setTimeout(
      () => job.controller.abort(),
      this.options.downloadTimeoutMs ?? 10 * 60 * 1000,
    );
    try {
      if (!stored)
        throw new ServiceError(
          404,
          "asset_not_found",
          "The source asset expired. Extract the source again.",
        );
      if (
        this.artifactBytes + this.reservedBytes + workspaceBudget >
        (this.options.maxArtifactBytes ?? 2 * 1024 * 1024 * 1024)
      )
        throw new ServiceError(
          507,
          "storage_full",
          "Local artifact storage is full. Wait for downloads to expire.",
        );
      this.reservedBytes += workspaceBudget;
      reserved = true;
      job.directory = resolve(this.options.dataDir, `work-${job.value.id}`);
      await mkdir(job.directory, { recursive: true, mode: 0o700 });
      let file: FileInfo;
      if (["video", "audio"].includes(stored.asset.kind)) {
        const result = this.results.get(stored.extractionId)!.value;
        const adapter = this.adapterFor(result.platform);
        if (!adapter.video)
          throw new ServiceError(
            400,
            "invalid_asset",
            "This platform has no resolved video source.",
          );
        const dependencies = await adapter.check();
        if (
          Object.values(dependencies).some(
            (dependency) => !dependency.available,
          )
        )
          throw new ServiceError(
            503,
            "missing_dependency",
            `Missing download dependencies: ${Object.entries(dependencies)
              .filter(([, dependency]) => !dependency.available)
              .map(([name]) => name)
              .join(", ")}. Install them and restart the server.`,
          );
        file = await adapter.video({
          url: result.canonicalUrl,
          asset: structuredClone(stored.asset),
          outputDir: job.directory,
          signal: job.controller.signal,
          maxBytes: budget,
          quality: job.value.quality,
          onProgress: (progress) => {
            if (!job.controller.signal.aborted)
              job.value.progress =
                typeof progress === "number" && Number.isFinite(progress)
                  ? Math.max(0, Math.min(100, progress))
                  : null;
          },
        });
      } else {
        if (!stored.asset.url)
          throw new ServiceError(
            400,
            "invalid_asset",
            "This asset has no downloadable source.",
          );
        const image = await this.adapterFor(
          this.results.get(stored.extractionId)!.value.platform,
        ).image(stored.asset.url, {
          signal: job.controller.signal,
          maxBytes: budget,
        });
        const path = resolve(job.directory, "image");
        await writeFile(path, image.bytes, { flag: "wx", mode: 0o600 });
        file = {
          path,
          mime: image.mime,
          size: image.bytes.length,
          width: image.width,
          height: image.height,
          codecs: null,
        };
      }
      if (job.controller.signal.aborted)
        throw new ServiceError(
          408,
          "cancelled",
          "The download was cancelled or exceeded its time limit.",
        );
      const actualPath = await realpath(file.path);
      const directory = await realpath(job.directory);
      if (!actualPath.startsWith(`${directory}${sep}`))
        throw new Error("Output containment failed");
      const info = await stat(actualPath);
      if (!info.isFile() || info.size > budget)
        throw new ServiceError(
          413,
          "file_too_large",
          "The downloaded file exceeds the configured limit.",
        );
      file = { ...file, path: actualPath, size: info.size };
      const id = randomUUID();
      this.assets.set(id, {
        asset: { ...stored.asset, id, url: null, mime: file.mime },
        extractionId: stored.extractionId,
        file,
        directory: job.directory,
      });
      this.artifactBytes += file.size;
      retained = true;
      Object.assign(job.value, {
        state: "completed",
        progress: 100,
        fileAssetId: id,
        mime: file.mime,
        size: file.size,
        width: file.width,
        height: file.height,
        codecs: file.codecs,
      });
    } catch (error) {
      job.value.state = job.controller.signal.aborted ? "cancelled" : "failed";
      job.value.error = job.controller.signal.aborted
        ? null
        : publicError(error).message;
      job.value.progress = null;
    } finally {
      clearTimeout(timeout);
      if (reserved) this.reservedBytes -= workspaceBudget;
      job.touched = this.now();
      if (!retained && job.directory)
        await rm(job.directory, { recursive: true, force: true }).catch(
          () => undefined,
        );
    }
  }
  private async removeJob(id: string) {
    const job = this.jobs.get(id);
    if (!job) return;
    job.controller.abort();
    const index = this.queue.indexOf(id);
    if (index >= 0) this.queue.splice(index, 1);
    if (job.value.fileAssetId) {
      const asset = this.assets.get(job.value.fileAssetId);
      this.artifactBytes -= asset?.file?.size ?? 0;
      this.assets.delete(job.value.fileAssetId);
    }
    this.jobs.delete(id);
    if (job.directory)
      await rm(job.directory, { recursive: true, force: true });
  }
  private async removeResult(id: string) {
    await this.speech.removeExtraction(id);
    for (const [jobId, job] of this.jobs)
      if (job.value.extractionId === id) await this.removeJob(jobId);
    for (const [assetId, asset] of this.assets)
      if (asset.extractionId === id) this.assets.delete(assetId);
    this.results.delete(id);
  }
  async cleanup() {
    await this.ready;
    const cutoff = this.now() - this.retentionMs;
    for (const [id, result] of this.results)
      if (result.touched < cutoff) await this.removeResult(id);
    for (const [id, job] of this.jobs)
      if (job.touched < cutoff) await this.removeJob(id);
  }
  async close() {
    this.closed = true;
    clearInterval(this.timer);
    for (const controller of this.extractionControllers) controller.abort();
    for (const controller of this.mediaControllers) controller.abort();
    for (const job of this.jobs.values()) job.controller.abort();
    await this.ready;
    await this.speech.close();
    // Acquisition functions honor cancellation and remove partial files before settling.
    while (this.running)
      await new Promise((resolve) => setTimeout(resolve, 10));
    for (const id of [...this.results.keys()]) await this.removeResult(id);
  }
}
