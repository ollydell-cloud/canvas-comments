import { useEffect, useEffectEvent, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { airportByCode, airportFeedId, feedInfo, nearestAirport, pointFeedId, pointName } from "../../shared/protocol.js";
import { countryName, searchAirports } from "../airports.js";
import { type Found, findMe } from "../locate.js";
import { TOUCH } from "../media.js";
import { Tooltip } from "../Tooltip.js";

const WIDTH = 288;
const MARGIN = 8;

/** A crosshair: "where I am". */
export function LocateIcon({ className = "size-3.5" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="12" cy="12" r="2" fill="currentColor" />
      <path d="M12 2v3.5M12 18.5V22M2 12h3.5M18.5 12H22" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/**
 * "Use my location": finds where the person is (findMe(): the device, else the network) and gives
 * the feed of aircraft around it, or says why it couldn't.
 */
export function UseMyLocation({ onFound, className }: { onFound: (feedId: string, found: Found) => void; className?: string }) {
  const [finding, setFinding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const find = async () => {
    setFinding(true);
    setError(null);
    const found = await findMe();
    setFinding(false);
    const feedId = "error" in found ? null : pointFeedId(found.lat, found.lon);
    if (feedId) onFound(feedId, found);
    else setError("error" in found ? found.error : "Couldn't find your location. Choose an airport instead.");
  };
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        disabled={finding}
        aria-busy={finding}
        className={
          className ??
          "flex h-8 w-full cursor-pointer items-center gap-2 rounded-md border border-line bg-card px-2 text-left text-sm text-fg hover:border-accent disabled:cursor-wait disabled:text-muted"
        }
        onClick={() => void find()}
      >
        <LocateIcon className="size-4 shrink-0 text-accent" />
        {finding ? "Finding your location…" : "Use my location"}
      </button>
      {/* Reserved, so the list below doesn't move when a message appears. */}
      <p role="status" className="min-h-0 text-xs text-muted empty:hidden">
        {error}
      </p>
      {/* DB-IP's free database (CC BY 4.0) places networks: its licence asks for this credit. */}
      <p className="text-xs text-muted">
        Network locations:{" "}
        <a href="https://db-ip.com" target="_blank" rel="noreferrer" className="text-accent hover:underline">
          IP Geolocation by DB-IP
        </a>
      </p>
    </div>
  );
}

/**
 * An aircraft widget's centre in its header: a button with the airport's code, or "Near" and the
 * nearest airport's code for a chosen point (a location feed), that opens a search of the airports
 * (AIRPORTS), by city, name, code or country, with "Use my location" above it. The list is in the
 * page, not the canvas, so it keeps its size at any zoom and the wheel scrolls it. `onPick` gets
 * the new feed: an airport's or a point's.
 */
export function AirportButton({ feedId, onPick }: { feedId: string; onPick: (feedId: string) => void }) {
  const button = useRef<HTMLButtonElement>(null);
  /** Where the list opens: below the button, or above it when there's more room there. */
  const [at, setAt] = useState<{ left: number; top?: number; bottom?: number; maxHeight: number } | null>(null);
  const info = feedInfo(feedId);
  const code = info?.airport ?? null;
  const airport = code ? airportByCode(code) : undefined;
  const centre = info?.centre ?? null;
  const near = centre ? nearestAirport(centre) : null;
  const shown = code ?? (near && near.km <= 100 ? `Near ${near.airport.code}` : "Location");
  const described = airport ? `${airport.city}, ${code}` : centre ? `around ${pointName(centre)}` : shown;

  const open = () => {
    const r = button.current!.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left = Math.max(MARGIN, Math.min(r.right - WIDTH, vw - WIDTH - MARGIN));
    const below = vh - r.bottom - MARGIN * 2;
    const above = r.top - MARGIN * 2;
    setAt(below >= 240 || below >= above ? { left, top: r.bottom + 4, maxHeight: below } : { left, bottom: vh - r.top + 4, maxHeight: above });
  };
  const close = (refocus: boolean) => {
    setAt(null);
    if (refocus) button.current?.focus({ preventScroll: true });
  };

  return (
    <>
      <Tooltip
        label="Change the airport"
        detail={airport ? `${airport.name}, ${airport.city}` : centre ? `Around ${pointName(centre)}, or use your location again` : undefined}
        side="bottom"
      >
        <button
          ref={button}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={at != null}
          aria-label={`${airport ? "Airport" : "Centre"}: ${described}. Change`}
          className="flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-line bg-card px-1.5 text-xs text-fg hover:border-accent"
          onClick={() => (at ? close(false) : open())}
        >
          {centre ? (
            <LocateIcon />
          ) : (
            <svg className="size-3.5" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 21s-6-5.4-6-10.5a6 6 0 0 1 12 0C18 15.6 12 21 12 21z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
              <circle cx="12" cy="10.5" r="2" fill="currentColor" />
            </svg>
          )}
          {shown}
          <svg className="size-3 text-muted" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </Tooltip>
      {at &&
        createPortal(
          <AirportList
            at={at}
            current={code}
            anchor={button}
            onPick={(picked) => {
              close(true);
              if (picked !== feedId) onPick(picked);
            }}
            onClose={close}
          />,
          document.body,
        )}
    </>
  );
}

interface ListProps {
  at: { left: number; top?: number; bottom?: number; maxHeight: number };
  /** The airport shown now, if it's an airport's feed. */
  current: string | null;
  anchor: React.RefObject<HTMLButtonElement | null>;
  /** The feed picked: an airport's (airportFeedId()) or the person's location's (pointFeedId()). */
  onPick: (feedId: string) => void;
  onClose: (refocus: boolean) => void;
}

/** The search box and the airports matching it: arrows move, Enter picks, Escape closes. */
function AirportList({ at, current, anchor, onPick, onClose }: ListProps) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const found = useMemo(() => searchAirports(query), [query]);
  // Nothing typed: the current airport is active. Typed: the best match.
  const [active, setActive] = useState(() =>
    Math.max(
      0,
      found.findIndex((a) => a.code === current),
    ),
  );
  const shown = Math.min(active, found.length - 1);

  // The active option stays in view; on opening, the current airport is in the middle.
  const opened = useRef(false);
  useEffect(() => {
    if (shown >= 0) document.getElementById(`${id}-${shown}`)?.scrollIntoView({ block: opened.current ? "nearest" : "center" });
    opened.current = true;
  }, [id, shown]);

  // A press or scroll outside closes it: the canvas may move, and the list would no longer be beside its widget.
  const onOutside = useEffectEvent((e: Event) => {
    const target = e.target as Node;
    if (box.current?.contains(target)) return;
    if (e.type === "pointerdown" && anchor.current?.contains(target)) return; // the button toggles it
    onClose(false);
  });
  const onResize = useEffectEvent(() => onClose(false));
  useEffect(() => {
    // A touch screen's keyboard would cover the list: there, the search box waits for a tap.
    if (!matchMedia(TOUCH).matches) input.current?.focus({ preventScroll: true });
    const outside = (e: Event) => onOutside(e);
    const resize = () => onResize();
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("wheel", outside, true);
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("wheel", outside, true);
      window.removeEventListener("resize", resize);
    };
  }, []);

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const last = found.length - 1;
    if (e.key === "ArrowDown") setActive(Math.min(last, shown + 1));
    else if (e.key === "ArrowUp") setActive(Math.max(0, shown - 1));
    else if (e.key === "PageDown") setActive(Math.min(last, shown + 8));
    else if (e.key === "PageUp") setActive(Math.max(0, shown - 8));
    else if (e.key === "Enter" && found[shown]) onPick(airportFeedId(found[shown].code));
    else if (e.key === "Escape") onClose(true);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div
      ref={box}
      role="dialog"
      aria-label="Choose an airport"
      data-no-pan
      // In a portal, React events still bubble to the widget and the canvas: they mustn't drag or select.
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className="fixed z-50 flex flex-col overflow-hidden rounded-xl border border-line bg-card shadow-xl"
      style={{ left: at.left, top: at.top, bottom: at.bottom, width: `min(${WIDTH}px, calc(100vw - ${MARGIN * 2}px))`, maxHeight: Math.min(380, at.maxHeight) }}
    >
      <div className="flex flex-col gap-2 border-b border-line p-2">
        <UseMyLocation onFound={(feedId) => onPick(feedId)} />
        <input
          ref={input}
          role="combobox"
          aria-expanded="true"
          aria-controls={`${id}-list`}
          aria-activedescendant={shown >= 0 ? `${id}-${shown}` : undefined}
          aria-autocomplete="list"
          aria-label="Search airports"
          placeholder="City, airport or code"
          autoComplete="off"
          spellCheck={false}
          className="h-8 w-full rounded-md border border-line bg-bg px-2 text-sm [@media(hover:none)_and_(pointer:coarse)]:text-base text-fg outline-none placeholder:text-muted focus:border-accent"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      <ul id={`${id}-list`} role="listbox" aria-label="Airports" className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1">
        {found.map((a, i) => (
          <li
            key={a.code}
            id={`${id}-${i}`}
            role="option"
            aria-selected={i === shown}
            className={`flex cursor-pointer items-center gap-2 px-3 py-1.5 ${i === shown ? "bg-bg" : ""}`}
            onPointerMove={() => i !== shown && setActive(i)}
            onClick={() => onPick(airportFeedId(a.code))}
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm">
                {a.city} <span className="text-muted">·</span> <span className="font-medium">{a.code}</span>
              </span>
              <span className="block truncate text-xs text-muted">
                {a.name}, {countryName(a.country)}
              </span>
            </span>
            {a.code === current && (
              <svg className="size-4 shrink-0 text-accent" viewBox="0 0 24 24" aria-label="Shown now">
                <path d="M5 12l5 5 9-10" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </li>
        ))}
        {found.length === 0 && <li className="px-3 py-3 text-sm text-muted">No airport matches “{query}”. Try a city or a three-letter code.</li>}
      </ul>
    </div>
  );
}
