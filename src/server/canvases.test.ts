import { describe, expect, it } from "vitest";
import { type Canvas, DEFAULT_CANVAS_OPTIONS, LIMITS, type Thread } from "../shared/protocol.js";
import {
  wallpaperFiles,
  canvasSummaries,
  cleanCanvasName,
  cleanRobots,
  cleanTemplate,
  cleanThumbnail,
  cleanThumbnailKey,
  copyCanvas,
  copyName,
  createCanvas,
  renameCanvas,
  requireOwner,
  requireUnlocked,
  setLocked,
  cleanOptions,
  setOptions,
} from "./canvases.js";
import { UserError, createThread } from "./threads.js";

const DEMO: Canvas = {
  id: "demo",
  name: "Demo canvas",
  template: "demo",
  createdAt: "2026-01-01T00:00:00.000Z",
  createdBy: null,
  locked: false,
  thumbnail: null,
  robots: 0,
  hiddenItems: [],
  lockedItems: [],
  colours: [],
  ...DEFAULT_CANVAS_OPTIONS,
};
const ANCHOR = { objectId: "sticky", x: 1, y: 2, zoom: 1 };

describe("cleanCanvasName", () => {
  it("trims, collapses whitespace and removes control characters", () => {
    expect(cleanCanvasName("  Launch\n  review\u0007 ")).toBe("Launch review");
  });

  it("refuses empty names, names that aren't text, and names that are too long", () => {
    for (const value of ["", "   ", "\u0000", 42, null, undefined]) expect(() => cleanCanvasName(value)).toThrow(UserError);
    expect(cleanCanvasName("x".repeat(LIMITS.canvasNameMax))).toHaveLength(LIMITS.canvasNameMax);
    expect(() => cleanCanvasName("x".repeat(LIMITS.canvasNameMax + 1))).toThrow(UserError);
  });
});

describe("cleanTemplate", () => {
  it("accepts the known templates only", () => {
    for (const template of ["blank", "demo", "shapes", "planets", "ceramics", "workshop"]) expect(cleanTemplate(template)).toBe(template);
    for (const value of ["Blank", "", null, 1]) expect(() => cleanTemplate(value)).toThrow(UserError);
  });
});

describe("cleanRobots", () => {
  it("is 0 when not given", () => {
    expect(cleanRobots(undefined)).toBe(0);
    expect(cleanRobots(null)).toBe(0);
  });

  it("accepts whole numbers from 0 to the limit", () => {
    for (let n = 0; n <= LIMITS.robotsMax; n++) expect(cleanRobots(n)).toBe(n);
  });

  it.each([-1, LIMITS.robotsMax + 1, 1.5, "3", NaN, Infinity, true])("refuses %j", (value) => {
    expect(() => cleanRobots(value)).toThrow(UserError);
  });
});

describe("copyCanvas", () => {
  it("copies the type and robots into a new, unlocked canvas owned by the copier", () => {
    const from: Canvas = {
      ...createCanvas("Ann", "Launch review", "ceramics", 4, { background: "sky", wallpaper: "aurora", grid: "lines", snap: true }),
      locked: true,
      thumbnail: { type: "webp", key: "k", at: "2026-01-01T00:00:00.000Z" },
    };
    const copy = copyCanvas(from, "Bob");
    expect(copy).toMatchObject({ name: "Copy of Launch review", template: "ceramics", robots: 4, createdBy: "Bob", locked: false, thumbnail: null });
    expect(copy).toMatchObject({ background: "sky", wallpaper: "aurora", grid: "lines", snap: true });
    expect(copy.id).not.toBe(from.id);
  });

  it("keeps the name within the limit", () => {
    const name = copyName("x".repeat(LIMITS.canvasNameMax));
    expect(name).toHaveLength(LIMITS.canvasNameMax);
    expect(name.startsWith("Copy of ")).toBe(true);
  });
});

describe("createCanvas and renameCanvas", () => {
  it("creates a canvas with a new id, recording who made it", () => {
    const a = createCanvas("Ann", "One", "blank");
    const b = createCanvas("Ann", "One", "blank");
    expect(a).toMatchObject({ name: "One", template: "blank", createdBy: "Ann", locked: false, robots: 0 });
    expect(a.id).not.toBe(b.id);
  });

  it("records how many robot users it has", () => {
    expect(createCanvas("Ann", "One", "demo", 3).robots).toBe(3);
  });

  it("renames, and reports whether the name changed", () => {
    const canvas = { ...DEMO };
    expect(renameCanvas(canvas, "Bob", "Demo canvas")).toBe(false);
    expect(renameCanvas(canvas, "Bob", "Launch review")).toBe(true);
    expect(canvas.name).toBe("Launch review");
  });
});

