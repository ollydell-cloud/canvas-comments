import { describe, expect, it } from "vitest";
import { LIMITS, VIDEO_DEFAULT_SIZE } from "../shared/protocol.js";
import { cleanVideoFields, cleanVideoSize, cleanVideoUrl, createVideo, publicVideo, updateVideo, videoSubject } from "./videos.js";

const YT = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";

describe("cleanVideoUrl", () => {
  it("keeps a supported link in its canonical form", () => {
    expect(cleanVideoUrl("https://youtu.be/dQw4w9WgXcQ")).toBe(YT);
    expect(cleanVideoUrl(" vimeo.com/76979871 ")).toBe("https://vimeo.com/76979871");
  });
  it("refuses what isn't text, other links and links over the limit", () => {
    expect(() => cleanVideoUrl(42)).toThrow(/text/);
    expect(() => cleanVideoUrl("https://example.com/page")).toThrow(/isn't a link to a video/);
    expect(() => cleanVideoUrl("javascript:alert(1)")).toThrow(/isn't a link to a video/);
    expect(() => cleanVideoUrl(`https://example.com/${"a".repeat(LIMITS.videoUrlMax)}.mp4`)).toThrow(/at most/);
  });
});

describe("cleanVideoSize and cleanVideoFields", () => {
  it("rounds sizes within the limits and refuses others", () => {
    expect(cleanVideoSize(480.4)).toBe(480);
    expect(() => cleanVideoSize(LIMITS.videoSizeMin - 1)).toThrow(/size/);
    expect(() => cleanVideoSize(LIMITS.videoSizeMax + 1)).toThrow(/size/);
    expect(() => cleanVideoSize("300")).toThrow(/size/);
  });
  it("needs x with y and w with h", () => {
    expect(() => cleanVideoFields({ x: 1 })).toThrow(/both x and y/);
    expect(() => cleanVideoFields({ w: 200 })).toThrow(/both w and h/);
    expect(cleanVideoFields({ x: 1, y: -3, w: 300, h: 200, url: "https://youtu.be/dQw4w9WgXcQ" })).toEqual({ x: 1, y: -3, w: 300, h: 200, url: YT });
    expect(cleanVideoFields({})).toEqual({});
  });
});

describe("createVideo and updateVideo", () => {
  const make = () => createVideo("c1", "Ann", { x: 10, y: 20, url: YT }, new Date("2026-12-01T00:00:00Z"));

  it("creates a video with the default size", () => {
    expect(make()).toMatchObject({ canvasId: "c1", x: 10, y: 20, ...VIDEO_DEFAULT_SIZE, url: YT, createdBy: "Ann", deletedAt: null });
    expect(() => createVideo("c1", "Ann", { x: 1, y: 1 })).toThrow(/link/);
  });

  it("says what changed, and nothing for the same values", () => {
    const v = make();
    expect(updateVideo(v, { url: YT, x: 10, y: 20, w: v.w, h: v.h }, "Bob")).toEqual([]);
    expect(v.updatedBy).toBe("Ann");
    expect(updateVideo(v, { url: "https://vimeo.com/1", x: 5, y: 5, w: 640, h: 400, z: 3 }, "Bob", new Date("2026-12-02T00:00:00Z"))).toEqual([
      "url",
      "position",
      "size",
      "order",
    ]);
    expect(v).toMatchObject({ url: "https://vimeo.com/1", x: 5, y: 5, w: 640, h: 400, z: 3, updatedBy: "Bob", updatedAt: "2026-12-02T00:00:00.000Z" });
  });

  it("leaves the deleted fields out of what clients see", () => {
    const shown = publicVideo(make());
    expect(shown).not.toHaveProperty("deletedAt");
    expect(shown).not.toHaveProperty("deletedBy");
  });

  it("names a video for History by its site", () => {
    expect(videoSubject({ url: YT })).toBe("YouTube video");
    expect(videoSubject({ url: "https://example.com/demo.mp4" })).toBe("Video file · demo.mp4");
  });
});
