import { useEffect, useState } from "react";
import { CANVAS_WALLPAPERS, type CanvasWallpaperChoice, isWallpaperFile } from "../../shared/protocol.js";
import { imageUrl } from "./Images.js";

/**
 * A background picture's address: one drawn for the app (public/wallpapers/, made by
 * `npm run wallpapers`), or a picture of the canvas's own, an uploaded file (/api/images/).
 */
export const wallpaperUrl = (wallpaper: CanvasWallpaperChoice) => (isWallpaperFile(wallpaper) ? imageUrl(wallpaper) : `/wallpapers/${wallpaper}.svg`);

/** Uploaded pictures already measured, by file: whether each is dark. */
const measured = new Map<string, boolean>();

/**
 * Whether an uploaded picture is dark on average, so the grid and captions over it should be light:
 * drawn small into a canvas (the file is this site's, so its pixels can be read) and its mean
 * luminance taken. Pictures that can't be read count as light.
 */
async function measureDark(file: string): Promise<boolean> {
  const img = new Image();
  img.src = imageUrl(file);
  await img.decode();
  const size = 16;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return false;
  ctx.drawImage(img, 0, 0, size, size);
  const data = ctx.getImageData(0, 0, size, size).data;
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) sum += (0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!) / 255;
  return sum / (size * size) < 0.45;
}

/**
 * Whether a background picture is dark: as CANVAS_WALLPAPERS says for the app's own; measured once
 * for an uploaded one (light until it has been). False with none.
 */
export function useWallpaperDark(wallpaper: CanvasWallpaperChoice | null): boolean {
  const file = wallpaper && isWallpaperFile(wallpaper) ? wallpaper : null;
  const [found, setFound] = useState<{ file: string; dark: boolean } | null>(null);
  useEffect(() => {
    if (!file || measured.has(file)) return;
    let current = true;
    measureDark(file)
      .catch(() => false)
      .then((dark) => {
        measured.set(file, dark);
        if (current) setFound({ file, dark });
      });
    return () => {
      current = false;
    };
  }, [file]);
  if (!wallpaper) return false;
  if (file) return measured.get(file) ?? (found?.file === file ? found.dark : false);
  return CANVAS_WALLPAPERS.find((w) => w.id === wallpaper)?.dark ?? false;
}