describe("owners and locks", () => {
  const owned = () => ({ ...createCanvas("Ann", "Mine", "blank") });

  it("lets only the owner lock and unlock, and reports changes", () => {
    const canvas = owned();
    expect(() => setLocked(canvas, "Bob", true)).toThrow("Only Ann, who created this canvas, can do that.");
    expect(setLocked(canvas, "Ann", true)).toBe(true);
    expect(setLocked(canvas, "Ann", true)).toBe(false);
    expect(canvas.locked).toBe(true);
    expect(() => setLocked(canvas, "Ann", "yes")).toThrow(UserError);
    expect(setLocked(canvas, "Ann", false)).toBe(true);
  });

  it("refuses owner actions on the default canvas, which has no owner", () => {
    expect(() => requireOwner({ ...DEMO }, "Ann")).toThrow("no owner");
    expect(() => setLocked({ ...DEMO }, "Ann", true)).toThrow(UserError);
  });

  it("on a locked canvas, lets only the owner change things, renaming included", () => {
    const canvas = owned();
    expect(() => requireUnlocked(canvas, "Bob")).not.toThrow();
    setLocked(canvas, "Ann", true);
    expect(() => requireUnlocked(canvas, "Bob")).toThrow("This canvas is locked. Only Ann can change it.");
    expect(() => requireUnlocked(canvas, "Ann")).not.toThrow();
    expect(() => renameCanvas(canvas, "Bob", "Theirs")).toThrow(UserError);
    expect(renameCanvas(canvas, "Ann", "Still mine")).toBe(true);
  });
});

describe("createThread on a canvas", () => {
  it("records the canvas, and keeps the item on a demo canvas", () => {
    expect(createThread("Ann", "Hi", ANCHOR, DEMO)).toMatchObject({ canvasId: "demo", anchor: { objectId: "sticky" } });
  });

  it("keeps the item on a blank canvas, where people add notes and shapes", () => {
    const blank = { ...DEMO, id: "b", template: "blank" as const };
    expect(createThread("Ann", "Hi", { ...ANCHOR, objectId: "shape-1" }, blank)).toMatchObject({ canvasId: "b", anchor: { objectId: "shape-1", x: 1, y: 2 } });
  });
});

describe("canvasSummaries", () => {
  const at = (canvas: Canvas, updatedAt: string, resolved = false): Thread => ({
    ...createThread("Ann", "Hi", ANCHOR, canvas),
    updatedAt,
    resolved,
  });

  it("counts threads and open threads, and sorts by creation, then name", () => {
    const quiet = { ...DEMO, id: "q", name: "Quiet", createdAt: "2026-02-01T00:00:00.000Z" };
    const also = { ...DEMO, id: "a", name: "Also quiet", createdAt: "2026-02-01T00:00:00.000Z" };
    const threads = [at(DEMO, "2026-03-01T00:00:00.000Z"), at(DEMO, "2026-01-05T00:00:00.000Z", true), at({ ...DEMO, id: "gone" }, "2027-01-01T00:00:00.000Z")];
    expect(canvasSummaries([quiet, DEMO, also], threads).map((s) => [s.id, s.threads, s.open, s.updatedAt])).toEqual([
      ["demo", 2, 1, "2026-03-01T00:00:00.000Z"],
      ["a", 0, 0, "2026-02-01T00:00:00.000Z"],
      ["q", 0, 0, "2026-02-01T00:00:00.000Z"],
    ]);
  });

  it("lists who has each canvas open, and no one for the others", () => {
    const other = { ...DEMO, id: "o", name: "Other" };
    const summaries = canvasSummaries([DEMO, other], [], new Map([["demo", ["Ann", "Bob"]]]));
    expect(Object.fromEntries(summaries.map((s) => [s.id, s.online]))).toEqual({ demo: ["Ann", "Bob"], o: [] });
  });
});

