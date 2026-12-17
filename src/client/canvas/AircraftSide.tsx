import { useId, useMemo } from "react";
import type { Shape } from "../aircraft.js";
import { type FinShape, type SidePart, sideView } from "./aircraftShapes.js";

const CLASSES: Record<SidePart["kind"], string> = {
  far: "fill-line stroke-muted",
  body: "fill-card stroke-fg/70",
  engine: "fill-bg stroke-fg/70",
  window: "fill-muted/70 stroke-none",
  line: "fill-none stroke-fg/70",
  fin: "stroke-fg/70",
};

/**
 * An aircraft from the side, as a schematic drawn from its proportions (sideView()), filling a box
 * `w` by `h` pixels, its fin painted in its airline's colours (`tail`, as TailFin draws them: the
 * fin's colour, then bands parallel to its leading edge), or blank when they aren't known.
 * Decorative: the summary says what it is in words.
 */
export function AircraftSide({ shape, length, w, h, tail }: { shape: Shape; length: number; w: number; h: number; tail: string[] | null }) {
  const clip = useId();
  // Roughly how many pixels a metre gets, for the windows' spacing; most aircraft are long and thin, so width decides.
  const view = useMemo(() => sideView(shape, length, (w - 8) / (length * 1.05)), [shape, length, w]);
  const { x, y, w: bw, h: bh } = view.box;
  const [colour, ...bands] = tail ?? [];
  return (
    <svg width={w} height={h} viewBox={`${x} ${y} ${bw} ${bh}`} aria-hidden="true" className="block" strokeLinejoin="round" strokeLinecap="round">
      {view.parts.map((part, i) =>
        part.kind === "fin" ? (
          <g key={i}>
            <clipPath id={clip}>
              <path d={part.d} />
            </clipPath>
            <path d={part.d} className={colour ? undefined : "fill-line"} fill={colour} />
            {view.fin && bands.length > 0 && (
              <g clipPath={`url(#${clip})`}>
                {bandLines(view.fin, bands.length).map((l, j) => (
                  <line key={j} {...l} stroke={bands[j]} strokeWidth={view.fin!.chord * BAND} strokeLinecap="butt" />
                ))}
              </g>
            )}
            <path d={part.d} fill="none" className={CLASSES.fin} strokeWidth={1.25} vectorEffect="non-scaling-stroke" />
          </g>
        ) : (
          <path key={i} d={part.d} className={CLASSES[part.kind]} strokeWidth={1.25} vectorEffect="non-scaling-stroke" />
        ),
      )}
    </svg>
  );
}

/** Each band's width, as a share of the fin's: TailFin's 4.5 units of its fin's 36. */
const BAND = 0.18;

/** Bands side by side across the fin's middle, parallel to its leading edge, running past both ends for the clip to trim. */
function bandLines(fin: FinShape, n: number) {
  const [[ax, ay], [bx, by]] = fin.lead;
  const dx = bx - ax;
  const dy = by - ay;
  return Array.from({ length: n }, (_, i) => {
    const off = fin.chord * (0.5 + (i - (n - 1) / 2) * BAND);
    return { x1: ax + off - dx * 0.5, y1: ay - dy * 0.5, x2: bx + off + dx * 0.5, y2: by + dy * 0.5 };
  });
}
