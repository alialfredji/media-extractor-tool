import { describe, it, expect } from "vitest";
import {
  identifyThreadsUrl,
  parseThreadsPage,
  threadsExtraction,
} from "./index";
const cdn = "https://scontent.cdninstagram.com/v/image.jpg";
const video = "https://video.cdninstagram.com/o1/v/movie.mp4";
const root = {
  code: "Abcdef123",
  pk: "123",
  user: { username: "builder", full_name: "Builder" },
  caption: { text: "Entire body" },
  like_count: 0,
  text_post_app_info: {
    direct_reply_count: 3,
    share_info: {
      quoted_post: {
        code: "Quoted123",
        caption: { text: "Quoted body" },
        user: { username: "other" },
        image_versions2: { candidates: [{ url: cdn }] },
      },
    },
  },
  carousel_media: [
    { pk: "1", image_versions2: { candidates: [{ url: cdn }] } },
    {
      pk: "2",
      video_versions: [{ url: video }],
      transcription_data: {
        text: "Spoken words",
        segments: [{ text: "Spoken words", start_time: 0, end_time: 2 }],
      },
    },
  ],
};
function extract(data: unknown, path = "/@builder/post/Abcdef123") {
  const url = "https://www.threads.com" + path;
  return threadsExtraction(
    parseThreadsPage(
      '<meta property="og:title" content="Builder"><meta property="og:description" content="Fallback"><script type="application/json">' +
        JSON.stringify(data) +
        "</script>",
      url,
    ),
    url,
  );
}
describe("bounded structured Threads", () => {
  it("accepts canonical URL families and removes tracking/hash", () => {
    for (const path of [
      "/@builder/post/Abcdef123/embed",
      "/post/Abcdef123",
      "/@builder",
      "/share/abc123",
      "/t/topic",
      "/f/feed",
      "/",
    ])
      expect(
        identifyThreadsUrl("https://m.threads.net" + path + "?xmt=1#tracking")
          .canonicalUrl,
      ).not.toMatch(/[?#]/);
  });
  it("preserves zero counts, full body, ordered mixed media and quote ownership", () => {
    const e = extract({ root });
    expect(e.schemaVersion).toBe("2");
    expect(e.description).toBe("Entire body");
    expect(e.counts.likes).toBe(0);
    expect(e.author.channelId).toBeNull();
    expect(e.assets.map((a) => a.kind)).toEqual(["image", "video", "image"]);
    expect(e.assets[1].captions?.segments[0].start).toBe(0);
    expect(e.assets[2].source?.owner).toBe("related");
    expect(e.context?.[0].assetIds).toEqual([e.assets[2].id]);
  });
  it("captures only root-connected replies, excluding recommendations", () => {
    const reply = {
      ...root,
      code: "Reply123",
      caption: { text: "Reply" },
      carousel_media: [],
    };
    const e = extract({
      root,
      relatedPosts: [reply],
      modern: {
        id: "123",
        text_post_app_info: {
          direct_replies: {
            edges: [{ node: reply }],
            page_info: { has_next_page: true },
          },
        },
      },
    });
    expect(e.conversation?.items).toHaveLength(1);
    expect(e.conversation?.state).toBe("partial");
    expect(e.conversation?.truncated).toBe(true);
  });
  it("does not assign ambiguous post captions to sibling videos or SEO text", () => {
    const e = extract({
      root: {
        ...root,
        transcription_data: { text: "Ambiguous" },
        seo_transcript_for_related_post: "Wrong",
        carousel_media: [
          { video_versions: [{ url: video }] },
          { video_versions: [{ url: video }] },
        ],
      },
    });
    expect(
      e.assets.filter((a) => a.kind === "video").every((a) => !a.captions),
    ).toBe(true);
  });
  it("registers audio and profile fields without treating thumbnails as original media", () => {
    const e = extract({
      root: { ...root, carousel_media: [], audio: { audio_src: video } },
    });
    expect(e.assets[0].kind).toBe("audio");
    const p = extract(
      { username: "builder", biography: "Bio", follower_count: 0 },
      "/@builder",
    );
    expect(p.kind).toBe("profile");
    expect(p.author.followers).toBe(0);
    expect(p.description).toBe("Bio");
  });
  it("caps conversation capture and rejects unsafe media", () => {
    const replies = Array.from({ length: 70 }, (_, i) => ({
      node: {
        ...root,
        code: "Reply" + i,
        carousel_media: [
          { video_versions: [{ url: "https://127.0.0.1/video.mp4" }] },
        ],
      },
    }));
    const e = extract({
      root,
      modern: {
        id: "123",
        text_post_app_info: { direct_replies: { edges: replies } },
      },
    });
    expect(e.conversation?.items).toHaveLength(50);
    expect(e.conversation?.truncated).toBe(true);
    expect(e.assets.every((a) => !a.url?.includes("127.0.0.1"))).toBe(true);
  });
});
