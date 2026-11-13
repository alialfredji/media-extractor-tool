import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  extractionSchema,
  downloadSchema,
  previewMetadataSchema,
  type PreviewMetadata,
  type Asset,
  type Download,
  type Extraction,
} from "@extractor/contracts";
import {
  ArrowDownToLine,
  ArrowUpRight,
  Check,
  Copy,
  Moon,
  Sun,
  Play,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

type Quality = "best" | "480p" | "720p" | "1080p";
const qualities = [
  { value: "best", label: "Best" },
  { value: "480p", label: "480p" },
  { value: "720p", label: "720p" },
  { value: "1080p", label: "1080p" },
];

class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
async function api(path: string, body?: unknown): Promise<unknown> {
  const response = await fetch(path, {
    credentials: "same-origin",
    headers: {
      Accept: "application/json",
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined
      ? {}
      : { method: "POST", body: JSON.stringify(body) }),
  });
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new ApiError(
      response.status === 401 || response.status === 410
        ? "Preview access is unavailable. Reopen the latest protected preview link."
        : response.status === 502 || response.status === 504
          ? `The preview server could not be reached: invalid API response (HTTP ${response.status}). Reload the preview and retry.`
          : `The preview returned an invalid API response (HTTP ${response.status}). Reload the preview and retry. If this continues, report this status.`,
      response.status,
    );
  }
  if (!response.ok) {
    const failure = (data && typeof data === "object" ? data : {}) as {
      error?: string | { message?: string };
      message?: string;
    };
    throw new ApiError(
      typeof failure.error === "string"
        ? failure.error
        : failure.error?.message ||
            failure.message ||
            (response.status === 401
              ? "Preview access is missing or expired. Reopen the protected preview link."
              : response.status === 502 || response.status === 504
                ? "The preview server could not be reached. Retry shortly or reopen the preview."
                : "Request failed. Try again."),
      response.status,
    );
  }
  if (data === null)
    throw new ApiError(
      "The server returned an invalid response. Try again.",
      502,
    );
  return data;
}
function message(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Something went wrong. Try again.";
}
function timestamp(seconds: number) {
  const s = Math.floor(seconds);
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
    .filter((_, i) => i > 0 || s >= 3600)
    .map((n, i) => (i === 0 ? String(n) : String(n).padStart(2, "0")))
    .join(":");
}
function bytes(size: number) {
  return size < 1_000_000
    ? (size / 1000).toFixed(0) + " KB"
    : (size / 1_000_000).toFixed(1) + " MB";
}
function transcriptParagraphs(value: string) {
  return value.split(/\n\s*\n/).flatMap((paragraph) => {
    const words = paragraph.trim().split(/\s+/);
    const paragraphs: string[] = [];
    let current: string[] = [];
    for (const word of words) {
      current.push(word);
      if (
        current.length >= 90 ||
        (current.length >= 60 && /[.!?…]["'”’)]*$/.test(word))
      ) {
        paragraphs.push(current.join(" "));
        current = [];
      }
    }
    if (current.length) paragraphs.push(current.join(" "));
    return paragraphs;
  });
}
function assetUrl(id: string, mode = "preview") {
  return "/api/assets/" + encodeURIComponent(id) + "?mode=" + mode;
}
function saveFile(id: string) {
  const anchor = document.createElement("a");
  anchor.href = assetUrl(id, "download");
  anchor.download = "";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
}
function publication(result: Extraction) {
  if (result.publishedText) return result.publishedText;
  if (!result.publishedAt) return null;
  const date = new Date(result.publishedAt);
  return Number.isNaN(date.getTime())
    ? result.publishedAt
    : new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
}
function validUrl(value: string) {
  try {
    const u = new URL(value);
    return (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.port &&
      (["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"].includes(
        u.hostname,
      ) ||
        ([
          "m.threads.com",
          "m.threads.net",
          "threads.com",
          "www.threads.com",
          "threads.net",
          "www.threads.net",
        ].includes(u.hostname) &&
          /^(?:\/@[A-Za-z0-9._]{1,30}(?:\/post\/[A-Za-z0-9_-]{5,30}(?:\/embed)?)?|\/post\/[A-Za-z0-9_-]{5,30}(?:\/embed)?|\/(?:share|t|f)\/[A-Za-z0-9_.-]{1,100}|)\/?$/.test(
            u.pathname,
          )) ||
        [
          "youtube.com",
          "www.youtube.com",
          "m.youtube.com",
          "youtu.be",
          "instagram.com",
          "www.instagram.com",
          "m.instagram.com",
          "instagr.am",
          "www.instagr.am",
          "ig.me",
          "x.com",
          "www.x.com",
          "twitter.com",
          "www.twitter.com",
          "mobile.twitter.com",
          "mobile.x.com",
          "m.twitter.com",
          "fxtwitter.com",
          "www.fxtwitter.com",
          "fixupx.com",
          "www.fixupx.com",
          "t.co",
          "tiktok.com",
          "www.tiktok.com",
          "m.tiktok.com",
          "vm.tiktok.com",
          "vt.tiktok.com",

          "www.linkedin.com",
          "lnkd.in",
        ].includes(u.hostname) ||
        ["substack.com", "www.substack.com"].includes(u.hostname) ||
        u.hostname.endsWith(".substack.com") ||
        /^\/p\/[a-z0-9-]+\/?$/i.test(u.pathname) ||
        /^(?:(?:www|[a-z]{2})\.)?linkedin\.com$/.test(u.hostname))
    );
  } catch {
    return false;
  }
}
function fields(value: unknown, path = ""): [string, string][] {
  if (value === null) return [[path, "null — unavailable"]];
  if (Array.isArray(value))
    return value.length
      ? value.flatMap((entry, i) => fields(entry, path + "[" + i + "]"))
      : [[path, "[]"]];
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    return entries.length
      ? entries.flatMap(([key, entry]) =>
          fields(entry, path ? path + "." + key : key),
        )
      : [[path, "{}"]];
  }
  return [[path, String(value)]];
}
function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<"idle" | "copying" | "copied" | "failed">(
    "idle",
  );
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  async function copy() {
    setState("copying");
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 2500);
  }
  return (
    <div className="copy-control">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={state === "copying"}
        onClick={() => void copy()}
        aria-label={"Copy complete " + label}
      >
        {state === "copying" ? (
          <Spinner data-icon="inline-start" />
        ) : state === "copied" ? (
          <Check data-icon="inline-start" />
        ) : (
          <Copy data-icon="inline-start" />
        )}
        {state === "copied" ? "Copied" : "Copy"}
      </Button>
      {state === "failed" && (
        <span className="copy-error" role="status">
          Clipboard unavailable. Select the text to copy.
        </span>
      )}
    </div>
  );
}
function DownloadControl({
  asset,
  extractionId,
  job,
  onJob,
  label,
  sourceQualityOnly = false,
  sourceQualityHint,
}: {
  asset: Asset;
  extractionId: string;
  job?: Download;
  onJob: (job: Download) => void;
  label?: string;
  sourceQualityOnly?: boolean;
  sourceQualityHint?: string;
}) {
  const sourceOnly =
    sourceQualityOnly ||
    (asset.source?.id.startsWith("https://dms.licdn.com/") ?? false);
  const [quality, setQuality] = useState<Quality>(sourceOnly ? "best" : "720p");
  const availableQualities = sourceOnly ? qualities.slice(0, 1) : qualities;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = job?.state === "queued" || job?.state === "running";
  const video = asset.kind === "video";

  const ready =
    job?.state === "completed" &&
    job.fileAssetId &&
    (!video || job.quality === quality);
  async function action(cancel = false) {
    if (!cancel && ready && job.fileAssetId) {
      saveFile(job.fileAssetId);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onJob(
        downloadSchema.parse(
          await api(
            cancel && job
              ? "/api/downloads/" + encodeURIComponent(job.id) + "/cancel"
              : "/api/downloads",
            cancel
              ? {}
              : {
                  extractionId,
                  assetId: asset.id,
                  ...(video ? { quality } : {}),
                },
          ),
        ),
      );
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="download-control">
      <div className="action-row">
        {video && !sourceQualityOnly && (
          <Select
            items={availableQualities}
            value={quality}
            onValueChange={(value) => {
              if (value) setQuality(value as Quality);
            }}
            disabled={busy || running}
          >
            <SelectTrigger aria-label="Video quality">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {availableQualities.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        )}
        <Button
          variant={video ? "default" : "outline"}
          size="sm"
          onClick={() => void action(running)}
          disabled={busy}
        >
          {busy ? (
            <Spinner data-icon="inline-start" />
          ) : running ? (
            <X data-icon="inline-start" />
          ) : (
            <ArrowDownToLine data-icon="inline-start" />
          )}
          {running
            ? "Cancel"
            : ready
              ? label
                ? "Save thumbnail again"
                : "Save again"
              : job?.state === "failed" || job?.state === "cancelled"
                ? "Retry download"
                : asset.kind === "audio"
                  ? "Download audio"
                  : video
                    ? "Download MP4"
                    : label || "Download"}
        </Button>
        {(busy || running) && (
          <span className="job-state" role="status">
            {running
              ? job.state === "queued"
                ? "Queued…"
                : "Downloading…"
              : "Starting…"}
          </span>
        )}
        {ready && job?.state === "completed" && (
          <span className="job-state">
            {video && job.height !== null
              ? Math.min(job.width ?? job.height, job.height) + "p"
              : "Ready"}
            {job.size !== null ? " · " + bytes(job.size) : ""}
          </span>
        )}
        {job?.state === "cancelled" && (
          <span className="job-state">Cancelled</span>
        )}
      </div>
      {video && !sourceQualityOnly && !running && (
        <p className="quality-hint">
          {sourceOnly
            ? "Downloads the exposed source at its original resolution."
            : "Up to the selected resolution."}
        </p>
      )}
      {video && sourceQualityOnly && (
        <p className="quality-hint">
          {sourceQualityHint ??
            "Available public embed rendition; uploaded original is unavailable."}
        </p>
      )}
      {running && job.progress !== null && (
        <Progress value={job.progress} aria-label="Download progress" />
      )}
      {(error || job?.state === "failed") && (
        <p className="copy-error" role="alert">
          {error || job?.error || "Download failed. Try again."}
        </p>
      )}
    </div>
  );
}
function ImageGallery({
  assets,
  result,
  jobs,
  onJob,
  startIndex = 0,
}: {
  assets: Asset[];
  result: Extraction;
  jobs: Record<string, Download>;
  onJob: (job: Download) => void;
  startIndex?: number;
}) {
  const [preview, setPreview] = useState<Asset | null>(null);
  const documentPages =
    result.platform === "linkedin" && result.document
      ? result.document.pages.filter((page) => page.imageAssetId)
      : null;
  const pagePositions = new Map(
    documentPages?.map((page) => [page.imageAssetId, page.position]) ?? [],
  );
  const pageAssets = documentPages
    ? documentPages
        .map((page) => assets.find((asset) => asset.id === page.imageAssetId))
        .filter((asset): asset is Asset => Boolean(asset))
    : [];
  const otherAssets = documentPages
    ? assets.filter((asset) => !pagePositions.has(asset.id))
    : [];
  const [visibleCount, setVisibleCount] = useState(
    documentPages ? 1 : assets.length,
  );
  const visibleAssets = documentPages
    ? [...pageAssets.slice(0, visibleCount), ...otherAssets]
    : assets;
  const videoNumbers = new Map(
    assets
      .filter((asset) => asset.kind === "video" || asset.kind === "audio")
      .map((asset, index) => [asset.id, index + 1]),
  );
  return (
    <>
      <div className="image-grid">
        {visibleAssets
          .filter(
            (asset) => !assets.some((other) => other.thumbnailId === asset.id),
          )
          .map((asset, index) => (
            <figure key={asset.id} className="media-figure">
              {asset.kind === "video" || asset.kind === "audio" ? (
                <>
                  {jobs[asset.id]?.fileAssetId ? (
                    asset.kind === "audio" ? (
                      <audio
                        controls
                        src={assetUrl(jobs[asset.id].fileAssetId!)}
                        aria-label={"Audio " + (index + 1)}
                      />
                    ) : (
                      <video
                        controls
                        src={assetUrl(jobs[asset.id].fileAssetId!)}
                        aria-label={"Video " + videoNumbers.get(asset.id)}
                      />
                    )
                  ) : (
                    <div className="video-poster">
                      {asset.thumbnailId && (
                        <img
                          src={assetUrl(asset.thumbnailId)}
                          alt={asset.alt ?? "Video preview"}
                        />
                      )}
                      {asset.kind === "audio" ? "Audio" : "Video"}{" "}
                      {videoNumbers.get(asset.id)} · source available
                    </div>
                  )}
                  <figcaption>
                    {asset.kind === "audio" ? "Audio" : "Video"}{" "}
                    {videoNumbers.get(asset.id)}
                  </figcaption>
                  <DownloadControl
                    asset={asset}
                    extractionId={result.id}
                    job={jobs[asset.id]}
                    onJob={onJob}
                    sourceQualityOnly={result.platform === "threads"}
                  />
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="image-trigger"
                    disabled={!asset.actions.includes("preview")}
                    onClick={() => setPreview(asset)}
                    aria-label={
                      "Preview " + asset.kind + " " + (index + 1 + startIndex)
                    }
                  >
                    <img
                      src={assetUrl(asset.id)}
                      onLoad={(event) => {
                        event.currentTarget.hidden = false;
                        event.currentTarget.parentElement?.removeAttribute(
                          "data-failed",
                        );
                      }}
                      alt={asset.alt || "Image " + (index + 1 + startIndex)}
                      loading="lazy"
                      onError={(event) => {
                        const image = event.currentTarget;
                        const retries = Number(image.dataset.retries ?? 0);
                        if (retries < 3) {
                          image.dataset.retries = String(retries + 1);
                          setTimeout(
                            () => {
                              if (image.isConnected)
                                image.src =
                                  assetUrl(asset.id) +
                                  "&retry=" +
                                  (retries + 1);
                            },
                            1000 * (retries + 1),
                          );
                          return;
                        }
                        event.currentTarget.hidden = true;
                        event.currentTarget.parentElement?.setAttribute(
                          "data-failed",
                          "true",
                        );
                      }}
                    />
                    <span className="image-fallback">Preview unavailable</span>
                  </button>
                  <figcaption>
                    <span>
                      {pagePositions.has(asset.id)
                        ? `Page ${pagePositions.get(asset.id)}`
                        : asset.kind === "thumbnail"
                          ? "Thumbnail"
                          : "Image " +
                            (otherAssets.indexOf(asset) >= 0
                              ? otherAssets.indexOf(asset) + 1 + startIndex
                              : index + 1 + startIndex)}
                    </span>
                    <span>
                      {asset.width && asset.height
                        ? asset.width + " × " + asset.height
                        : ""}
                    </span>
                  </figcaption>
                  {asset.actions.includes("download") && (
                    <DownloadControl
                      asset={asset}
                      extractionId={result.id}
                      job={jobs[asset.id]}
                      onJob={onJob}
                    />
                  )}
                </>
              )}
            </figure>
          ))}
      </div>
      {documentPages && visibleCount < pageAssets.length && (
        <Button
          type="button"
          variant="outline"
          onClick={() => setVisibleCount((count) => count + 1)}
        >
          Show next page
        </Button>
      )}
      <Dialog
        open={preview !== null}
        onOpenChange={(open) => {
          if (!open) setPreview(null);
        }}
      >
        <DialogContent className="image-dialog">
          <DialogHeader>
            <DialogTitle>Image preview</DialogTitle>
            <DialogDescription>
              {preview?.alt || "Extracted image"}
            </DialogDescription>
          </DialogHeader>
          {preview && (
            <img
              className="full-image"
              src={assetUrl(preview.id)}
              alt={preview.alt || "Extracted image"}
            />
          )}
          <DialogFooter>
            {preview?.actions.includes("download") && (
              <DownloadControl
                asset={preview}
                extractionId={result.id}
                job={jobs[preview.id]}
                onJob={onJob}
              />
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
function SpeechSettings() {
  const [concurrency, setConcurrency] = useState("5");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    void api("/api/speech/settings")
      .then((value) => {
        const data = value as { concurrency: number };
        if (alive) setConcurrency(String(data.concurrency));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  async function apply() {
    setBusy(true);
    setStatus("");
    try {
      await api("/api/speech/settings", { concurrency: Number(concurrency) });
      setStatus("Saved for this server session.");
    } catch (error) {
      setStatus(message(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Field>
      <FieldLabel htmlFor="speech-concurrency">
        Speech jobs in parallel
      </FieldLabel>
      <div className="action-row">
        <Input
          id="speech-concurrency"
          type="number"
          min={1}
          max={20}
          step={1}
          value={concurrency}
          onChange={(e) => setConcurrency(e.target.value)}
          className="w-24"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={
            busy ||
            !Number.isInteger(Number(concurrency)) ||
            Number(concurrency) < 1 ||
            Number(concurrency) > 20
          }
          onClick={() => void apply()}
        >
          Apply
        </Button>
      </div>
      <p className="subtle">
        Missing captions start speech automatically. Groq mode uploads audio;
        the default estimated budget is $1/day.
      </p>
      {status && (
        <p className="subtle" role="status">
          {status}
        </p>
      )}
    </Field>
  );
}
function MediaSpeech({
  result,
  asset,
  index,
  onResult,
}: {
  result: Extraction;
  asset: Asset;
  index: number;
  onResult: (value: Extraction) => void;
}) {
  const [view, setView] = useState("full");
  const speech = result.mediaTranscripts?.find((t) => t.assetId === asset.id);
  const speechRunning = speech && ["queued", "running"].includes(speech.state);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [speechBusy, setSpeechBusy] = useState(false);
  const sourceTranscript =
    asset.captions ??
    (asset.source?.owner !== "related" &&
    result.assets.filter(
      (item) => item.kind === "video" || item.kind === "audio",
    ).length === 1
      ? result.transcript
      : {
          state: "unavailable" as const,
          text: null,
          segments: [],
          reason: "No source captions available.",
          language: null,
          label: null,
          autogenerated: null,
        });
  const transcript = speech?.text
    ? {
        ...sourceTranscript,
        state: "available" as const,
        text: speech.text,
        segments: speech.segments,
        language: speech.language,
        label:
          speech.method === "speech"
            ? String(speech.provider) + " · " + String(speech.model)
            : sourceTranscript.label,
      }
    : sourceTranscript;
  async function speechAction(cancel: boolean) {
    setSpeechBusy(true);
    setSpeechError(null);
    try {
      if (cancel && speech)
        await api(
          "/api/transcriptions/" + encodeURIComponent(speech.id) + "/cancel",
          {},
        );
      else
        await api("/api/transcriptions", {
          extractionId: result.id,
          assetId: asset.id,
          fresh: true,
        });
      onResult(
        extractionSchema.parse(
          await api("/api/extractions/" + encodeURIComponent(result.id)),
        ),
      );
    } catch (error) {
      setSpeechError(message(error));
    } finally {
      setSpeechBusy(false);
    }
  }
  return (
    <section
      className="media-speech"
      aria-label={
        (asset.kind === "audio" ? "Audio " : "Video ") +
        (index + 1) +
        " transcript"
      }
    >
      <h3>
        {asset.kind === "audio" ? "Audio" : "Video"} {index + 1}
      </h3>
      <p className="subtle">
        Source {asset.source?.id ?? asset.id} ·{" "}
        {transcript.label ?? "No caption source"}
      </p>
      {speech && (
        <div className="speech-status">
          <div className="action-row">
            <span className="subtle" role="status">
              {speechRunning
                ? speech.state === "queued"
                  ? "Speech queued…"
                  : speech.phase === "acquiring"
                    ? "Acquiring audio…"
                    : speech.phase === "preparing"
                      ? "Preparing audio…"
                      : `Transcribing audio${speech.totalChunks ? ` · ${speech.completedChunks}/${speech.totalChunks} chunks` : ""}…`
                : speech.method === "captions"
                  ? "Source captions"
                  : speech.state === "complete"
                    ? `Speech · ${speech.provider}`
                    : speech.reason || speech.state}
            </span>
            {(speechRunning ||
              ["failed", "partial", "cancelled", "unavailable"].includes(
                speech.state,
              )) && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={speechBusy}
                onClick={() => void speechAction(Boolean(speechRunning))}
              >
                {speechRunning
                  ? "Cancel speech"
                  : speech.state === "failed" ||
                      speech.state === "partial" ||
                      speech.state === "cancelled" ||
                      speech.state === "unavailable"
                    ? "Retry speech"
                    : speech.method === "captions"
                      ? "Transcribe audio"
                      : "Transcribe audio again"}
              </Button>
            )}
          </div>
          {speechError && (
            <p role="alert" className="copy-error">
              {speechError}
            </p>
          )}
        </div>
      )}
      {
        <Accordion multiple className="transcript-disclosure">
          <AccordionItem value="transcript">
            <AccordionTrigger>Transcript</AccordionTrigger>
            <AccordionContent>
              <section className="transcript-section" aria-label="Transcript">
                <div className="transcript-heading action-row">
                  {speech?.state === "complete" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={speechBusy}
                      onClick={() => void speechAction(false)}
                    >
                      {speech.method === "captions"
                        ? "Transcribe audio"
                        : "Transcribe audio again"}
                    </Button>
                  )}
                  {speech?.text &&
                    [
                      "text",
                      ...(speech.segments.length ? ["srt", "vtt"] : []),
                    ].map((format) => (
                      <Button
                        key={format}
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          const a = document.createElement("a");
                          a.href = `/api/transcriptions/${encodeURIComponent(speech.id)}/export?format=${format}`;
                          a.download = "";
                          a.click();
                        }}
                      >
                        Download{" "}
                        {format === "text" ? "text" : format.toUpperCase()}
                      </Button>
                    ))}
                  {transcript.text && (
                    <CopyButton text={transcript.text} label="transcript" />
                  )}
                </div>
                {transcript.state === "available" && transcript.text ? (
                  <>
                    <div className="transcript-toolbar">
                      <ToggleGroup
                        value={[view]}
                        onValueChange={(values) => {
                          if (values.length) setView(values[0]);
                        }}
                        aria-label="Transcript view"
                      >
                        <ToggleGroupItem value="full">
                          Full text
                        </ToggleGroupItem>
                        <ToggleGroupItem value="timestamps">
                          Timestamps
                        </ToggleGroupItem>
                      </ToggleGroup>
                      <span className="subtle">
                        {transcript.language?.toUpperCase()}
                        {transcript.autogenerated ? " · Auto-generated" : ""}
                      </span>
                    </div>
                    {view === "full" ? (
                      <div className="transcript-text">
                        {transcriptParagraphs(transcript.text).map(
                          (paragraph, index) => (
                            <p key={index}>{paragraph}</p>
                          ),
                        )}
                      </div>
                    ) : transcript.segments.length ? (
                      <ol className="timed-list">
                        {transcript.segments.map((segment, index) => (
                          <li key={index}>
                            <span className="timecode">
                              {timestamp(segment.start)}
                            </span>
                            <span>{segment.text}</span>
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <p className="subtle">No timestamps available.</p>
                    )}
                  </>
                ) : (
                  <p className="subtle">
                    {speechRunning
                      ? "The transcript will appear when ready."
                      : speech?.reason ||
                        transcript.reason ||
                        "No transcript available."}
                  </p>
                )}
              </section>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      }
    </section>
  );
}
function ContextContent({
  item,
  result,
  jobs,
  onJob,
  onResult,
}: {
  item: NonNullable<Extraction["context"]>[number];
  result: Extraction;
  jobs: Record<string, Download>;
  onJob: (job: Download) => void;
  onResult: (value: Extraction) => void;
}) {
  const assets = result.assets.filter((asset) =>
    item.assetIds.includes(asset.id),
  );
  return (
    <article className="context-item">
      <p>
        {item.kind.replaceAll("_", " ")} ·{" "}
        {item.authorName ?? item.author ?? "Unknown author"}
        {item.authorName && item.author ? " (@" + item.author + ")" : ""}
      </p>
      {item.publishedAt && (
        <p className="subtle">{new Date(item.publishedAt).toLocaleString()}</p>
      )}
      <div className="description-text">{item.text}</div>
      {item.description && <p>{item.description}</p>}
      <p className="subtle">
        {[
          ["likes", item.likes],
          ["replies", item.reportedReplyCount],
          ["reposts", item.reposts],
          ["quotes", item.quotes],
          ["views", item.views],
        ]
          .filter(([, v]) => typeof v === "number")
          .map(([label, value]) => String(value) + " " + label)
          .join(" · ")}
      </p>
      <div className="section-actions">
        {item.text && <CopyButton text={item.text} label="context text" />}
        {item.url && (
          <a href={item.url} target="_blank" rel="noreferrer">
            Open source
          </a>
        )}
      </div>
      {assets.length > 0 && (
        <ImageGallery
          assets={assets}
          result={result}
          jobs={jobs}
          onJob={onJob}
        />
      )}
      {assets
        .filter((a) => a.kind === "video" || a.kind === "audio")
        .map((asset, index) => (
          <MediaSpeech
            key={asset.id}
            result={result}
            asset={asset}
            index={index}
            onResult={onResult}
          />
        ))}
      {item.transcript?.text && (
        <details>
          <summary>Post-scoped source transcript</summary>
          <p>{item.transcript.text}</p>
          <CopyButton text={item.transcript.text} label="source transcript" />
        </details>
      )}
    </article>
  );
}

function ContentResult({
  result,
  jobs,
  onJob,
  pending,
  extract,
  onResult,
}: {
  result: Extraction;
  jobs: Record<string, Download>;
  onJob: (job: Download) => void;
  pending: boolean;
  extract: (url: string) => Promise<void>;
  onResult: (value: Extraction) => void;
}) {
  const [embed, setEmbed] = useState(false);
  const [selectedVideo, setSelectedVideo] = useState<string | null>(null);
  const videos = result.assets.filter(
    (asset) => asset.kind === "video" && asset.actions.includes("download"),
  );
  const carouselAssets = result.assets.filter((a) => a.kind !== "thumbnail");
  const initialSlide = Math.max(
    0,
    carouselAssets.findIndex(
      (a) => a.position === result.identity?.selectedIndex,
    ),
  );
  const [activeSlide, setActiveSlide] = useState(initialSlide);
  const activeAsset = carouselAssets[activeSlide];
  const [imagePending, setImagePending] = useState(
    result.platform === "instagram" && activeAsset?.kind === "image",
  );
  const [imageFailed, setImageFailed] = useState(false);
  function chooseSlide(value: string | null) {
    if (value === null) return;
    const index = Number(value);
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index >= carouselAssets.length ||
      index === activeSlide
    )
      return;
    setImagePending(carouselAssets[index].kind === "image");
    setImageFailed(false);
    setActiveSlide(index);
  }
  const video =
    result.platform === "instagram"
      ? activeAsset?.kind === "video"
        ? activeAsset
        : undefined
      : (videos.find((asset) => asset.id === selectedVideo) ?? videos[0]);
  const images = result.assets.filter(
    (asset) => !["video", "audio"].includes(asset.kind),
  );
  const thumbnail = images.find((asset) => asset.actions.includes("preview"));
  const date = publication(result);
  function exportJson() {
    const href = URL.createObjectURL(
      new Blob([JSON.stringify(result, null, 2)], { type: "application/json" }),
    );
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.download = result.platform + "-" + result.objectId + ".json";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  }
  return (
    <section aria-label="Extraction result">
      <Card className="content-result">
        <CardHeader>
          <div className="result-source-row">
            <Button
              variant="link"
              size="sm"
              nativeButton={false}
              role="link"
              render={
                <a
                  href={result.canonicalUrl}
                  target="_blank"
                  rel="noreferrer"
                />
              }
            >
              Open on{" "}
              {result.platform === "threads"
                ? "Threads"
                : result.platform === "instagram"
                  ? "Instagram"
                  : result.platform === "x"
                    ? "X"
                    : result.platform === "tiktok"
                      ? "TikTok"
                      : result.platform === "linkedin"
                        ? "LinkedIn"
                        : result.platform === "substack"
                          ? "Substack"
                          : "YouTube"}
              <ArrowUpRight data-icon="inline-end" />
            </Button>
          </div>
          <CardTitle>
            <h2>
              {result.title ||
                (result.kind === "note" ? "Substack Note" : "Untitled content")}
            </h2>
          </CardTitle>
          <CardDescription>
            <span className="result-meta">
              {result.author.name && <span>{result.author.name}</span>}
              {result.publication &&
                result.publication !== result.author.name && (
                  <span>{result.publication}</span>
                )}
              {result.author.followers != null && (
                <span>{result.author.followers} followers</span>
              )}

              {date && (
                <span title={result.publishedAt || undefined}>{date}</span>
              )}
              {result.duration !== null && (
                <span>{timestamp(result.duration)}</span>
              )}
            </span>
          </CardDescription>
          {result.modifiedAt && (
            <p className="subtle">Updated {result.modifiedAt}</p>
          )}
          {!!result.keywords?.length && (
            <p className="subtle">{result.keywords.join(", ")}</p>
          )}
          <dl className="content-counts">
            {(
              [
                ["views", result.counts.views],
                ["likes", result.counts.likes],
                ["comments", result.counts.comments],
                [
                  result.platform === "substack" ? "restacks" : "reposts",
                  result.counts.reposts,
                ],
                ["quotes", result.counts.quotes],
                ["followers", result.author.followers],
                ["shares", result.counts.shares ?? null],
                ["saves", result.counts.saves ?? null],
              ] as const
            )
              .filter(([, value]) => value !== null && value !== undefined)

              .map(([label, value]) => (
                <div key={label}>
                  <dd>
                    {result.counts.approximate ? "≈ " : ""}
                    {value?.toLocaleString()}
                  </dd>
                  <dt>{label}</dt>
                </div>
              ))}
          </dl>
        </CardHeader>
        <CardContent>
          {result.platform === "tiktok" && (
            <p role="status">
              TikTok integration is incomplete. Video downloads may be
              restricted. Comments and replies are not collected.
            </p>
          )}
          {result.platform === "substack" ? (
            <SubstackContent
              result={result}
              jobs={jobs}
              onJob={onJob}
              onResult={onResult}
            />
          ) : result.platform === "instagram" ? (
            <>
              {carouselAssets.length > 1 && (
                <div className="action-row" aria-label="Carousel navigation">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => chooseSlide(String(activeSlide - 1))}
                    disabled={imagePending || activeSlide === 0}
                  >
                    Previous slide
                  </Button>
                  <Select
                    items={carouselAssets.map((asset, index) => ({
                      value: String(index),
                      label: `Slide ${asset.position ?? index + 1} · ${asset.kind}`,
                    }))}
                    value={String(activeSlide)}
                    onValueChange={chooseSlide}
                    disabled={imagePending}
                  >
                    <SelectTrigger aria-label="Carousel slide">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {carouselAssets.map((asset, index) => (
                          <SelectItem key={asset.id} value={String(index)}>
                            Slide {asset.position ?? index + 1} · {asset.kind}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => chooseSlide(String(activeSlide + 1))}
                    disabled={
                      imagePending || activeSlide === carouselAssets.length - 1
                    }
                  >
                    Next slide
                  </Button>
                </div>
              )}
              {activeAsset && (
                <figure key={activeAsset.id} className="media-figure">
                  <figcaption>
                    Slide {activeAsset.position ?? activeSlide + 1} ·{" "}
                    {activeAsset.kind}
                  </figcaption>
                  {activeAsset.kind === "image" ? (
                    <>
                      {imagePending && (
                        <p className="subtle" role="status">
                          Loading image…
                        </p>
                      )}
                      {imageFailed ? (
                        <p className="subtle" role="status">
                          Image preview unavailable. Retry extraction or
                          download the image.
                        </p>
                      ) : (
                        <img
                          src={assetUrl(activeAsset.id)}
                          alt={
                            activeAsset.alt ||
                            `Slide ${activeAsset.position ?? activeSlide + 1}`
                          }
                          onLoad={() => setImagePending(false)}
                          onError={() => {
                            setImageFailed(true);
                            setImagePending(false);
                          }}
                          style={{
                            width: "100%",
                            height: "auto",
                            maxHeight: "70vh",
                            objectFit: "contain",
                          }}
                        />
                      )}
                    </>
                  ) : jobs[activeAsset.id]?.fileAssetId ? (
                    <video
                      controls
                      preload="metadata"
                      src={assetUrl(jobs[activeAsset.id].fileAssetId!)}
                      style={{ width: "100%", maxHeight: "70vh" }}
                    />
                  ) : (
                    <p className="subtle">
                      Prepare the MP4 to play this video.
                    </p>
                  )}
                  <DownloadControl
                    asset={activeAsset}
                    extractionId={result.id}
                    job={jobs[activeAsset.id]}
                    onJob={onJob}
                  />
                </figure>
              )}
              {result.author.handle && (
                <p>
                  @{result.author.handle}
                  {result.author.followers != null
                    ? ` · ${result.author.followers.toLocaleString()} followers`
                    : ""}
                </p>
              )}
              {result.diagnostics.warnings
                .filter((w) => /Slide|truncat/i.test(w))
                .map((w) => (
                  <p className="subtle" key={w}>
                    {w}
                  </p>
                ))}
            </>
          ) : result.platform === "x" ? (
            <div>
              {result.assets.map((asset, index) => (
                <div key={asset.id} className="primary-media">
                  <p className="subtle">
                    {asset.source?.owner === "related" ? "Related" : "Post"}{" "}
                    {asset.subtype === "animated_gif" ? "GIF" : asset.kind}{" "}
                    {index + 1} · {asset.source?.objectId}
                  </p>
                  {asset.kind === "video" ? (
                    <>
                      {jobs[asset.id]?.fileAssetId ? (
                        <video
                          className="video-player"
                          controls
                          src={assetUrl(jobs[asset.id].fileAssetId!)}
                        />
                      ) : (
                        <p className="subtle">
                          Prepare a download to play this video.
                        </p>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setSelectedVideo(asset.id)}
                      >
                        Inspect transcript for video {index + 1}
                      </Button>
                    </>
                  ) : (
                    <img
                      style={{
                        maxWidth: "100%",
                        maxHeight: 600,
                        objectFit: "contain",
                      }}
                      src={assetUrl(asset.id)}
                      alt={asset.alt ?? "Extracted image"}
                    />
                  )}
                  <DownloadControl
                    asset={asset}
                    extractionId={result.id}
                    job={jobs[asset.id]}
                    onJob={onJob}
                  />
                </div>
              ))}
              {result.relatedItems?.map((item) => (
                <section key={item.id} className="relations">
                  <h3>
                    {item.kind}
                    {item.author ? ` · ${item.author}` : ""}
                  </h3>
                  {item.title && <h4>{item.title}</h4>}
                  <p style={{ whiteSpace: "pre-wrap" }}>
                    {item.text ?? item.reason}
                  </p>
                  {item.text && item.reason && (
                    <p className="subtle">{item.reason}</p>
                  )}
                  {item.text && (
                    <CopyButton text={item.text} label={item.kind + " text"} />
                  )}
                </section>
              ))}
              {result.rich && (
                <Accordion multiple>
                  {(["profile", "poll", "communityNote", "card"] as const)
                    .filter((key) => result.rich?.[key])
                    .map((key) => (
                      <AccordionItem key={key} value={key}>
                        <AccordionTrigger>
                          {key === "communityNote" ? "Community note" : key}
                        </AccordionTrigger>
                        <AccordionContent>
                          <dl>
                            {fields(result.rich![key]).map(([name, value]) => (
                              <div key={name}>
                                <dt>{name}</dt>
                                <dd>{value}</dd>
                              </div>
                            ))}
                          </dl>
                        </AccordionContent>
                      </AccordionItem>
                    ))}
                </Accordion>
              )}
              {result.replies && (
                <p className="subtle">
                  Replies: {result.replies.captured} captured
                  {result.replies.reported !== null
                    ? ` of ${result.replies.reported} reported`
                    : ""}
                  . {result.replies.reason}
                </p>
              )}
            </div>
          ) : (result.platform === "youtube" && result.kind !== "post") ||
            (["linkedin", "tiktok"].includes(result.platform) && video) ? (
            <div className="primary-media">
              {result.platform === "tiktok" ? (
                thumbnail ? (
                  <img
                    style={{
                      width: "100%",
                      height: "auto",
                      maxHeight: "32rem",
                      objectFit: "contain",
                    }}
                    src={assetUrl(thumbnail.id)}
                    alt="TikTok cover — download video to play"
                  />
                ) : null
              ) : result.platform === "youtube" && embed ? (
                <iframe
                  className="video-player"
                  src={
                    "https://www.youtube-nocookie.com/embed/" +
                    encodeURIComponent(result.objectId) +
                    "?origin=" +
                    encodeURIComponent(window.location.origin)
                  }
                  title="YouTube video preview"
                  referrerPolicy="strict-origin-when-cross-origin"
                  allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              ) : result.platform === "youtube" ? (
                <button
                  className="video-poster"
                  type="button"
                  onClick={() => setEmbed(true)}
                  aria-label="Play video"
                >
                  {thumbnail && <img src={assetUrl(thumbnail.id)} alt="" />}
                  <span>
                    <Play aria-hidden="true" />
                    Play video
                  </span>
                </button>
              ) : (
                <div className="video-poster">
                  {thumbnail && <img src={assetUrl(thumbnail.id)} alt="" />}
                  <span>
                    {result.platform === "tiktok"
                      ? "TikTok video"
                      : "LinkedIn video"}
                  </span>
                </div>
              )}
              <div className="media-downloads">
                {video && (
                  <DownloadControl
                    asset={video}
                    extractionId={result.id}
                    job={jobs[video.id]}
                    onJob={onJob}
                  />
                )}
                {thumbnail?.actions.includes("download") && (
                  <DownloadControl
                    label="Download thumbnail"
                    asset={thumbnail}
                    extractionId={result.id}
                    job={jobs[thumbnail.id]}
                    onJob={onJob}
                  />
                )}
              </div>
            </div>
          ) : (
            <ImageGallery
              key={result.id}
              assets={
                result.platform === "tiktok"
                  ? images.filter((asset) => asset.kind === "image")
                  : result.assets.filter(
                      (asset) => asset.source?.owner !== "related",
                    )
              }
              result={result}
              jobs={jobs}
              onJob={onJob}
            />
          )}
          {result.platform === "linkedin" && videos.length > 1 && (
            <div className="section-actions" aria-label="Select video">
              {videos.map((asset, index) => (
                <Button
                  key={asset.id}
                  variant={video?.id === asset.id ? "default" : "outline"}
                  size="sm"
                  onClick={() => {
                    setSelectedVideo(asset.id);
                  }}
                >
                  Video {index + 1}
                </Button>
              ))}
            </div>
          )}
          {result.document && (
            <Accordion>
              <AccordionItem value="document-pages">
                <AccordionTrigger>
                  Document pages ({result.document.capturedPages} of{" "}
                  {result.document.totalPages})
                </AccordionTrigger>
                <AccordionContent>
                  {result.document.truncated && (
                    <p>Some pages are unavailable. {result.document.reason}</p>
                  )}
                  {result.document.pages.map((page) => (
                    <div key={page.position}>
                      <h3>Page {page.position}</h3>
                      {page.text && (
                        <CopyButton
                          text={page.text}
                          label={`page ${page.position} text`}
                        />
                      )}
                      {page.text && (
                        <p className="whitespace-pre-wrap">{page.text}</p>
                      )}
                      {!page.text && (
                        <p className="subtle">
                          {page.textState === "empty"
                            ? "This page contains no public text."
                            : "Page text unavailable."}
                        </p>
                      )}
                    </div>
                  ))}
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          )}
          {result.comments && (
            <Accordion>
              <AccordionItem value="comments">
                <AccordionTrigger>
                  Comments ({result.comments.capturedCount} captured
                  {result.comments.reportedCount !== null
                    ? ` of ${result.comments.reportedCount} reported`
                    : ""}
                  )
                </AccordionTrigger>
                <AccordionContent>
                  <p className="subtle">{result.comments.reason}</p>
                  {result.comments.items.length > 0 && (
                    <CopyButton
                      text={result.comments.items
                        .map(
                          (comment) =>
                            `${comment.author ?? "Unknown author"}: ${comment.text ?? ""}`,
                        )
                        .join("\n\n")}
                      label="comment sample"
                    />
                  )}
                  {result.comments.items.map((comment) => (
                    <div key={comment.id} className="my-4">
                      <p>
                        {comment.author ?? "Unknown author"}
                        {comment.likes !== null
                          ? ` · ${comment.likes} likes`
                          : ""}
                      </p>
                      {comment.publishedAt && (
                        <p className="subtle">{comment.publishedAt}</p>
                      )}
                      <p className="whitespace-pre-wrap">
                        {comment.text ?? "Comment text unavailable."}
                      </p>
                    </div>
                  ))}
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          )}
          <Accordion multiple>
            <AccordionItem value="description">
              <AccordionTrigger>
                {result.kind === "profile"
                  ? "Biography"
                  : result.kind === "post"
                    ? "Post text"
                    : "Description"}
              </AccordionTrigger>
              <AccordionContent>
                {result.description ? (
                  <>
                    <div className="section-actions">
                      <CopyButton
                        text={result.description}
                        label={
                          result.kind === "post" ? "post text" : "description"
                        }
                      />
                    </div>
                    <div className="description-text">{result.description}</div>
                  </>
                ) : (
                  <p className="subtle">No description available.</p>
                )}
              </AccordionContent>
            </AccordionItem>
          </Accordion>
          {result.postTranscript?.text && (
            <details>
              <summary>Post-scoped source transcript</summary>
              <p>{result.postTranscript.text}</p>
              <CopyButton
                text={result.postTranscript.text}
                label="post transcript"
              />
            </details>
          )}
          {result.unassignedTranscript && (
            <details>
              <summary>Unassigned provider transcript</summary>
              <p>{result.unassignedTranscript.reason}</p>
              <p>{result.unassignedTranscript.text}</p>
            </details>
          )}
          {result.conversation && (
            <details className="description-card">
              <summary>
                Public conversation · {result.conversation.state} ·{" "}
                {result.conversation.capturedCount} captured
              </summary>
              <p>
                {result.conversation.reason}{" "}
                {result.conversation.reportedReplyCount !== null &&
                  `Threads reports ${result.conversation.reportedReplyCount} direct replies. `}
                {result.conversation.truncated ? "Snapshot truncated." : ""}
              </p>
              <CopyButton
                text={result.conversation.items
                  .map(
                    (item) =>
                      `${item.author ?? "Unknown author"}: ${item.text ?? ""}`,
                  )
                  .join("\n\n")}
                label="captured conversation"
              />
              {result.conversation.items.map((item) => (
                <ContextContent
                  key={item.id}
                  item={item}
                  result={result}
                  jobs={jobs}
                  onJob={onJob}
                  onResult={onResult}
                />
              ))}
            </details>
          )}
          {!!result.context?.length && (
            <details className="description-card">
              <summary>
                Quotes, reposts and links · {result.context.length}
              </summary>
              {result.context.map((item) => (
                <ContextContent
                  key={item.id}
                  item={item}
                  result={result}
                  jobs={jobs}
                  onJob={onJob}
                  onResult={onResult}
                />
              ))}
            </details>
          )}
          {result.assets
            .filter(
              (asset) =>
                result.platform !== "substack" &&
                (asset.kind === "video" || asset.kind === "audio") &&
                (result.platform === "threads"
                  ? asset.source?.owner !== "related"
                  : asset.id === video?.id),
            )
            .map((asset, index) => (
              <MediaSpeech
                key={asset.id}
                result={result}
                asset={asset}
                index={
                  result.platform === "linkedin" ? videos.indexOf(asset) : index
                }
                onResult={onResult}
              />
            ))}
          <Accordion multiple className="technical-details">
            <AccordionItem value="details">
              <AccordionTrigger>Details</AccordionTrigger>
              <AccordionContent>
                <div className="export-actions">
                  <CopyButton
                    text={JSON.stringify(result, null, 2)}
                    label="JSON"
                  />
                  <Button variant="outline" size="sm" onClick={exportJson}>
                    Download JSON
                  </Button>
                </div>
                {result.platform === "youtube" && result.kind !== "post" && (
                  <ImageGallery
                    assets={images}
                    result={result}
                    jobs={jobs}
                    onJob={onJob}
                  />
                )}
                {video &&
                  jobs[video.id]?.state === "completed" &&
                  jobs[video.id].fileAssetId && (
                    <div className="local-video">
                      <h3>Downloaded video</h3>
                      <video
                        className="video-player"
                        controls
                        preload="metadata"
                        src={assetUrl(jobs[video.id].fileAssetId!)}
                      >
                        <track kind="captions" />
                      </video>
                    </div>
                  )}
                <Accordion multiple>
                  <AccordionItem value="chapters">
                    <AccordionTrigger>Chapters</AccordionTrigger>
                    <AccordionContent>
                      {result.chapters.length ? (
                        <ol className="timed-list">
                          {result.chapters.map((chapter, index) => (
                            <li key={index}>
                              <span className="timecode">
                                {timestamp(chapter.start)}
                              </span>
                              <span>{chapter.title}</span>
                            </li>
                          ))}
                        </ol>
                      ) : (
                        <p className="subtle">No chapters available.</p>
                      )}
                    </AccordionContent>
                  </AccordionItem>
                  <AccordionItem value="fields">
                    <AccordionTrigger>All extracted fields</AccordionTrigger>
                    <AccordionContent>
                      <Table className="field-table">
                        <TableHeader>
                          <TableRow>
                            <TableHead>Field</TableHead>
                            <TableHead>Value</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {fields(result).map(([key, value]) => (
                            <TableRow key={key}>
                              <TableCell>{key}</TableCell>
                              <TableCell>{value}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </AccordionContent>
                  </AccordionItem>
                  {result.providerData && (
                    <AccordionItem value="provider">
                      <AccordionTrigger>Provider JSON</AccordionTrigger>
                      <AccordionContent>
                        <pre className="json-data">
                          {JSON.stringify(result.providerData, null, 2)}
                        </pre>
                      </AccordionContent>
                    </AccordionItem>
                  )}
                  {(result.diagnostics.warnings.length > 0 ||
                    result.diagnostics.partialFailures.length > 0) && (
                    <AccordionItem value="diagnostics">
                      <AccordionTrigger>
                        Extraction diagnostics
                      </AccordionTrigger>
                      <AccordionContent>
                        <ul className="subtle">
                          {[
                            ...result.diagnostics.warnings,
                            ...result.diagnostics.partialFailures,
                          ].map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </AccordionContent>
                    </AccordionItem>
                  )}
                </Accordion>
                {result.relations.length > 0 && (
                  <div className="relations">
                    <h3>Referenced links</h3>
                    {result.relations.map((relation, index) => (
                      <div key={index}>
                        <p>{relation.title || relation.url}</p>
                        {relation.kind === "linked_page" ? (
                          <a
                            href={relation.url}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Open linked page
                          </a>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={pending}
                            onClick={() => void extract(relation.url)}
                          >
                            Extract video
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </CardContent>
      </Card>
    </section>
  );
}
export function App() {
  const [deployment, setDeployment] = useState<PreviewMetadata | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/deployment", { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((value) => {
        const parsed = previewMetadataSchema.safeParse(value);
        if (parsed.success) setDeployment(parsed.data);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    document.documentElement.dataset.theme === "dark" ? "dark" : "light",
  );
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.classList.toggle("dark", theme === "dark");
    try {
      localStorage.setItem("media-extractor-theme", theme);
    } catch {
      /* The toggle still works without persistent storage. */
    }
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute(
        "content",
        getComputedStyle(root).getPropertyValue("--color-paper").trim(),
      );
  }, [theme]);
  const [url, setUrl] = useState("");
  const [debug, setDebug] = useState(false);
  const [pending, setPending] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Extraction | null>(null);
  const [jobs, setJobs] = useState<Record<string, Download>>({});
  const [pollError, setPollError] = useState<string | null>(null);
  const speechKey =
    result?.mediaTranscripts
      ?.filter((t) => ["queued", "running"].includes(t.state))
      .map((t) => t.id)
      .join(",") ?? "";
  const [speechPollError, setSpeechPollError] = useState<string | null>(null);
  useEffect(() => {
    if (!speechKey || !result) return;
    let alive = true;
    let polling = false;
    const id = result.id;
    const timer = setInterval(() => {
      if (polling) return;
      polling = true;
      void api(
        `/api/extractions/${encodeURIComponent(id)}${result.platform === "substack" ? "?detail=full" : ""}`,
      )
        .then((value) => {
          const next = extractionSchema.parse(value);
          if (alive) {
            setResult((current) => (current?.id === id ? next : current));
            setSpeechPollError(null);
          }
        })
        .catch((error) => {
          if (alive) setSpeechPollError(message(error));
        })
        .finally(() => {
          polling = false;
        });
    }, 1000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [speechKey, result?.id]);
  const savedJobs = useRef(new Set<string>());
  const activeKey = Object.values(jobs)
    .filter((job) => ["queued", "running"].includes(job.state))
    .map((job) => job.id)
    .join(",");
  useEffect(() => {
    if (!activeKey) return;
    let alive = true;
    const interval = setInterval(() => {
      void Promise.all(
        activeKey.split(",").map(async (id) => {
          try {
            return downloadSchema.parse(
              await api("/api/downloads/" + encodeURIComponent(id)),
            );
          } catch (err) {
            const job = Object.values(jobs).find((item) => item.id === id);
            if (
              job &&
              err instanceof ApiError &&
              [404, 410].includes(err.status)
            )
              return {
                ...job,
                state: "failed" as const,
                error: "Download expired. Extract the link again.",
              };
            throw err;
          }
        }),
      )
        .then((updates) => {
          if (!alive) return;
          setJobs((previous) => ({
            ...previous,
            ...Object.fromEntries(updates.map((job) => [job.assetId, job])),
          }));
          setPollError(null);
        })
        .catch((err) => {
          if (alive) setPollError(message(err));
        });
    }, 1000);
    return () => {
      alive = false;
      clearInterval(interval);
    };
  }, [activeKey]);
  useEffect(() => {
    for (const job of Object.values(jobs)) {
      if (
        job.state === "completed" &&
        job.fileAssetId &&
        !savedJobs.current.has(job.id)
      ) {
        savedJobs.current.add(job.id);
        saveFile(job.fileAssetId);
      }
    }
  }, [jobs]);
  function onJob(job: Download) {
    setJobs((previous) => ({ ...previous, [job.assetId]: job }));
  }
  async function extract(target = url) {
    setInvalid(false);
    setError(null);
    setSpeechPollError(null);
    if (!validUrl(target.trim())) {
      setInvalid(true);
      return;
    }
    setUrl(target);
    setPending(true);
    try {
      setResult(
        extractionSchema.parse(
          await api("/api/extractions", {
            url: target.trim(),
            debug,
            ...([
              "youtube.com",
              "www.youtube.com",
              "m.youtube.com",
              "youtu.be",
            ].includes(new URL(target.trim()).hostname)
              ? {}
              : { detail: "full" }),
          }),
        ),
      );
    } catch (err) {
      setError(message(err));
    } finally {
      setPending(false);
    }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    void extract();
  }
  return (
    <div className="app-shell minimal-workspace">
      <main>
        <header className="workspace-header">
          <h1>Media Extractor Tool</h1>
          <Button
            variant="ghost"
            size="icon"
            aria-label={
              theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
            title={
              theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          >
            {theme === "dark" ? <Sun /> : <Moon />}
          </Button>
        </header>
        {deployment && (
          <div
            className="flex flex-wrap items-center gap-2 pb-4"
            role="group"
            aria-label="Preview revision"
          >
            <Badge variant="secondary">{deployment.label} preview</Badge>
            <a
              className="text-sm underline underline-offset-4"
              href={deployment.prUrl}
              target="_blank"
              rel="noreferrer"
            >
              PR #{deployment.pr}
            </a>
            <code className="text-sm text-muted-foreground">
              {deployment.sha.slice(0, 8)}
            </code>
          </div>
        )}
        <form onSubmit={submit} noValidate>
          <FieldGroup>
            <Field
              data-invalid={invalid || undefined}
              data-disabled={pending || undefined}
            >
              <FieldLabel className="sr-only" htmlFor="youtube-url">
                Media URL
              </FieldLabel>
              <div className="url-row">
                <Input
                  id="youtube-url"
                  type="url"
                  autoComplete="url"
                  placeholder="Paste a public media link"

                  value={url}
                  onChange={(event) => {
                    setUrl(event.target.value);
                    setInvalid(false);
                  }}
                  aria-invalid={invalid || undefined}
                  aria-describedby={invalid ? "url-error" : undefined}
                  disabled={pending}
                  required
                />
                <Button type="submit" size="lg" disabled={pending}>
                  {pending && <Spinner data-icon="inline-start" />}
                  {pending ? "Extracting…" : "Extract"}
                </Button>
              </div>
              {invalid && (
                <FieldError id="url-error">
                  Enter a supported HTTPS media link.
                </FieldError>
              )}
            </Field>
          </FieldGroup>
          <Accordion className="request-options">
            <AccordionItem value="options">
              <AccordionTrigger headingLevel={2}>Options</AccordionTrigger>
              <AccordionContent>
                <SpeechSettings />
                <Field
                  orientation="horizontal"
                  data-disabled={pending || undefined}
                >
                  <Checkbox
                    id="include-provider"
                    checked={debug}
                    onCheckedChange={(checked) => setDebug(checked === true)}
                    disabled={pending}
                  />
                  <FieldLabel htmlFor="include-provider">
                    Include sanitized provider JSON
                  </FieldLabel>
                </Field>
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </form>
        {error && (
          <Alert variant="destructive">
            <AlertTitle>Extraction failed</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {speechPollError && (
          <p role="alert" className="copy-error">
            Speech status unavailable: {speechPollError}
          </p>
        )}
        {pollError && (
          <Alert variant="destructive">
            <AlertTitle>Download status unavailable</AlertTitle>
            <AlertDescription>{pollError}</AlertDescription>
          </Alert>
        )}
        <span className="sr-only" aria-live="polite">
          {pending
            ? "Extracting…"
            : result && !error
              ? "Extraction complete."
              : ""}
        </span>
        {pending && !result && (
          <div className="loading-results" aria-label="Loading extraction">
            <Skeleton className="h-8 w-3/4" />
            <Skeleton className="h-48 w-full" />
          </div>
        )}
        {result && (
          <ContentResult
            key={result.id}
            result={result}
            jobs={jobs}
            onJob={onJob}
            pending={pending}
            extract={extract}
            onResult={(value) =>
              setResult((current) =>
                current?.id === value.id ? value : current,
              )
            }
          />
        )}
      </main>
    </div>
  );
}

function SubstackContent({
  result,
  jobs,
  onJob,
  onResult,
}: {
  result: Extraction;
  jobs: Record<string, Download>;
  onJob: (job: Download) => void;
  onResult: (result: Extraction) => void;
}) {
  const [comments, setComments] = useState<{
    items: { id: string; body: string; author: string | null }[];
    reason: string;
    nextStart: number | null;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function load() {
    try {
      const next = (await api(
        "/api/extractions/" +
          result.id +
          "/comments?start=" +
          (comments?.nextStart ?? 0),
      )) as NonNullable<typeof comments>;
      setComments({
        ...next,
        items: [...(comments?.items ?? []), ...next.items],
      });
      setError(null);
    } catch (e) {
      setError(message(e));
    }
  }
  const orderedImages = result.assets.filter((a) =>
    ["image", "thumbnail"].includes(a.kind),
  );
  const groups: Asset[][] = [];
  for (const asset of result.assets.filter((a) =>
    ["image", "thumbnail", "audio", "video"].includes(a.kind),
  )) {
    const last = groups.at(-1);
    if (
      ["image", "thumbnail"].includes(asset.kind) &&
      last &&
      last.every((a) => ["image", "thumbnail"].includes(a.kind))
    )
      last.push(asset);
    else groups.push([asset]);
  }
  const notices = [
    ...new Set(
      [result.features?.text, result.features?.media, result.features?.links]
        .map((feature) =>
          feature && feature.state !== "available" ? feature.reason : null,
        )
        .filter(
          (reason): reason is string =>
            typeof reason === "string" && reason.length > 0,
        ),
    ),
  ];
  return (
    <div>
      {notices.map((notice) => (
        <p className="subtle" role="status" key={notice}>
          {notice}
        </p>
      ))}
      {result.subtitle && <p>{result.subtitle}</p>}
      {groups.map((group) => {
        const asset = group[0];
        if (["image", "thumbnail"].includes(asset.kind))
          return (
            <ImageGallery
              key={asset.id}
              assets={group}
              startIndex={orderedImages.findIndex(
                (image) => image.id === asset.id,
              )}
              result={result}
              jobs={jobs}
              onJob={onJob}
            />
          );
        const job = jobs[asset.id],
          transcript = result.mediaTranscripts?.find(
            (t) => t.assetId === asset.id,
          );
        return (
          <div key={asset.id}>
            <p>
              {asset.kind === "audio" ? "Podcast audio" : "Video"}
              {asset.duration != null
                ? " · " + Math.round(asset.duration) + "s"
                : ""}
            </p>
            {asset.actions.includes("download") ? (
              <DownloadControl
                asset={asset}
                sourceQualityOnly={true}
                sourceQualityHint="Best available public MP4 within the download limit."
                extractionId={result.id}
                job={job}
                onJob={onJob}
              />
            ) : (
              <p className="subtle">Public download source unavailable</p>
            )}
            {job?.fileAssetId &&
              (asset.kind === "audio" ? (
                <audio
                  controls
                  style={{ maxWidth: "100%" }}
                  src={assetUrl(job.fileAssetId)}
                />
              ) : (
                <video
                  controls
                  style={{ maxWidth: "100%" }}
                  src={assetUrl(job.fileAssetId)}
                />
              ))}
            <p className="subtle">
              Transcript: {transcript?.state ?? "unavailable"}{" "}
              {transcript?.reason}
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                void (async () => {
                  try {
                    if (
                      transcript &&
                      ["queued", "running"].includes(transcript.state)
                    )
                      await api(
                        "/api/transcriptions/" + transcript.id + "/cancel",
                        {},
                      );
                    else
                      await api("/api/transcriptions", {
                        extractionId: result.id,
                        assetId: asset.id,
                        fresh: true,
                      });
                    onResult(
                      extractionSchema.parse(
                        await api(
                          "/api/extractions/" + result.id + "?detail=full",
                        ),
                      ),
                    );
                  } catch (e) {
                    setError(message(e));
                  }
                })()
              }
            >
              {transcript && ["queued", "running"].includes(transcript.state)
                ? "Cancel transcription"
                : "Retry speech with configured provider"}
            </Button>
            {transcript?.text && (
              <div>
                {[
                  "text",
                  ...(transcript.segments.length ? ["srt", "vtt"] : []),
                ].map((format) => (
                  <a
                    key={format}
                    href={
                      "/api/transcriptions/" +
                      transcript.id +
                      "/export?format=" +
                      format
                    }
                  >
                    Download {format.toUpperCase()}{" "}
                  </a>
                ))}
              </div>
            )}
            {transcript?.text && (
              <details>
                <summary>Transcript</summary>
                <CopyButton text={transcript.text} label="transcript" />
                <p className="description-text">{transcript.text}</p>
              </details>
            )}
          </div>
        );
      })}
      {result.assets
        .filter((a) => a.kind === "document")
        .map((asset) => (
          <div key={asset.id}>
            <p>{asset.alt}</p>
            <DownloadControl
              asset={asset}
              extractionId={result.id}
              job={jobs[asset.id]}
              onJob={onJob}
            />
          </div>
        ))}
      {result.links && result.links.length > 0 && (
        <details>
          <summary>Links and citations ({result.links.length})</summary>
          {result.links.map((link, i) => (
            <p key={i}>
              <a href={link.url} target="_blank" rel="noreferrer">
                {link.title ?? link.url}
              </a>
            </p>
          ))}
        </details>
      )}
      <details>
        <summary>Public comments</summary>
        <Button
          variant="outline"
          onClick={() => void load()}
          disabled={comments !== null && comments.nextStart === null}
        >
          {comments ? "Load more" : "Load comments"}
        </Button>
        {error && <p role="alert">{error}</p>}
        {comments && <p className="subtle">{comments.reason}</p>}
        {comments?.items.map((c) => (
          <blockquote key={c.id}>
            <strong>{c.author}</strong>
            <p>{c.body}</p>
          </blockquote>
        ))}
      </details>
    </div>
  );
}
