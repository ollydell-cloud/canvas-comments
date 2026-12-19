import { describe, expect, it } from "vitest";
import { LIMITS } from "../shared/protocol.js";
import { cleanImageFields, cleanImageName, createImage, imageFileType, publicImage, updateImage } from "./images.js";
import { UserError } from "./threads.js";

const FILE = `${"0123456789abcdef".repeat(4)}.png`;
const bytes = (...parts: (number[] | string)[]) => Uint8Array.from(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));

describe("imageFileType", () => {
  it("tells PNG, JPEG, GIF and WebP by their first bytes", () => {
    expect(imageFileType(bytes([0x89], "PNG", [0x0d, 0x0a, 0x1a, 0x0a, 0, 0]))).toBe("png");
    expect(imageFileType(bytes([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpeg");
    expect(imageFileType(bytes("GIF89a", [1, 0]))).toBe("gif");
    expect(imageFileType(bytes("GIF87a"))).toBe("gif");
    expect(imageFileType(bytes("RIFF", [0, 0, 0, 0], "WEBPVP8 "))).toBe("webp");
  });

  it("refuses anything else, SVG and HTML included, whatever it's called", () => {
    expect(imageFileType(bytes('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))).toBeNull();
    expect(imageFileType(bytes("<!doctype html><title>x</title>"))).toBeNull();
    expect(imageFileType(bytes("RIFF", [0, 0, 0, 0], "WAVEfmt "))).toBeNull();
    expect(imageFileType(bytes([0x89], "PN"))).toBeNull();
    expect(imageFileType(new Uint8Array())).toBeNull();
  });
});

describe("picture rules", () => {
  it("cleans a name, and calls an empty one Picture", () => {
    expect(cleanImageName("  Floor\u0007 plan \n v2 ")).toBe("Floor plan v2");
    expect(cleanImageName("   ")).toBe("Picture");
    expect(cleanImageName("x".repeat(500))).toHaveLength(LIMITS.imageNameMax);
    expect(() => cleanImageName(42)).toThrow(UserError);
  });

  it("accepts only an uploaded file's name, and sizes within the limits, in pairs", () => {
    expect(cleanImageFields({ file: FILE, x: 1, y: 2, w: 300.6, h: 200 })).toEqual({ file: FILE, x: 1, y: 2, w: 301, h: 200 });
    expect(() => cleanImageFields({ file: "../../etc/passwd" })).toThrow(UserError);
    expect(() => cleanImageFields({ file: `${"0".repeat(64)}.svg` })).toThrow(UserError);
    expect(() => cleanImageFields({ w: 100 })).toThrow(UserError);
    expect(() => cleanImageFields({ x: 1 })).toThrow(UserError);
    expect(() => cleanImageFields({ w: LIMITS.imageSizeMin - 1, h: 100 })).toThrow(UserError);
    expect(() => cleanImageFields({ w: 100, h: LIMITS.imageSizeMax + 1 })).toThrow(UserError);
  });

  it("makes a picture that needs a place, a size and a file", () => {
    expect(() => createImage("c1", "Ann", { x: 0, y: 0, file: FILE })).toThrow(UserError);
    const image = createImage("c1", "Ann", { x: 0, y: 0, w: 400, h: 300, file: FILE, name: "Plan" }, new Date("2026-01-01T00:00:00Z"));
    expect(image).toMatchObject({ canvasId: "c1", file: FILE, name: "Plan", createdBy: "Ann", deletedAt: null });
    expect(publicImage(image)).not.toHaveProperty("deletedAt");
  });

  it("moves, resizes and restacks, saying what changed, but never changes the file", () => {
    const image = createImage("c1", "Ann", { x: 0, y: 0, w: 400, h: 300, file: FILE });
    expect(updateImage(image, { x: 0, y: 0, w: 400, h: 300 }, "Bob")).toEqual([]);
    expect(updateImage(image, { x: 5, y: 6, w: 200, h: 150, z: 9 }, "Bob")).toEqual(["position", "size", "order"]);
    expect(image).toMatchObject({ x: 5, y: 6, w: 200, h: 150, z: 9, updatedBy: "Bob" });
    expect(() => updateImage(image, { file: FILE }, "Bob")).toThrow(UserError);
  });
});
