import { randomUUID } from "node:crypto";
import { mkdir, rm, realpath, lstat } from "node:fs/promises";
import { resolve, sep } from "node:path";
import type { Extraction, Transcription } from "@extractor/contracts";
import type { PlatformAdapter } from "../platforms";
import { maxSpeechWindows, prepareAudio } from "./audio";
import { SpeechBudget } from "./budget";
import { SpeechError, type SpeechProvider } from "./provider";

export interface SpeechOptions {
  provider: SpeechProvider;
  concurrency?: number;
  dailyBudgetUsd?: number;
  budgetDir?: string;
  maxDuration?: number;
  maxAudioBytes?: number;
  timeoutMs?: number;
  prepare?: typeof prepareAudio;
  now?: () => number;
}
interface Job {
  value: Transcription;
  controller: AbortController;
  touched: number;
  adapter: PlatformAdapter;
  extraction: Extraction;
  language?: string;
  done?: Promise<void>;
}
const active = (state: string) => state === "queued" || state === "running";

export class SpeechJobs {
  private jobs = new Map<string, Job>();
  private running = 0;
  private closed = false;
  private concurrency: number;
  private budget: SpeechBudget;
  readonly maxDuration: number;
  readonly workspaceBytes: number;
  constructor(
    private options: SpeechOptions,
    private hooks: {
      dataDir: string;
      changed: (value: Transcription) => void;
      reserve: (bytes: number) => void;
      release: (bytes: number) => void;
    },
  ) {
    this.concurrency = options.concurrency ?? 5;
    this.maxDuration = options.maxDuration ?? 3600;
    this.workspaceBytes =
      (options.maxAudioBytes ?? 128 * 1024 * 1024) +
      Math.ceil(this.maxDuration * 32000) +
      1024 * 1024;
    if (
      !Number.isInteger(this.concurrency) ||
      this.concurrency < 1 ||
      this.concurrency > 20 ||
      !Number.isFinite(this.maxDuration) ||
      this.maxDuration <= 0 ||
      this.maxDuration > 14400 ||
      !Number.isFinite(options.dailyBudgetUsd ?? 1) ||
      (options.dailyBudgetUsd ?? 1) < 0
    )
      throw new Error("Invalid speech limits");
    this.budget = new SpeechBudget(
      resolve(
        options.budgetDir ?? resolve(hooks.dataDir, ".."),
        "speech-budget.json",
      ),
      options.dailyBudgetUsd ?? 1,
      options.now,
    );
  }
  private now() {
    return this.options.now?.() ?? Date.now();
  }
  health() {
    const availability = this.options.provider.availability();
    return {
      provider: this.options.provider.id,
      model: this.options.provider.model,
      configured: availability.available,
      available: availability.available,
      availabilityVerified: availability.verified ?? false,
      reason: availability.reason,
      concurrency: this.concurrency,
      running: this.running,
      queued: [...this.jobs.values()].filter((j) => j.value.state === "queued")
        .length,
      dailyBudgetUsd: this.options.dailyBudgetUsd ?? 1,
      budgetDay: "UTC",
      maxDurationSeconds: this.maxDuration,
      cloudFallback: false,
    };
  }
  settings(concurrency: number) {
    this.concurrency = concurrency;
    this.pump();
    return this.health();
  }
  start(
    extraction: Extraction,
    assetId: string,
    adapter: PlatformAdapter,
    fresh = false,
    language?: string,
  ): Transcription {
    if (this.closed)
      throw new SpeechError("shutting_down", "The server is shutting down.");
    const previous = [...this.jobs.values()].find(
      (j) =>
        j.value.extractionId === extraction.id && j.value.assetId === assetId,
    );
    if (previous && (active(previous.value.state) || !fresh))
      return structuredClone(previous.value);
    if (this.jobs.size >= 500)
      throw new SpeechError(
        "speech_queue_full",
        "Speech job storage is full. Wait for older extractions to expire.",
      );
    const asset = extraction.assets.find((a) => a.id === assetId);
    if (!asset || !["video", "audio"].includes(asset.kind))
      throw new SpeechError(
        "invalid_asset",
        "Select a source video from this extraction.",
      );
    const captions =
      asset.captions ??
      (asset.source?.owner !== "related" &&
      extraction.assets.filter((a) => a.kind === "video" || a.kind === "audio")
        .length === 1
        ? extraction.transcript
        : undefined);
    const caption =
      captions?.state === "available" && Boolean(captions.text?.trim());
    const value: Transcription = {
      id: randomUUID(),
      extractionId: extraction.id,
      assetId,
      state: "queued",
      phase: "queued",
      captionState: caption
        ? "available"
        : captions?.state === "failed"
          ? "failed"
          : "unavailable",
      audioState: "unknown",
      method: null,
      provider: null,
      model: null,
      language: null,
      text: null,
      segments: [],
      completedChunks: 0,
      totalChunks: 0,
      reason: null,
      errorCode: null,
      createdAt: new Date(this.now()).toISOString(),
      capturedAt: null,
    };
    if (caption && !fresh)
      Object.assign(value, {
        state: "complete",
        phase: "done",
        method: "captions",
        language: captions!.language,
        text: captions!.text,
        segments: structuredClone(captions!.segments),
        capturedAt: extraction.extractedAt,
      });
    else {
      const availability = this.options.provider.availability();
      if (
        asset.source?.owner === "related" ||
        !adapter.audio ||
        !availability.available ||
        ((asset.duration ?? extraction.duration) !== null &&
          (asset.duration ?? extraction.duration)! > this.maxDuration)
      )
        Object.assign(value, {
          state: "unavailable",
          phase: "done",
          reason:
            asset.source?.owner === "related"
              ? "Related media requires its own extraction for speech."
              : !adapter.audio
                ? "This platform cannot resolve audio yet."
                : !availability.available
                  ? availability.reason
                  : "The media exceeds the speech duration limit.",
          errorCode:
            asset.source?.owner === "related"
              ? "related_media"
              : !adapter.audio
                ? "audio_unsupported"
                : !availability.available
                  ? "provider_unavailable"
                  : "duration_limit",
        });
      else if (
        [...this.jobs.values()].filter((j) => j.value.state === "queued")
          .length >= 50
      )
        Object.assign(value, {
          state: "unavailable",
          phase: "done",
          reason: "The speech queue is full. Retry after jobs complete.",
          errorCode: "speech_queue_full",
        });
    }
    if (previous) this.jobs.delete(previous.value.id);
    this.jobs.set(value.id, {
      value,
      controller: new AbortController(),
      touched: this.now(),
      adapter,
      extraction,
      language,
    });
    this.hooks.changed(value);
    queueMicrotask(() => this.pump());
    return structuredClone(value);
  }
  get(id: string) {
    const job = this.jobs.get(id);
    if (!job)
      throw new SpeechError(
        "transcription_not_found",
        "This transcription expired or does not exist.",
      );
    return structuredClone(job.value);
  }
  cancel(id: string) {
    const job = this.jobs.get(id);
    this.get(id);
    if (job && active(job.value.state)) {
      job.controller.abort();
      Object.assign(job.value, {
        state: "cancelled",
        phase: "done",
        reason: "Speech transcription was cancelled.",
        errorCode: "cancelled",
      });
      this.hooks.changed(job.value);
    }
    return this.get(id);
  }
  private pump() {
    while (!this.closed && this.running < this.concurrency) {
      const job = [...this.jobs.values()].find(
        (j) => j.value.state === "queued",
      );
      if (!job) break;
      job.value.state = "running";
      this.running++;
      job.done = this.run(job).finally(() => {
        this.running--;
        this.pump();
      });
    }
  }
  private async run(job: Job) {
    const directory = resolve(
      this.hooks.dataDir,
      `work-speech-${job.value.id}`,
    );
    const signal = AbortSignal.any([
      job.controller.signal,
      AbortSignal.timeout(this.options.timeoutMs ?? 30 * 60_000),
    ]);
    let reserved = false;
    let failures = 0;
    const texts: string[] = [];
    try {
      this.hooks.reserve(this.workspaceBytes);
      reserved = true;
      await mkdir(directory, { recursive: true, mode: 0o700 });
      job.value.phase = "acquiring";
      this.hooks.changed(job.value);
      const audio = await job.adapter.audio!({
        url: job.extraction.canonicalUrl,
        assetId: job.value.assetId,
        asset: structuredClone(
          job.extraction.assets.find((a) => a.id === job.value.assetId)!,
        ),
        outputDir: directory,
        signal,
        maxBytes: this.options.maxAudioBytes ?? 128 * 1024 * 1024,
        maxDuration: this.maxDuration,
      });
      signal.throwIfAborted();
      if (!audio.hasAudio) {
        Object.assign(job.value, {
          state: "no_audio",
          audioState: "no_audio",
          reason: "This media has no audio stream.",
        });
        return;
      }
      if (
        !audio.path ||
        !Number.isFinite(audio.duration) ||
        audio.duration <= 0 ||
        audio.duration > this.maxDuration
      )
        throw new SpeechError(
          "duration_limit",
          "The audio duration is invalid or exceeds the configured limit.",
        );
      const root = await realpath(directory);
      const source = await realpath(audio.path);
      const info = await lstat(audio.path);
      if (
        !source.startsWith(`${root}${sep}`) ||
        info.isSymbolicLink() ||
        !info.isFile() ||
        info.size > (this.options.maxAudioBytes ?? 128 * 1024 * 1024)
      )
        throw new SpeechError(
          "invalid_audio",
          "Audio containment or size validation failed.",
        );
      job.value.audioState = "available";
      job.value.phase = "preparing";
      this.hooks.changed(job.value);
      const chunks = await (this.options.prepare ?? prepareAudio)(
        source,
        audio.duration,
        directory,
        signal,
      );
      if (chunks.length > maxSpeechWindows)
        throw new SpeechError(
          "invalid_audio",
          "Audio preparation returned an invalid number of chunks.",
        );
      if (!chunks.length) {
        job.value.state = "no_speech";
        job.value.reason = "No speech was detected in the audio.";
        job.value.capturedAt = new Date(this.now()).toISOString();
        return;
      }
      job.value.totalChunks = chunks.length;
      job.value.phase = "transcribing";
      job.value.method = "speech";
      job.value.provider = this.options.provider.id;
      job.value.model = this.options.provider.model;
      for (const chunk of chunks) {
        signal.throwIfAborted();
        this.hooks.changed(job.value);
        try {
          // Reserve before submission, serially across all concurrent jobs. An
          // ambiguous network failure is not automatically retried or refunded.
          if (this.options.provider.id === "groq")
            await this.budget.reserve(chunk.duration);
          signal.throwIfAborted();
          const result = await this.options.provider.transcribe({
            path: chunk.path,
            duration: chunk.duration,
            language: job.language,
            signal,
          });
          signal.throwIfAborted();
          const text = result.text.trim();
          if (
            [...texts, text].join(" ").length > 1_000_000 ||
            job.value.segments.length + result.segments.length > 20_000
          )
            throw new SpeechError(
              "transcript_limit",
              "The transcript exceeds its text limit.",
            );
          if (text) texts.push(text);
          job.value.segments.push(
            ...result.segments.map((s) => ({
              ...s,
              start: s.start + chunk.offset,
            })),
          );
          job.value.language ??= result.language;
          job.value.completedChunks++;
        } catch (error) {
          signal.throwIfAborted();
          failures++;
          const safe =
            error instanceof SpeechError
              ? error
              : new SpeechError(
                  "speech_failed",
                  "Speech transcription failed for an audio chunk.",
                );
          job.value.reason = safe.message;
          job.value.errorCode = safe.code;
          if (
            [
              "daily_budget_exceeded",
              "budget_unavailable",
              "provider_unauthorized",
              "provider_rate_limited",
              "transcript_limit",
            ].includes(safe.code)
          )
            break;
        }
        job.value.text = texts.join(" ") || null;
        this.hooks.changed(job.value);
      }
      job.value.text = texts.join(" ") || null;
      job.value.state = failures
        ? job.value.text
          ? "partial"
          : "failed"
        : job.value.text
          ? "complete"
          : "no_speech";
      if (!failures && !job.value.text)
        job.value.reason = "No speech was detected in the audio.";
      job.value.capturedAt = new Date(this.now()).toISOString();
    } catch (error) {
      const acquisitionCode = (error as { code?: unknown })?.code;
      if (
        !(error instanceof SpeechError) &&
        ["audio_too_large", "duration_limit"].includes(String(acquisitionCode))
      )
        error = new SpeechError(
          String(acquisitionCode),
          acquisitionCode === "audio_too_large"
            ? "The audio source exceeds the byte limit."
            : "The audio source exceeds the duration limit.",
        );
      job.value.state = signal.aborted ? "cancelled" : "failed";
      if (job.value.audioState === "unknown" && !signal.aborted)
        job.value.audioState = "failed";
      job.value.errorCode = signal.aborted
        ? "cancelled"
        : error instanceof SpeechError
          ? error.code
          : "audio_acquisition_failed";
      job.value.reason = signal.aborted
        ? "Speech transcription was cancelled or exceeded its time limit."
        : error instanceof SpeechError
          ? error.message
          : "Audio could not be acquired or prepared. Metadata remains available.";
      job.value.text = texts.join(" ") || null;
    } finally {
      job.value.phase = "done";
      job.touched = this.now();
      await rm(directory, { recursive: true, force: true }).catch(
        () => undefined,
      );
      if (reserved) this.hooks.release(this.workspaceBytes);
      this.hooks.changed(job.value);
    }
  }
  async removeExtraction(id: string) {
    const jobs = [...this.jobs.values()].filter(
      (j) => j.value.extractionId === id,
    );
    for (const job of jobs) {
      job.controller.abort();
      if (job.value.state === "queued") job.value.state = "cancelled";
    }
    await Promise.all(jobs.map((j) => j.done));
    for (const job of jobs) this.jobs.delete(job.value.id);
  }
  async close() {
    this.closed = true;
    for (const job of this.jobs.values()) job.controller.abort();
    await Promise.all([...this.jobs.values()].map((j) => j.done));
    this.jobs.clear();
  }
}
