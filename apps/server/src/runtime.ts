import { readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { previewMetadataSchema } from "@extractor/contracts";
import { validateCloudflareAccess } from "./cloudflare-access";
export function validateResourceOrigin(value: string) {
  const invalid = () =>
    new Error("PREVIEW_PUBLIC_HOST must define a valid HTTPS resource origin.");
  try {
    const url = new URL(value);
    const host = url.hostname;
    if (
      value !== url.origin ||
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(
        host,
      ) ||
      /(?:^|\.)(?:localhost|local|internal|localdomain)$/.test(host) ||
      host.endsWith(".home.arpa")
    )
      throw invalid();
    return url.origin;
  } catch {
    throw invalid();
  }
}

function previewResourceOrigin(value: string) {
  const supplied = value.startsWith("https://") ? value : `https://${value}`;
  let url: URL;
  try {
    url = new URL(supplied);
  } catch {
    throw new Error(
      "PREVIEW_PUBLIC_HOST must be a public HTTPS host or origin.",
    );
  }
  const host = url.hostname;
  if (
    value
      .replace(/^https:\/\//, "")
      .split("/")[0]
      .includes(":") ||
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(
      host,
    ) ||
    !/\.[a-z]{2,}$/i.test(host) ||
    /(?:^|\.)(?:localhost|local|internal)$/.test(host) ||
    /^\d+(?:\.\d+){3}$/.test(host)
  )
    throw new Error(
      "PREVIEW_PUBLIC_HOST must be a public HTTPS host or origin.",
    );
  return url.origin;
}

export function runtimeConfig(env: NodeJS.ProcessEnv, root: string) {
  if (
    env.EXTRACTOR_AUTH_MODE !== undefined &&
    env.EXTRACTOR_AUTH_MODE !== "cloudflare"
  )
    throw new Error("EXTRACTOR_AUTH_MODE must be cloudflare when provided.");
  const production = env.EXTRACTOR_AUTH_MODE === "cloudflare";
  if (
    !production &&
    [
      env.EXTRACTOR_ACCESS_ISSUER,
      env.EXTRACTOR_ACCESS_AUDIENCE,
      env.EXTRACTOR_ACCESS_OWNER_EMAIL,
    ].some((value) => value !== undefined)
  )
    throw new Error(
      "Cloudflare settings require EXTRACTOR_AUTH_MODE=cloudflare.",
    );
  if (
    production &&
    (env.NODE_ENV !== "production" ||
      [
        env.EXTRACTOR_TOKEN_FILE,
        env.EXTRACTOR_EXPIRES_AT,
        env.PREVIEW_PUBLIC_HOST,
        env.EXTRACTOR_PR,
        env.EXTRACTOR_PR_URL,
        env.EXTRACTOR_DEV_UI_ORIGIN,
      ].some((value) => value !== undefined))
  )
    throw new Error(
      "Cloudflare production mode requires NODE_ENV=production without preview or development settings.",
    );
  const host = env.EXTRACTOR_HOST ?? "127.0.0.1";
  if (!["127.0.0.1", "0.0.0.0"].includes(host))
    throw new Error("EXTRACTOR_HOST must be 127.0.0.1 or 0.0.0.0.");
  const port = Number(env.EXTRACTOR_PORT ?? 4310);
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw new Error("EXTRACTOR_PORT must be between 1024 and 65535.");
  const dataDir = env.EXTRACTOR_DATA_DIR ?? resolve(root, "data/artifacts");
  if (!isAbsolute(dataDir))
    throw new Error("EXTRACTOR_DATA_DIR must be absolute.");
  const maxArtifactBytes = Number(
    env.EXTRACTOR_MAX_ARTIFACT_BYTES ?? 2 * 1024 ** 3,
  );
  if (
    !Number.isSafeInteger(maxArtifactBytes) ||
    maxArtifactBytes < 64 * 1024 ** 2 ||
    maxArtifactBytes > 2 * 1024 ** 3
  )
    throw new Error(
      "EXTRACTOR_MAX_ARTIFACT_BYTES must be between 64 MiB and 2 GiB.",
    );
  const maxDownloadBytes = Number(
    env.EXTRACTOR_MAX_DOWNLOAD_BYTES ?? 512 * 1024 ** 2,
  );
  if (
    !Number.isSafeInteger(maxDownloadBytes) ||
    maxDownloadBytes < 1 ||
    maxDownloadBytes > 512 * 1024 ** 2 ||
    2 * maxDownloadBytes > maxArtifactBytes
  )
    throw new Error(
      "EXTRACTOR_MAX_DOWNLOAD_BYTES must be between 1 byte and 512 MiB, with twice that space within EXTRACTOR_MAX_ARTIFACT_BYTES.",
    );
  let publicOrigin: string | undefined;
  if (env.EXTRACTOR_PUBLIC_ORIGIN) {
    const url = new URL(env.EXTRACTOR_PUBLIC_ORIGIN);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      url.pathname !== "/" ||
      url.search ||
      url.hash ||
      !/^[a-z0-9][a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname)
    )
      throw new Error("EXTRACTOR_PUBLIC_ORIGIN must be an HTTPS origin.");
    publicOrigin = url.origin;
  }
  const resourceOrigin =
    env.PREVIEW_PUBLIC_HOST !== undefined
      ? previewResourceOrigin(env.PREVIEW_PUBLIC_HOST)
      : undefined;
  const token = env.EXTRACTOR_TOKEN_FILE
    ? readFileSync(env.EXTRACTOR_TOKEN_FILE, "utf8").trim()
    : undefined;
  if (token !== undefined && !/^[a-zA-Z0-9_-]{43,128}$/.test(token))
    throw new Error(
      "The access token must contain 43-128 URL-safe characters.",
    );
  const expiresAt = env.EXTRACTOR_EXPIRES_AT
    ? Date.parse(env.EXTRACTOR_EXPIRES_AT)
    : undefined;
  if (
    expiresAt !== undefined &&
    (!Number.isFinite(expiresAt) ||
      expiresAt <= Date.now() ||
      expiresAt > Date.now() + 7 * 86400_000)
  )
    throw new Error("Preview expiry must be in the next seven days.");
  const cloudflare = production
    ? validateCloudflareAccess({
        publicOrigin: publicOrigin ?? "",
        issuer: env.EXTRACTOR_ACCESS_ISSUER ?? "",
        audience: env.EXTRACTOR_ACCESS_AUDIENCE ?? "",
        ownerEmail: env.EXTRACTOR_ACCESS_OWNER_EMAIL ?? "",
        egressProxy: env.EXTRACTOR_EGRESS_PROXY ?? "",
      })
    : undefined;
  if (production && (host !== "127.0.0.1" || !env.EXTRACTOR_DATA_DIR))
    throw new Error(
      "Production requires a loopback listener and explicit absolute data directory.",
    );
  if (!production && (publicOrigin || host === "0.0.0.0")) {
    if (!publicOrigin || !token || !expiresAt || !env.EXTRACTOR_EGRESS_PROXY)
      throw new Error(
        "Remote operation requires public origin, token file, expiry and isolated egress proxy.",
      );
  }
  const sha = env.EXTRACTOR_REVISION;
  const platform = env.EXTRACTOR_PREVIEW_PLATFORM ?? "YouTube";
  if (!/^[A-Za-z][A-Za-z0-9 &-]{0,39}$/.test(platform))
    throw new Error("Preview platform must be a short display label.");
  const pr = Number(env.EXTRACTOR_PR);
  const label =
    env.EXTRACTOR_PREVIEW_LABEL ??
    env.EXTRACTOR_PREVIEW_PLATFORM ??
    "Media Extractor";
  if (
    sha &&
    (!/^[a-f0-9]{40}$/.test(sha) ||
      (!production && (!Number.isSafeInteger(pr) || pr < 1)))
  )
    throw new Error(
      "Preview revision requires a full SHA and positive PR number.",
    );
  if (production && !sha)
    throw new Error("Production requires a full EXTRACTOR_REVISION SHA.");
  const metadata =
    !production && sha && env.EXTRACTOR_PR_URL
      ? previewMetadataSchema.parse({
          label,
          pr,
          prUrl: env.EXTRACTOR_PR_URL,
          sha,
          expiresAt: env.EXTRACTOR_EXPIRES_AT,
        })
      : undefined;
  if (env.EXTRACTOR_PR_URL && !sha)
    throw new Error("Preview URL requires a revision.");
  return {
    host,
    port,
    dataDir,
    maxArtifactBytes,
    maxDownloadBytes,
    publicOrigin,
    resourceOrigin,
    access: token ? { token, expiresAt } : undefined,
    ...(cloudflare ? { cloudflareAccess: cloudflare } : {}),
    deployment:
      sha && !production
        ? {
            platform,
            pr,
            sha,
            expiresAt: env.EXTRACTOR_EXPIRES_AT,
            ...metadata,
          }
        : undefined,
  };
}
