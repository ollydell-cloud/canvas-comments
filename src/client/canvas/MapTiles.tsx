import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useConfig } from "../config.js";
import { useTheme } from "../theme.js";
import { MAP_CREDIT, tileZoom, tilesFor } from "./tiles.js";
import type { MapView } from "./widgetDraw.js";

/**
 * The map under a view: OpenStreetMap tiles (tilesFor()) as images, `w` × `h`, in the theme's
 * style. When the tiles' zoom or the theme changes, the last set that had loaded stays underneath,
 * scaled to the new view, until every new tile has, so the map never goes blank. `onReady` hears
 * whether a set has loaded (until then, or if they can't load, the caller can draw its own grid).
 * Without CARTO's key (`mapKey`, until the config arrives or when the server has none) there are no tiles.
 */
export function MapTiles({ view, w, h, onReady }: { view: MapView; w: number; h: number; onReady?: (ready: boolean) => void }) {
  const dark = useTheme() === "dark";
  const { mapKey } = useConfig();
  const z = tileZoom(view.zoom);
  const tiles = mapKey ? tilesFor(view, w, h, dark, mapKey, z) : [];
  // The tiles that have loaded, by address; and the last zoom and style all of whose tiles had.
  const loaded = useRef(new Set<string>());
  const [ready, setReady] = useState<{ z: number; dark: boolean } | null>(null);
  const current = ready !== null && ready.z === z && ready.dark === dark;
  const under = mapKey && ready && !current ? tilesFor(view, w, h, ready.dark, mapKey, ready.z) : [];
  const onLoad = (url: string) => {
    loaded.current.add(url);
    if (!current && tiles.every((t) => loaded.current.has(t.url))) setReady({ z, dark });
  };
  const tell = useEffectEvent((isReady: boolean) => onReady?.(isReady));
  useEffect(() => tell(ready !== null), [ready]);
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {under.map((t) => (
        <img key={`under-${t.url}`} src={t.url} crossOrigin="anonymous" alt="" draggable={false} className="absolute max-w-none" style={box(t)} />
      ))}
      {tiles.map((t) => (
        <img
          key={t.url}
          src={t.url}
          crossOrigin="anonymous"
          alt=""
          draggable={false}
          className="absolute max-w-none"
          style={box(t)}
          onLoad={() => onLoad(t.url)}
          // A tile that can't load counts as done, so the rest still replace the old set.
          onError={() => onLoad(t.url)}
        />
      ))}
    </div>
  );
}

const box = (t: { left: number; top: number; size: number }) => ({ left: t.left, top: t.top, width: t.size, height: t.size });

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
