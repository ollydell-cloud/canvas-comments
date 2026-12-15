import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Airport } from "../shared/airports.js";
import { airportFeedId } from "../shared/protocol.js";
import { type City, citiesOf, countryName, groupNear } from "./airports.js";
import { useConfig } from "./config.js";
import { Link, widgetPath } from "./route.js";
import { useTheme } from "./theme.js";
import { staticMap, worldX, worldY } from "./canvas/widgetDraw.js";

/** The latitudes shown: from north of Anchorage and Reykjavik to south of Auckland and Santiago, not the poles. */
const NORTH = 72;
const SOUTH = -52;
/** The world's width at zoom 0, in Web Mercator's units (worldX()). */
const WORLD = 256;
/** The most zoomed-in world asked for: zoom 2, 1024 pixels wide, enough for a wide page (shown a little larger). */
const MAX_ZOOM = 2;

const TOP = worldY(NORTH);
const SPAN = worldY(SOUTH) - TOP;
/** The map's height as a share of its width. */
const ASPECT = SPAN / WORLD;

/** Dots closer than this (pixels) are one dot, which lists all their airports: each is a 20 px target. */
const DOT_ROOM = 14;

/** A city and where it is on the map, as percentages of its width and height. */
type Placed = City & { x: number; y: number };
const placed = (c: City): Placed => ({ ...c, x: (worldX(c.lon) / WORLD) * 100, y: ((worldY(c.lat) - TOP) / SPAN) * 100 });

/** A dot: one city or more, too close together at this size to tell apart, where the first is. */
interface Dot {
  id: string;
  cities: Placed[];
  airports: Airport[];
  x: number;
  y: number;
}

/**
 * A map of the world with a dot on each city in `airports` (citiesOf()), named on hover or focus. A
 * dot with one airport is a link to its aircraft feed's page. A city with several airports, or cities
 * too close together at the map's width to tell apart (groupNear(), DOT_ROOM), share a button that
 * opens a list of their airports to choose from (Escape or a click elsewhere closes it).
 *
 * The map is a Google Maps Static API image of the world when the server has a Maps key (one image,
 * for the page's width and theme), else a plain background. The image is the whole world from east
 * to west, asked for at the smallest whole zoom at least as wide as the map (up to MAX_ZOOM) and
 * stretched to fit; the dots are placed in percentages, so they follow.
 */
