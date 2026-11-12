import type { Asset, Extraction } from "@extractor/contracts";
import {
  extractYoutube,
  identifyYouTubeUrl,
  safeImageFetch,
  downloadVideo,
  checkDependencies,
  acquireAudio,
} from "@extractor/youtube";
import {
  identifySubstackUrl,
  extractSubstack,
  safeSubstackImageFetch,
  downloadSubstackAudio,
  downloadSubstackVideo,
  acquireSubstackAudio,
  checkSubstackDependencies,
} from "@extractor/substack";

/** Platform implementations own URL validation and all provider network access. */
export interface PlatformAdapter {
  id: string;
  identify: (url: string) => { canonicalUrl: string };
  extract: (
    input: Parameters<typeof extractYoutube>[0],
    options: Parameters<typeof extractYoutube>[1],
  ) => Promise<Extraction>;
  image: typeof safeImageFetch;
  video: (
    input: Parameters<typeof downloadVideo>[0] & { asset: Asset },
  ) => ReturnType<typeof downloadVideo>;
  check: typeof checkDependencies;
  audio?: (
    input: Parameters<typeof acquireAudio>[0] & { asset: Asset },
  ) => ReturnType<typeof acquireAudio>;
  downloadAudio?: (
    input: Parameters<typeof downloadSubstackAudio>[0],
  ) => ReturnType<typeof downloadSubstackAudio>;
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
export const substackAdapter: PlatformAdapter = {
  id: "substack",
  identify: identifySubstackUrl,
  extract: extractSubstack,
  image: safeSubstackImageFetch,
  video: downloadSubstackVideo,
  check: checkSubstackDependencies,
  audio: acquireSubstackAudio,
  downloadAudio: downloadSubstackAudio,
};
// Add a platform here only when its bounded integration is implemented and tested.
export const platformAdapters: readonly PlatformAdapter[] = [
  youtubeAdapter,
  substackAdapter,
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