describe("thumbnails", () => {
  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0, 0, 0, 0]), Buffer.from("WEBPVP8 ")]);
  const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
  const url = (type: string, data: Buffer) => `data:image/${type};base64,${data.toString("base64")}`;

  it("accepts WebP, PNG and JPEG data URLs whose bytes match their type", () => {
    expect(cleanThumbnail(url("png", PNG))).toEqual({ type: "png", data: PNG });
    expect(cleanThumbnail(url("webp", WEBP)).type).toBe("webp");
    expect(cleanThumbnail(url("jpeg", JPEG)).type).toBe("jpeg");
  });

  it("refuses other types, bytes that don't match, bad base64 and images over the limit", () => {
    for (const value of [
      url("svg+xml", Buffer.from("<svg/>")),
      url("png", JPEG),
      url("webp", PNG),
      "data:image/png;base64,not base64!",
      `data:image/png;base64,${Buffer.concat([PNG, Buffer.alloc(LIMITS.thumbnailBytesMax)]).toString("base64")}`,
      PNG.toString("base64"),
      42,
      null,
    ]) {
      expect(() => cleanThumbnail(value)).toThrow(UserError);
    }
  });

  it("accepts short fingerprints of letters, digits, dots and dashes", () => {
    expect(cleanThumbnailKey("demo-v1.3f9a")).toBe("demo-v1.3f9a");
    for (const value of ["", "a/b", "x".repeat(LIMITS.thumbnailKeyMax + 1), 1, null]) expect(() => cleanThumbnailKey(value)).toThrow(UserError);
  });
});

describe("cleanOptions and setOptions", () => {
  it("starts new canvases with the default background, dots and no snapping", () => {
    expect(createCanvas("Ann", "One", "blank")).toMatchObject({ background: "default", grid: "dots", snap: false });
  });

  it("keeps only the options given, and refuses invalid ones", () => {
    expect(cleanOptions({ grid: "lines" })).toEqual({ grid: "lines" });
    expect(cleanOptions({ background: "black", snap: true })).toEqual({ background: "black", snap: true });
    expect(() => cleanOptions({ background: "#123456" })).toThrow(UserError);
    expect(() => cleanOptions({ grid: "hex" })).toThrow(UserError);
    expect(() => cleanOptions({ snap: "yes" })).toThrow(UserError);
  });

  it("takes a background picture from the list, or null for none", () => {
    expect(createCanvas("Ann", "One", "blank").wallpaper).toBeNull();
    expect(cleanOptions({ wallpaper: "cosmos" })).toEqual({ wallpaper: "cosmos" });
    expect(cleanOptions({ wallpaper: null })).toEqual({ wallpaper: null });
    expect(() => cleanOptions({ wallpaper: "https://example.com/cat.jpg" })).toThrow(UserError);
    const canvas = { ...DEMO };
    expect(setOptions(canvas, "Bob", { wallpaper: "dawn" })).toEqual([{ type: "canvas.wallpaper", from: "None", to: "Mountain dawn" }]);
    expect(setOptions(canvas, "Bob", { wallpaper: null })).toEqual([{ type: "canvas.wallpaper", from: "Mountain dawn", to: "None" }]);
    expect(setOptions(canvas, "Bob", { wallpaper: null })).toEqual([]);
  });

  it("takes a picture of its own, an uploaded file's name, and keeps its file", () => {
    const file = `${"a".repeat(64)}.webp`;
    expect(cleanOptions({ wallpaper: file })).toEqual({ wallpaper: file });
    expect(() => cleanOptions({ wallpaper: `${"a".repeat(64)}.svg` })).toThrow(UserError);
    expect(() => cleanOptions({ wallpaper: `../${"a".repeat(64)}.webp` })).toThrow(UserError);
    expect(() => cleanOptions({ wallpaper: 42 })).toThrow(UserError);
    const canvas = { ...DEMO };
    expect(setOptions(canvas, "Bob", { wallpaper: file })).toEqual([{ type: "canvas.wallpaper", from: "None", to: "Own picture" }]);
    expect(setOptions(canvas, "Bob", { wallpaper: "lake" })).toEqual([{ type: "canvas.wallpaper", from: "Own picture", to: "Still lake" }]);
    expect(wallpaperFiles([{ ...DEMO, wallpaper: file }, { ...DEMO, wallpaper: "lake" }, DEMO])).toEqual(new Set([file]));
  });

  it("sets them, reporting each change by name", () => {
    const canvas = { ...DEMO };
    expect(setOptions(canvas, "Bob", { background: "default", grid: "dots" })).toEqual([]);
    expect(setOptions(canvas, "Bob", { background: "mint", grid: "none", snap: true })).toEqual([
      { type: "canvas.background", from: "Default", to: "Mint" },
      { type: "canvas.grid", from: "Dots", to: "None" },
      { type: "canvas.snap", from: "off", to: "on" },
    ]);
    expect(canvas).toMatchObject({ background: "mint", grid: "none", snap: true });
  });

  it("can't be changed on a locked canvas but by its owner", () => {
    const canvas = { ...DEMO, createdBy: "Ann", locked: true };
    expect(() => setOptions(canvas, "Bob", { grid: "lines" })).toThrow(UserError);
    expect(setOptions(canvas, "Ann", { grid: "lines" })).toHaveLength(1);
  });
});