export function AirportMap({ airports }: { airports: Airport[] }) {
  const { googleMapsKey } = useConfig();
  const theme = useTheme();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hovered, setHovered] = useState<string | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // An open list closes on Escape or a click outside the map.
  useEffect(() => {
    if (!opened) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpened(null);
    };
    document.addEventListener("keydown", close);
    document.addEventListener("pointerdown", close);
    return () => {
      document.removeEventListener("keydown", close);
      document.removeEventListener("pointerdown", close);
    };
  }, [opened]);

  // The zoom changes only past a power of two, so resizing seldom asks for another image.
  const zoom = width > 0 ? Math.min(MAX_ZOOM, Math.max(0, Math.ceil(Math.log2(width / WORLD)))) : null;
  const image =
    googleMapsKey && zoom !== null
      ? staticMap({ lat: latitudeAt(TOP + SPAN / 2), lon: 0, zoom }, WORLD * 2 ** zoom, Math.round(SPAN * 2 ** zoom), googleMapsKey, theme === "dark")
      : null;
  const showing = image !== null && loaded === image.url && failed !== image.url;

  const height = width * ASPECT;
  const inPixels = citiesOf(airports).map((c) => {
    const p = placed(c);
    return { city: p, x: (p.x / 100) * width, y: (p.y / 100) * height };
  });
  const dots: Dot[] = groupNear(inPixels, width > 0 ? DOT_ROOM : 0).map((group) => {
    const cities = group.map((g) => g.city);
    return { id: cities.map((c) => c.id).join(";"), cities, airports: cities.flatMap((c) => c.airports), x: cities[0]!.x, y: cities[0]!.y };
  });
  const open = dots.find((d) => d.id === opened);
  const label = open ? null : dots.find((d) => d.id === hovered);
  return (
    <div
      ref={box}
      className="relative w-full rounded-[10px] border border-line bg-accent/5"
      style={{ aspectRatio: `${1 / ASPECT}` }}
      onPointerLeave={() => setHovered(null)}
    >
      {image && failed !== image.url && (
        <img
          src={image.url}
          alt=""
          className={`absolute inset-0 size-full rounded-[10px] transition-opacity ${showing ? "opacity-100" : "opacity-0"}`}
          onLoad={() => setLoaded(image.url)}
          onError={() => setFailed(image.url)}
          draggable={false}
        />
      )}
      <ul aria-label="Airports on the map">
        {dots.map((d) => {
          const on = hovered === d.id || opened === d.id;
          const marker = {
            className:
              "absolute grid size-5 -translate-x-1/2 -translate-y-1/2 cursor-pointer place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-accent",
            style: { left: `${d.x}%`, top: `${d.y}%`, zIndex: on ? 2 : 1 },
            onPointerEnter: () => setHovered(d.id),
            onFocus: () => setHovered(d.id),
            onBlur: () => setHovered((h) => (h === d.id ? null : h)),
          };
          const many = d.airports.length > 1;
          const dot = (
            <span
              aria-hidden="true"
              className={`block rounded-full border-2 border-card bg-accent shadow-[0_0_0_1px_rgb(0_0_0/0.15)] transition-[width,height] ${on ? "size-3.5" : many ? "size-3" : "size-2.5"}`}
            />
          );
          const only = many ? null : d.airports[0]!;
          return (
            <li key={d.id}>
              {only ? (
                <Link
                  href={widgetPath(airportFeedId(only.code))}
                  aria-label={`Aircraft near ${only.city} (${only.code}), ${countryName(only.country)}`}
                  {...marker}
                >
                  {dot}
                </Link>
              ) : (
                <button
                  type="button"
                  aria-label={`${d.cities.length === 1 ? dotName(d) : d.cities.map((c) => c.city).join(", ")}: ${d.airports.length} airports`}
                  aria-expanded={opened === d.id}
                  onClick={() => setOpened((o) => (o === d.id ? null : d.id))}
                  {...marker}
                >
                  {dot}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {label && (
        <MapCard dot={label} hidden>
          {label.airports.map((a) => (
            <AirportLine key={a.code} airport={a} withCity={label.cities.length > 1} />
          ))}
        </MapCard>
      )}
      {open && (
        <MapCard dot={open}>
          <ul className="mt-0.5 flex max-h-56 flex-col overflow-y-auto">
            {open.airports.map((a) => (
              <li key={a.code}>
                <Link
                  href={widgetPath(airportFeedId(a.code))}
                  className="-mx-1 block rounded px-1 py-0.5 hover:bg-bg/20 focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <AirportLine airport={a} withCity={open.cities.length > 1} />
                </Link>
              </li>
            ))}
          </ul>
        </MapCard>
      )}
    </div>
  );
}

/** A dot's name: its city and country, or its cities ("London, Manchester"; the first three of more). */
function dotName(d: Dot): string {
  if (d.cities.length === 1) return `${d.cities[0]!.city}, ${countryName(d.cities[0]!.country)}`;
  const names = d.cities.map((c) => c.city);
  return names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", ");
}

/** An airport in a dot's tip or list: its code and name, and its city when the dot has several. */
function AirportLine({ airport, withCity }: { airport: Airport; withCity: boolean }) {
  return (
    <div className="flex gap-1.5">
      <span className="font-semibold">{airport.code}</span>
      <span className="opacity-75">{withCity ? `${airport.city} · ${airport.name}` : airport.name}</span>
    </div>
  );
}

/**
 * A dot's name and its airports, beside it, starting from it on the map's left and right thirds so it
 * stays on screen: a tip on hover or focus (`hidden` from screen readers, which hear the dot's own
 * name), or the list a dot opened.
 */
function MapCard({ dot, hidden = false, children }: { dot: Dot; hidden?: boolean; children: ReactNode }) {
  const align = dot.x < 35 ? "-translate-x-3" : dot.x > 65 ? "-translate-x-[calc(100%-12px)]" : "-translate-x-1/2";
  const below = dot.y < 30;
  return (
    <div
      aria-hidden={hidden || undefined}
      className={`absolute z-10 w-max max-w-72 rounded-md bg-fg px-2 py-1 text-xs text-bg shadow-lg ${hidden ? "pointer-events-none" : ""} ${align} ${below ? "translate-y-3" : "-translate-y-[calc(100%+12px)]"}`}
      style={{ left: `${dot.x}%`, top: `${dot.y}%` }}
    >
      <div>{dotName(dot)}</div>
      {children}
    </div>
  );
}

/** The latitude at y on the world at zoom 0 (the inverse of worldY()). */
function latitudeAt(y: number): number {
  return (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / WORLD))) * 180) / Math.PI;
}
