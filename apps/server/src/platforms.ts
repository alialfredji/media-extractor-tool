import type { Asset, Extraction } from "@extractor/contracts";
import {
  identifyInstagramUrl,
  extractInstagram,
  fetchInstagramImage,
  downloadInstagramVideo,
  checkInstagramDependencies,
  acquireInstagramAudio,
  refreshInstagramImage,
} from "@extractor/instagram";
import {
  extractYoutube,
  identifyYouTubeUrl,
  safeImageFetch,
  downloadVideo,
  checkDependencies,
  acquireAudio,
} from "@extractor/youtube";

/** Platform implementations own URL validation and all provider network access. */
export interface PlatformAdapter {
  id: string;
  identify: (url: string) => { canonicalUrl: string };
  extract: (
    input: Parameters<typeof extractYoutube>[0],
    options: Parameters<typeof extractYoutube>[1],
  ) => Promise<Extraction>;
  image: typeof safeImageFetch;
  refreshImage?: (input: {
    url: string;
    asset: Asset;
    signal?: AbortSignal;
  }) => Promise<string>;
  video: (
    input: Parameters<typeof downloadVideo>[0] & { asset: Asset },
  ) => ReturnType<typeof downloadVideo>;
  check: typeof checkDependencies;
  audio?: (
    input: Parameters<typeof acquireAudio>[0] & { asset: Asset },
  ) => ReturnType<typeof acquireAudio>;
}
export const youtubeAdapter: PlatformAdapter = {
  id: "youtube",
  identify: identifyYouTubeUrl,
  extract: extractYoutube,
  image: safeImageFetch,
  video: downloadVideo,
  check: checkDependencies,
  audio: acquireAudio,
};
export const instagramAdapter: PlatformAdapter = {
  id: "instagram",
  identify: identifyInstagramUrl,
  extract: extractInstagram,
  image: fetchInstagramImage,
  refreshImage: refreshInstagramImage,
  video: downloadInstagramVideo,
  check: checkInstagramDependencies,
  audio: acquireInstagramAudio,
};
export const platformAdapters: readonly PlatformAdapter[] = [
  youtubeAdapter,
  instagramAdapter,
];
export function resolvePlatform(url: string, adapters = platformAdapters) {
  for (const adapter of adapters) {
    try {
      return { adapter, identity: adapter.identify(url) };
    } catch {
      /* Try next supported platform. */
    }
  }
  throw new Error("Unsupported platform URL");
}
