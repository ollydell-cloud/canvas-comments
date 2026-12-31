/**
 * What a background's gradients look like on the whole, as one colour: the browser paints them small, by way of a drawing (SVG)
 * with a box in it, and the points are added up. So every kind counts as it's seen: round, turning, several colours or layers.
 */
import type { Rgba } from "./colourReader.js";

/** Points painted each way: a gradient has no details that these would miss. */
const POINTS = 24;
/** What of a background's looks makes the picture. */
const LOOKS = ["background-image", "background-size", "background-position", "background-repeat", "background-origin"] as const;

/** Whether a background is gradients and nothing else: pictures at a link can't be painted this way. */
export const isPainted = (image: string): boolean => /gradient\(/.test(image) && !/url\(|image-set\(|element\(/.test(image);

/** Its colour, and how solid that is on the whole, in a box of this size. Null if the browser can't say. */
export async function middleOf(css: CSSStyleDeclaration, w: number, h: number): Promise<Rgba | null> {
  if (w < 1 || h < 1) return null;
  const doc = document.implementation.createDocument("http://www.w3.org/2000/svg", "svg");
  const svg = doc.documentElement;
  for (const [name, value] of Object.entries({ width: POINTS, height: POINTS, viewBox: `0 0 ${w} ${h}`, preserveAspectRatio: "none" }))
    svg.setAttribute(name, `${value}`);
  const holder = doc.createElementNS("http://www.w3.org/2000/svg", "foreignObject");
  holder.setAttribute("width", `${w}`);
  holder.setAttribute("height", `${h}`);
  const box = doc.createElementNS("http://www.w3.org/1999/xhtml", "div");
  box.setAttribute("style", [`width:${w}px`, `height:${h}px`, ...LOOKS.map((look) => `${look}:${css.getPropertyValue(look)}`)].join(";"));
  holder.append(box);
  svg.append(holder);
  const img = new Image();
  img.src = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(doc))}`;
  try {
    await img.decode();
    const paint = new OffscreenCanvas(POINTS, POINTS).getContext("2d", { willReadFrequently: true })!;
    paint.drawImage(img, 0, 0, POINTS, POINTS);
    const { data } = paint.getImageData(0, 0, POINTS, POINTS);
    let [r, g, b, a] = [0, 0, 0, 0];
    for (let i = 0; i < data.length; i += 4) {
      const solid = data[i + 3]!;
      r += data[i]! * solid;
      g += data[i + 1]! * solid;
      b += data[i + 2]! * solid;
      a += solid;
    }
    return a === 0 ? [0, 0, 0, 0] : [r / a, g / a, b / a, a / (POINTS * POINTS * 255)];
  } catch {
    return null;
  }
}
