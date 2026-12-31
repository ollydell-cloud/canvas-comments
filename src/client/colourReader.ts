/** A colour as red, green and blue to 255, and how solid it is, to 1. */
export type Rgba = readonly [number, number, number, number];

/** Reads colours in any way CSS has of writing one, by painting with them. */
export function colourReader(): (css: string) => Rgba {
  const known = new Map<string, Rgba>();
  const paint = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true })!;
  return (css) => {
    let colour = known.get(css);
    if (!colour) {
      // A see-through one is painted solid: the little of it there is would say too little of its red, green and blue.
      const [, start, share] = /^rgba(\(.+), ([\d.]+)\)$/.exec(css) ?? /^(\w+\(.+) \/ ([\d.]+)\)$/.exec(css) ?? [];
      paint.clearRect(0, 0, 1, 1);
      paint.fillStyle = "#000";
      paint.fillStyle = start === undefined ? css : `${start.startsWith("(") ? "rgb" : ""}${start})`;
      paint.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data;
      known.set(css, (colour = [r!, g!, b!, share === undefined ? a! / 255 : Number(share)]));
    }
    return colour;
  };
}

/** `#rrggbb`, however see-through it is. */
export const hex = ([r, g, b]: readonly [number, number, number, ...number[]]): string =>
  `#${[r, g, b].map((n) => Math.round(n).toString(16).padStart(2, "0")).join("")}`;
