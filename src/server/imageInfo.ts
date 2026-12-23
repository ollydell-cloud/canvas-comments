import type { ImageFileType } from "../shared/protocol.js";

/** How big a picture is, from its file's header alone: nothing is decoded. As it's shown: a photo turned by its EXIF orientation has its sides swapped. */
export interface ImageSize {
  width: number;
  height: number;
}

/** A picture's size in pixels, or null if the file is broken or cut off before it says. */
export function imageSize(data: Buffer, type: ImageFileType): ImageSize | null {
  try {
    const size = READ[type](data);
    return size && size.width > 0 && size.height > 0 ? size : null;
  } catch {
    return null; // read past the end
  }
}

const READ: Record<ImageFileType, (data: Buffer) => ImageSize | null> = {
  png: (d) => (d.toString("latin1", 12, 16) === "IHDR" ? { width: d.readUInt32BE(16), height: d.readUInt32BE(20) } : null),
  gif: (d) => ({ width: d.readUInt16LE(6), height: d.readUInt16LE(8) }),
  webp(d) {
    switch (d.toString("latin1", 12, 16)) {
      case "VP8X":
        return { width: d.readUIntLE(24, 3) + 1, height: d.readUIntLE(27, 3) + 1 };
      case "VP8L": {
        const bits = d.readUInt32LE(21);
        return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
      }
      case "VP8 ":
        return { width: d.readUInt16LE(26) & 0x3fff, height: d.readUInt16LE(28) & 0x3fff };
      default:
        return null;
    }
  },
  jpeg(d) {
    let turned = false;
    for (let at = 2; ;) {
      if (d.readUInt8(at) !== 0xff) return null;
      const marker = d.readUInt8(at + 1);
      if (marker === 0xff) {
        at++; // padding
        continue;
      }
      const length = d.readUInt16BE(at + 2);
      if (length < 2 || marker === 0xda) return null;
      if (marker === 0xe1) turned ||= isTurned(d.subarray(at + 4, at + 2 + length));
      // A frame header: SOF0 to SOF15, but for the three markers among them that aren't.
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        const [height, width] = [d.readUInt16BE(at + 5), d.readUInt16BE(at + 7)];
        return turned ? { width: height, height: width } : { width, height };
      }
      at += 2 + length;
    }
  },
};

/** Whether EXIF data says the photo is shown turned a quarter: orientation 5 to 8. */
function isTurned(exif: Buffer): boolean {
  if (exif.toString("latin1", 0, 6) !== "Exif\0\0") return false;
  try {
    const tiff = exif.subarray(6);
    const little = tiff.toString("latin1", 0, 2) === "II";
    const u16 = (at: number) => (little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
    const start = little ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
    for (let i = 0, n = u16(start); i < n; i++) {
      const entry = start + 2 + i * 12;
      if (u16(entry) === 0x0112) return u16(entry + 8) >= 5 && u16(entry + 8) <= 8;
    }
  } catch {
    // cut off: shown as it is
  }
  return false;
}
