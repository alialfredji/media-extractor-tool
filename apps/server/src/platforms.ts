import {
  extractInstagram,
  identifyInstagramUrl,
  safeImageFetch as instagramImage,
  downloadVideo as instagramVideo,
  acquireAudio as instagramAudio,
  checkDependencies as instagramCheck,
} from "@extractor/instagram";
import * as substack from "@extractor/substack";
import type {
  Asset,
  Extraction,
  CommentCollection,
} from "@extractor/contracts";

import {
  identifyXUrl,
  extractX,
  safeXImage,
  downloadXVideo,
  acquireXAudio,
  checkXDependencies,
} from "@extractor/x";
import {
  identifyTikTokUrl,
  extractTikTok,
  safeImageFetch as tiktokImage,
  downloadVideo as tiktokVideo,
  acquireAudio as tiktokAudio,
  checkDependencies as tiktokCheck,
} from "@extractor/tiktok";

import {
  extractYoutube,
  identifyYouTubeUrl,
  safeImageFetch,
  downloadVideo,
  checkDependencies,
  acquireAudio,
} from "@extractor/youtube";
import {
  identifyThreadsUrl,
  extractThreads,
  safeThreadsImageFetch,
  checkThreadsDependencies,
  downloadThreadsVideo,
  acquireThreadsAudio,
} from "@extractor/threads";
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
  video?: (
    input: Parameters<typeof downloadVideo>[0] & { asset: Asset },
  ) => ReturnType<typeof downloadVideo>;
  check: typeof checkDependencies;
  comments?: (
    extraction: Extraction,
    signal?: AbortSignal,
  ) => Promise<CommentCollection>;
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
export const substackAdapter: PlatformAdapter = {
  id: "substack",
  identify: substack.identifySubstackUrl,
  extract: substack.extractSubstack,
  image: substack.image,
  video: substack.download,
  check: substack.checkDependencies,
  comments: substack.comments,
  audio: substack.audio,
};
export const threadsAdapter: PlatformAdapter = {
  id: "threads",
  identify: identifyThreadsUrl,
  extract: extractThreads,
  image: safeThreadsImageFetch,
  video: downloadThreadsVideo,
  audio: acquireThreadsAudio,
  check: checkThreadsDependencies,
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
export const xAdapter: PlatformAdapter = {
  id: "x",
  identify: identifyXUrl,
  extract: extractX,
  image: safeXImage,
  video: downloadXVideo,
  audio: acquireXAudio,
  check: checkXDependencies,
};
export const tiktokAdapter: PlatformAdapter = {
  id: "tiktok",
  identify: identifyTikTokUrl,
  extract: extractTikTok,
  image: tiktokImage,
  video: tiktokVideo,
  audio: tiktokAudio,
  check: tiktokCheck,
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
  threadsAdapter,
  instagramAdapter,
  xAdapter,
  tiktokAdapter,
  // Custom Substack domains are candidates; explicit platform hosts take precedence.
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
