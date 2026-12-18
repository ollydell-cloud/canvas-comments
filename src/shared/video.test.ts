import { describe, expect, it } from "vitest";
import { parseStart, parseVideoLink, videoEmbed, videoName, videoPoster } from "./video.js";

describe("parseVideoLink", () => {
  it("reads YouTube's link forms, with a start time", () => {
    const id = "dQw4w9WgXcQ";
    for (const link of [
      `https://www.youtube.com/watch?v=${id}`,
      `https://youtube.com/watch?v=${id}&list=PL1`,
      `https://m.youtube.com/watch?v=${id}`,
      `https://youtu.be/${id}`,
      `https://www.youtube.com/shorts/${id}`,
      `https://www.youtube.com/embed/${id}`,
      `https://www.youtube.com/live/${id}`,
      `youtube.com/watch?v=${id}`,
      `  https://youtu.be/${id}  `,
    ]) {
      expect(parseVideoLink(link), link).toMatchObject({ provider: "youtube", id, url: `https://www.youtube.com/watch?v=${id}` });
    }
    expect(parseVideoLink(`https://youtu.be/${id}?t=90`)).toMatchObject({ start: 90, url: `https://www.youtube.com/watch?v=${id}&t=90s` });
    expect(parseVideoLink(`https://www.youtube.com/watch?v=${id}&t=1m30s`)?.start).toBe(90);
  });

  it("reads Vimeo links, keeping an unlisted video's hash", () => {
    expect(parseVideoLink("https://vimeo.com/76979871")).toMatchObject({ provider: "vimeo", id: "76979871", url: "https://vimeo.com/76979871" });
    expect(parseVideoLink("https://vimeo.com/76979871/abc123def0")).toMatchObject({ hash: "abc123def0", url: "https://vimeo.com/76979871/abc123def0" });
    expect(parseVideoLink("https://player.vimeo.com/video/76979871?h=abc123def0")).toMatchObject({ id: "76979871", hash: "abc123def0" });
    expect(parseVideoLink("https://vimeo.com/channels/staffpicks/76979871")?.id).toBe("76979871");
    expect(parseVideoLink("https://vimeo.com/76979871#t=30s")?.start).toBe(30);
  });

  it("reads Loom and Google Drive links", () => {
    const loom = "0123456789abcdef0123456789abcdef";
    expect(parseVideoLink(`https://www.loom.com/share/${loom}?sid=x`)).toMatchObject({ provider: "loom", id: loom, url: `https://www.loom.com/share/${loom}` });
    expect(parseVideoLink(`https://www.loom.com/embed/${loom}`)?.provider).toBe("loom");
    const drive = "1AbCdEfGhIjKlMnOpQrStUvWxYz012345";
    for (const link of [
      `https://drive.google.com/file/d/${drive}/view?usp=sharing`,
      `https://drive.google.com/file/d/${drive}/preview`,
      `https://drive.google.com/u/0/file/d/${drive}/view`,
      `https://drive.google.com/open?id=${drive}`,
    ]) {
      expect(parseVideoLink(link), link).toMatchObject({ provider: "drive", id: drive, url: `https://drive.google.com/file/d/${drive}/view` });
    }
  });

  it("reads links to video files, without their fragment", () => {
    expect(parseVideoLink("https://example.com/media/clip.MP4?x=1#t=3")).toMatchObject({ provider: "file", url: "https://example.com/media/clip.MP4?x=1" });
    expect(parseVideoLink("https://example.com/talk.webm")?.provider).toBe("file");
    expect(parseVideoLink("https://example.com/picture.png")).toBeNull();
  });

  it("refuses anything else", () => {
    for (const link of [
      "",
      "not a link",
      "http://www.youtube.com/watch?v=dQw4w9WgXcQ", // not https
      "javascript:alert(1)//.mp4",
      "data:video/mp4;base64,AAAA",
      "https://user:pw@example.com/clip.mp4",
      "https://www.youtube.com/watch?v=short",
      "https://www.youtube.com/@channel",
      "https://evil.com/youtube.com/watch?v=dQw4w9WgXcQ",
      "https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ",
      "https://vimeo.com/about",
      "https://www.loom.com/share/not-an-id",
      "https://drive.google.com/drive/folders/x",
      `https://example.com/${"a".repeat(2000)}.mp4`,
    ]) {
      expect(parseVideoLink(link), link).toBeNull();
    }
  });
});

describe("parseStart", () => {
  it("reads seconds and h/m/s times", () => {
    expect(parseStart("75")).toBe(75);
    expect(parseStart("1h2m3s")).toBe(3723);
    expect(parseStart("2m")).toBe(120);
    expect(parseStart("0")).toBeUndefined();
    expect(parseStart("abc")).toBeUndefined();
    expect(parseStart(null)).toBeUndefined();
  });
});

describe("videoEmbed, videoPoster and videoName", () => {
  it("gives each site's player and picture", () => {
    const yt = parseVideoLink("https://youtu.be/dQw4w9WgXcQ?t=5")!;
    expect(videoEmbed(yt)).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&start=5");
    expect(videoPoster(yt)).toBe("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
    expect(videoName(yt)).toBe("YouTube video");
    const vimeo = parseVideoLink("https://vimeo.com/76979871/abc123def0")!;
    expect(videoEmbed(vimeo)).toBe("https://player.vimeo.com/video/76979871?autoplay=1&h=abc123def0");
    expect(videoPoster(vimeo)).toBeNull();
    const file = parseVideoLink("https://example.com/a/My%20clip.mp4")!;
    expect(videoEmbed(file)).toBeNull();
    expect(videoName(file)).toBe("Video file · My clip.mp4");
  });
});
