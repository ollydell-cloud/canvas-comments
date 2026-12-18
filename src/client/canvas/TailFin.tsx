import { useId } from "react";
import type { Airline } from "../aircraft.js";
import { TAIL_SVGS } from "./tailSvgs.js";

/** A swept fin in a 36 × 36 box, its root along the bottom. */
const FIN = "M4 34 L18.5 5.5 Q20 3 23 3 L32 3 L28.5 34 Z";

/**
 * An airline's tail fin in its colours (`tail`: the fin's colour, then bands across it, parallel to
 * its leading edge), with a thin outline so a white fin shows on a white card. An airline whose
 * colours aren't known gets a plain fin. An airline with a drawing in Soaring Symbols (`TAIL_SVGS`)
 * shows that instead.
 */
export function TailFin({ airline, size = 36 }: { airline: Airline; size?: number }) {
  const clip = useId();
  if (TAIL_SVGS.has(airline.code)) {
    return <img src={`/tails/${airline.code}.svg`} alt="" width={size} height={size} className="shrink-0" />;
  }
  const [fin, ...bands] = airline.tail ?? [];
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" aria-hidden="true" className="shrink-0">
      <clipPath id={clip}>
        <path d={FIN} />
      </clipPath>
      <path d={FIN} className={fin ? undefined : "fill-line"} fill={fin} />
      <g clipPath={`url(#${clip})`}>
        {bands.map((colour, i) => {
          // Bands side by side across the fin's middle, each 4.5 units wide.
          const x = 12 + i * 4.5 - ((bands.length - 1) * 4.5) / 2;
          return <line key={i} x1={x} y1={38} x2={x + 19} y2={0} stroke={colour} strokeWidth={4.5} />;
        })}
      </g>
      <path d={FIN} fill="none" className="stroke-line" strokeWidth={1} strokeLinejoin="round" />
    </svg>
  );
}
