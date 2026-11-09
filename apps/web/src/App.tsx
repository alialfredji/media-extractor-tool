import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  extractionSchema,
  downloadSchema,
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
  const response = await fetch(
    path,
    body === undefined
      ? undefined
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const data: unknown = await response.json();
  if (!response.ok) {
    const failure = data as {
      error?: string | { message?: string };
      message?: string;
    };
    throw new ApiError(
      typeof failure.error === "string"
        ? failure.error
        : failure.error?.message ||
            failure.message ||
            "Request failed. Try again.",
      response.status,
    );
  }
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
      ["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"].includes(
        u.hostname,
      )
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
}: {
  asset: Asset;
  extractionId: string;
  job?: Download;
  onJob: (job: Download) => void;
  label?: string;
}) {
  const [quality, setQuality] = useState<Quality>("720p");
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
        {video && (
          <Select
            items={qualities}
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
                {qualities.map((item) => (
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
      {video && !running && (
        <p className="quality-hint">Up to the selected resolution.</p>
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
}: {
  assets: Asset[];
  result: Extraction;
  jobs: Record<string, Download>;
  onJob: (job: Download) => void;
}) {
  const [preview, setPreview] = useState<Asset | null>(null);
  return (
    <>
      <div className="image-grid">
        {assets.map((asset, index) => (
          <figure key={asset.id} className="media-figure">
            <button
              type="button"
              className="image-trigger"
              disabled={!asset.actions.includes("preview")}
              onClick={() => setPreview(asset)}
              aria-label={"Preview " + asset.kind + " " + (index + 1)}
            >
              <img
                src={assetUrl(asset.id)}
                alt={asset.alt || "Image " + (index + 1)}
                loading="lazy"
                onError={(event) => {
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
                {asset.kind === "thumbnail"
                  ? "Thumbnail"
                  : "Image " + (index + 1)}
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
          </figure>
        ))}
      </div>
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
function ContentResult({
  result,
  jobs,
  onJob,
  pending,
  extract,
}: {
  result: Extraction;
  jobs: Record<string, Download>;
  onJob: (job: Download) => void;
  pending: boolean;
  extract: (url: string) => Promise<void>;
}) {
  const [embed, setEmbed] = useState(false);
  const [view, setView] = useState("full");
  const video = result.assets.find(
    (asset) => asset.kind === "video" && asset.actions.includes("download"),
  );
  const images = result.assets.filter((asset) => asset.kind !== "video");
  const thumbnail = images.find((asset) => asset.actions.includes("preview"));
  const date = publication(result);
  function exportJson() {
    const href = URL.createObjectURL(
      new Blob([JSON.stringify(result, null, 2)], { type: "application/json" }),
    );
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.download = "youtube-" + result.objectId + ".json";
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
              Open on YouTube
              <ArrowUpRight data-icon="inline-end" />
            </Button>
          </div>
          <CardTitle>
            <h2>{result.title || "Untitled YouTube content"}</h2>
          </CardTitle>
          <CardDescription>
            <span className="result-meta">
              {result.author.name && <span>{result.author.name}</span>}
              {date && (
                <span title={result.publishedAt || undefined}>{date}</span>
              )}
              {result.duration !== null && (
                <span>{timestamp(result.duration)}</span>
              )}
            </span>
          </CardDescription>
          <dl className="content-counts">
            {(
              [
                ["views", result.counts.views],
                ["likes", result.counts.likes],
                ["comments", result.counts.comments],
              ] as const
            )
              .filter(([, value]) => value !== null)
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
          {result.kind !== "post" ? (
            <div className="primary-media">
              {embed ? (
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
              ) : (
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
              assets={images}
              result={result}
              jobs={jobs}
              onJob={onJob}
            />
          )}
          <Accordion multiple>
            <AccordionItem value="description">
              <AccordionTrigger>
                {result.kind === "post" ? "Post text" : "Description"}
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
          {result.transcript.state !== "not_applicable" && (
            <Accordion multiple className="transcript-disclosure">
              <AccordionItem value="transcript">
                <AccordionTrigger>Transcript</AccordionTrigger>
                <AccordionContent>
                  <section
                    className="transcript-section"
                    aria-label="Transcript"
                  >
                    <div className="transcript-heading">
                      {result.transcript.text && (
                        <CopyButton
                          text={result.transcript.text}
                          label="transcript"
                        />
                      )}
                    </div>
                    {result.transcript.state === "available" &&
                    result.transcript.text ? (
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
                            {result.transcript.language?.toUpperCase()}
                            {result.transcript.autogenerated
                              ? " · Auto-generated"
                              : ""}
                          </span>
                        </div>
                        {view === "full" ? (
                          <div className="transcript-text">
                            {transcriptParagraphs(result.transcript.text).map(
                              (paragraph, index) => (
                                <p key={index}>{paragraph}</p>
                              ),
                            )}
                          </div>
                        ) : result.transcript.segments.length ? (
                          <ol className="timed-list">
                            {result.transcript.segments.map(
                              (segment, index) => (
                                <li key={index}>
                                  <span className="timecode">
                                    {timestamp(segment.start)}
                                  </span>
                                  <span>{segment.text}</span>
                                </li>
                              ),
                            )}
                          </ol>
                        ) : (
                          <p className="subtle">No timestamps available.</p>
                        )}
                      </>
                    ) : (
                      <p className="subtle">
                        {result.transcript.reason || "No transcript available."}
                      </p>
                    )}
                  </section>
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          )}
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
                {result.kind !== "post" && (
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
                    <h3>Referenced videos</h3>
                    {result.relations.map((relation, index) => (
                      <div key={index}>
                        <p>{relation.title || relation.url}</p>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={pending}
                          onClick={() => void extract(relation.url)}
                        >
                          Extract video
                        </Button>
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
  const [deployment, setDeployment] = useState<{
    platform: string;
    pr: number;
    sha: string;
  } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/deployment", { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((value) => {
        if (
          value &&
          value.platform === "YouTube" &&
          Number.isSafeInteger(value.pr) &&
          /^[a-f0-9]{40}$/.test(value.sha)
        )
          setDeployment(value);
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
    if (!validUrl(target.trim())) {
      setInvalid(true);
      return;
    }
    setUrl(target);
    setPending(true);
    try {
      setResult(
        extractionSchema.parse(
          await api("/api/extractions", { url: target.trim(), debug }),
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
            <Badge variant="secondary">{deployment.platform} preview</Badge>
            <a
              className="text-sm underline underline-offset-4"
              href={`https://github.com/alialfredji/media-extractor-tool/pull/${deployment.pr}`}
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
                  placeholder="Paste a media link (YouTube supported)"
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
                  Enter an HTTPS YouTube link.
                </FieldError>
              )}
            </Field>
          </FieldGroup>
          <Accordion className="request-options">
            <AccordionItem value="options">
              <AccordionTrigger headingLevel={2}>Options</AccordionTrigger>
              <AccordionContent>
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
          />
        )}
      </main>
    </div>
  );
}
