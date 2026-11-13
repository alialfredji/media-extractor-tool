import {
  extractInstagram,
  identifyInstagramUrl,
  safeImageFetch as instagramImage,
  downloadVideo as instagramVideo,
  acquireAudio as instagramAudio,
  checkDependencies as instagramCheck,
} from "@extractor/instagram";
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
  identifyLinkedInUrl,
  extractLinkedIn,
  safeLinkedInImageFetch,
  downloadLinkedInVideo,
  checkLinkedInDependencies,
  acquireLinkedInAudio,
} from "@extractor/linkedin";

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
// Add a platform here only when its bounded integration is implemented and tested.
export const instagramAdapter: PlatformAdapter = {
  id: "instagram",
  identify: identifyInstagramUrl,
  extract: extractInstagram,
  image: instagramImage,
  video: instagramVideo,
  audio: instagramAudio,
  check: instagramCheck,
};
export const linkedinAdapter: PlatformAdapter = {
  id: "linkedin",
  identify: identifyLinkedInUrl,
  extract: extractLinkedIn,
  image: safeLinkedInImageFetch,
  video: downloadLinkedInVideo,
  check: checkLinkedInDependencies,
  audio: acquireLinkedInAudio,
};
export const platformAdapters: readonly PlatformAdapter[] = [
  youtubeAdapter,
  linkedinAdapter,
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
