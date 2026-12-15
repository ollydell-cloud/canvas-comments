import { useMemo } from "react";
import type { Shape } from "../aircraft.js";
import { type SidePart, sideView } from "./aircraftShapes.js";

const CLASSES: Record<SidePart["kind"], string> = {
  far: "fill-line stroke-muted",
  body: "fill-card stroke-fg/70",
  engine: "fill-bg stroke-fg/70",
  window: "fill-muted/70 stroke-none",
  line: "fill-none stroke-fg/70",
};

/**
 * An aircraft from the side, as a schematic drawn from its proportions (sideView()), filling a box
 * `w` by `h` pixels. Decorative: the summary says what it is in words.
 */
export function AircraftSide({ shape, length, w, h }: { shape: Shape; length: number; w: number; h: number }) {
  // Roughly how many pixels a metre gets, for the windows' spacing; most aircraft are long and thin, so width decides.
  const view = useMemo(() => sideView(shape, length, (w - 8) / (length * 1.05)), [shape, length, w]);
  const { x, y, w: bw, h: bh } = view.box;
  return (
    <svg width={w} height={h} viewBox={`${x} ${y} ${bw} ${bh}`} aria-hidden="true" className="block" strokeLinejoin="round" strokeLinecap="round">
      {view.parts.map((part, i) => (
        <path key={i} d={part.d} className={CLASSES[part.kind]} strokeWidth={1.25} vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}
