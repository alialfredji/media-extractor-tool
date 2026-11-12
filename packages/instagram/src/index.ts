/** Accept only public post and Reel object paths; no network request occurs here. */
export function identifyInstagramUrl(value: string): {
  objectId: string;
  kind: "post" | "reel";
  canonicalUrl: string;
} {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Invalid Instagram URL");
  }
  if (
    url.protocol !== "https:" ||
    !["instagram.com", "www.instagram.com"].includes(url.hostname) ||
    url.port ||
    url.username ||
    url.password
  ) {
    throw new Error("Unsupported Instagram URL");
  }
  const match = /^\/(p|reel)\/([A-Za-z0-9_-]{2,64})\/?$/.exec(url.pathname);
  if (!match) throw new Error("Unsupported Instagram object URL");
  const [, pathKind, objectId] = match;
  return {
    objectId,
    kind: pathKind === "p" ? "post" : "reel",
    canonicalUrl: `https://www.instagram.com/${pathKind}/${objectId}/`,
  };
}
export {
  extractInstagram,
  fetchInstagramImage,
  downloadInstagramVideo,
  checkInstagramDependencies,
  acquireInstagramAudio,
  refreshInstagramImage,
} from "./adapter";
