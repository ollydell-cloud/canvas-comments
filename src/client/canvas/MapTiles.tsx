import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useConfig } from "../config.js";
import { useTheme } from "../theme.js";
import { MAP_CREDIT, styleUrl } from "./basemap.js";
import { registerSnapshot } from "./thumbnail.js";
import { cancelMap, renderMap } from "./vectorMap.js";
import { type MapView, worldX, worldY } from "./widgetDraw.js";

/** What the canvas shows: the view and size it was drawn for. */
interface Drawn {
  view: MapView;
  w: number;
  h: number;
}

/**
 * The map under a view, `w` × `h`: CARTO's vector basemap in the theme's style, drawn by the shared
 * renderer (vectorMap.ts) into this map's own canvas. Until a new picture arrives the last one stays,
 * moved and scaled to the new view (placed()), so the map never goes blank and stays under what's
 * drawn over it. `onReady` hears whether a picture has been drawn (until then the caller can draw its
 * own grid). Without CARTO's key (`mapKey`, until the config arrives or when the server has none) there
 * is no map.
 */
export function MapTiles({ view, w, h, onReady }: { view: MapView; w: number; h: number; onReady?: (ready: boolean) => void }) {
  const dark = useTheme() === "dark";
  const { mapKey } = useConfig();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState<Drawn | null>(null);
  const { lat, lon, zoom } = view;

  useEffect(() => {
    const el = canvas.current;
    if (!el || !mapKey || w < 1 || h < 1) return;
    // Sharp when the canvas is zoomed in, as CARTO's @2x tiles were.
    const ratio = Math.min(3, Math.max(2, window.devicePixelRatio || 1));
    const at = { lat, lon, zoom };
    renderMap(el, {
      style: styleUrl(dark, mapKey),
      key: mapKey,
      view: at,
      w,
      h,
      ratio,
      draw: (picture) => {
        el.width = Math.round(w * ratio);
        el.height = Math.round(h * ratio);
        el.getContext("2d")?.drawImage(picture, 0, 0, el.width, el.height);
        setDrawn({ view: at, w, h });
      },
    });
    return () => cancelMap(el);
  }, [lat, lon, zoom, w, h, dark, mapKey]);

  // A thumbnail of the canvas waits for the first picture, then copies it.
  const hasPicture = drawn !== null;
  useEffect(() => {
    const el = canvas.current;
    if (!el || !hasPicture) return;
    return registerSnapshot(el, () => el.toDataURL());
  }, [hasPicture]);

  const tell = useEffectEvent((ready: boolean) => onReady?.(ready));
  useEffect(() => tell(hasPicture), [hasPicture]);

  if (!mapKey) return null;
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      <canvas
        ref={canvas}
        className="absolute top-0 left-0 origin-top-left"
        style={drawn ? placed(drawn, view, w, h) : { width: w, height: h, visibility: "hidden" }}
      />
    </div>
  );
}

/**
 * Where a picture drawn for one view goes in another: its top left corner, in the new view's pixels,
 * and its scale. The same once it's drawn for the view it's shown in.
 */
export function placed(drawn: Drawn, view: MapView, w: number, h: number) {
  const s = 2 ** (view.zoom - drawn.view.zoom);
  const from = 2 ** drawn.view.zoom;
  const to = 2 ** view.zoom;
  const left = (worldX(drawn.view.lon) * from - drawn.w / 2) * s - (worldX(view.lon) * to - w / 2);
  const top = (worldY(drawn.view.lat) * from - drawn.h / 2) * s - (worldY(view.lat) * to - h / 2);
  return { width: drawn.w, height: drawn.h, transform: `translate(${left}px, ${top}px) scale(${s})` };
}

/**
 * The credit OpenStreetMap's licence and CARTO's terms ask for, at the bottom right of a map: small,
 * on a translucent card, with links. `bottom` lifts it, for a map partly hidden below.
 */
export function MapCredit({ bottom = 0 }: { bottom?: number }) {
  return (
    <p
      className="absolute right-0 z-10 rounded-tl-md bg-card/80 px-1 text-[10px] leading-4 whitespace-nowrap text-muted motion-safe:transition-[bottom] motion-safe:duration-200"
      style={{ bottom }}
    >
      ©{" "}
      {MAP_CREDIT.map((c, i) => (
        <span key={c.name}>
          {i > 0 && " © "}
          <a href={c.href} target="_blank" rel="noreferrer" className="hover:text-fg hover:underline" data-no-pan>
            {c.name}
          </a>
          {c.after}
        </span>
      ))}
    </p>
  );
}
