/**
 * Colour groups for map markers: a feed's points sorted into named groups by a pattern in their label
 * (a train's type, a line, a route), each drawn in its own series colour. The marker's shape still
 * says what kind of vehicle it is; the colour adds which service. Colour is never the only cue: the
 * map's key, the summary and the table name the group, and the search finds it by name.
 *
 * A feed without groups here draws every point in the first series colour, as before.
 *
 * Aircraft around an airport are grouped by airline (from the callsign, airlineFor()). An airport
 * sees dozens of airlines and there are eight colours, so the eight with the most aircraft on the
 * map get one (rankGroups()) and the rest are Other. An airline keeps its colour while it stays in
 * the eight, so colours don't swap when the counts change. The colour is the airline's own, from
 * its tail fin (the TailFin icon's colours), when one of them shows on the theme's card and isn't
 * white, black or grey; else the series colour of its slot.
 */

import { AIRCRAFT_FEED } from "../../shared/protocol.js";
import { airlineFor } from "../aircraft.js";

export interface MarkerGroup {
  /** Shown in the map's key, the summary and the table; found by the search. */
  name: string;
  /** The series colour (tokens.css, --series-1 to --series-8, from 0), fixed so a group keeps its colour whatever else is on the map; null: the muted text colour, for "Other". */
  slot: number | null;
  /** Tested against the point's label; the first group that matches wins. */
  match: RegExp;
  /** An airline's own colour for each theme, from its tail fin; null: the slot's series colour on that theme. */
  brand?: { light: string | null; dark: string | null };
}

/** The card's colour in each theme (tokens.css, --card), which markers are drawn on. */
const CARD = { light: "#ffffff", dark: "#1f1f22" };
/** How far a tail colour must stand out from the card to colour a marker: the contrast ratio. */
const MIN_CONTRAST = 2;

const channel = (c: number) => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
const luminance = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel(n >> 16) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
};
/** The WCAG contrast ratio of two #rrggbb colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** White, black and greys: they don't tell airlines apart, and grey is Other's colour. */
const neutral = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const rgb = [n >> 16, (n >> 8) & 255, n & 255];
  return Math.max(...rgb) - Math.min(...rgb) < 40;
};

/** The first of an airline's tail colours (the fin, then its bands) that isn't neutral and shows on each theme's card. */
export function brandColours(tail: readonly string[] | null): { light: string | null; dark: string | null } {
  const on = (card: string) => tail?.find((c) => !neutral(c) && contrast(c, card) >= MIN_CONTRAST) ?? null;
  return { light: on(CARD.light), dark: on(CARD.dark) };
}

/** The last group of a feed that has groups: everything the others don't match. */
const OTHER: MarkerGroup = { name: "Other", slot: null, match: /(?:)/ };

/**
 * Each feed's groups, in the order the key lists them. Labels are made by the feed's source
 * (src/server/feeds/): Finland's trains are named by type ("IC 27", "S 47", "A train",
 * "Freight 54702", "Train 27" when the type isn't known), Boston's vehicles by route ("Red",
 * "Green-B", "CR-Worcester", "Boat-F1", "Route 66").
 */
export const MARKER_GROUPS: Readonly<Record<string, readonly MarkerGroup[]>> = {
  "sim.vehicles": [1, 2, 3, 4, 5].map((n) => ({ name: `Route ${n}`, slot: n - 1, match: new RegExp(`^Route ${n}$`) })),
  "digitraffic.trains": [
    // Colours apart from each other: blue, purple, teal, pink and orange for the common ones; red only for night trains, which are few.
    { name: "InterCity", slot: 0, match: /^IC\d?\b/ },
    { name: "Pendolino", slot: 6, match: /^S\b/ },
    { name: "Night train", slot: 7, match: /^Night train\b/ },
    { name: "Commuter", slot: 2, match: /^[A-Z] train$/ },
    { name: "Regional", slot: 4, match: /^(?:H|HDM|HSM|HLV|P|PVS)\b/ },
    { name: "Freight", slot: 1, match: /^Freight\b/ },
    OTHER,
  ],
  // The lines' own colours, as near as the series colours go: Red, Orange, Blue, Green, purple Commuter Rail, yellow buses.
  "mbta.vehicles": [
    { name: "Red Line", slot: 7, match: /^(?:Red|Mattapan)$/ },
    { name: "Orange Line", slot: 1, match: /^Orange$/ },
    { name: "Blue Line", slot: 0, match: /^Blue$/ },
    { name: "Green Line", slot: 5, match: /^Green-/ },
    { name: "Commuter Rail", slot: 6, match: /^CR-/ },
    { name: "Ferry", slot: 2, match: /^Boat-/ },
    { name: "Bus", slot: 3, match: /^(?:Route |SL|CT)/ },
    OTHER,
  ],
};

/** How many airlines get a colour of their own: one per series colour. */
export const AIRLINE_COLOURS = 8;

/** Each aircraft feed's coloured airlines: airline code → slot. */
const airlineSlots = new Map<string, Map<string, number>>();
/** One group per airline and slot, so groups compare by identity. */
const airlineGroups = new Map<string, MarkerGroup>();

const isAircraft = (feedId: string) => feedId.startsWith(AIRCRAFT_FEED);

/**
 * Chooses which airlines have colours, from all the feed's aircraft (not only those a search
 * keeps, so searching doesn't recolour the map): the eight with the most; on a tie, those with
 * tail colours first (their own colours tell more), then by code. An airline
 * already coloured keeps its slot while it stays in the eight; one that joins takes a free slot.
 * Call it with every update of the feed, before groupFor(). Nothing to do for other feeds.
 */
export function rankGroups(feedId: string, labels: readonly (string | null)[]): void {
  if (!isAircraft(feedId)) return;
  const counts = new Map<string, number>();
  const tailed = new Set<string>();
  for (const label of labels) {
    const airline = airlineFor(label);
    if (!airline) continue;
    counts.set(airline.code, (counts.get(airline.code) ?? 0) + 1);
    if (airline.tail) tailed.add(airline.code);
  }
  const top = new Set(
    [...counts]
      .sort((a, b) => b[1] - a[1] || Number(tailed.has(b[0])) - Number(tailed.has(a[0])) || a[0].localeCompare(b[0]))
      .slice(0, AIRLINE_COLOURS)
      .map(([code]) => code),
  );
  const slots = airlineSlots.get(feedId) ?? new Map<string, number>();
  for (const code of slots.keys()) if (!top.has(code)) slots.delete(code);
  const used = new Set(slots.values());
  const free = Array.from({ length: AIRLINE_COLOURS }, (_, i) => i).filter((i) => !used.has(i));
  for (const code of top) if (!slots.has(code)) slots.set(code, free.shift()!);
  airlineSlots.set(feedId, slots);
}

function airlineGroup(feedId: string, label: string | null): MarkerGroup {
  const airline = airlineFor(label);
  const slot = airline ? airlineSlots.get(feedId)?.get(airline.code) : undefined;
  if (!airline || slot === undefined) return OTHER;
  const id = `${airline.code} ${slot}`;
  let group = airlineGroups.get(id);
  if (!group) airlineGroups.set(id, (group = { name: airline.name, slot, match: /(?:)/, brand: brandColours(airline.tail) }));
  return group;
}

/** The group a point is in, by its feed and label; null when the feed has no groups. */
export function groupFor(feedId: string, label: string | null): MarkerGroup | null {
  if (isAircraft(feedId)) return airlineGroup(feedId, label);
  const groups = MARKER_GROUPS[feedId];
  if (!groups) return null;
  return groups.find((g) => g.match.test(label ?? "")) ?? OTHER;
}

/**
 * The groups among `labels`, with how many of each: the map's key. In the feed's order; airlines
 * by how many, most first. Other is always last. Empty for a feed without groups.
 */
export function groupCounts(feedId: string, labels: readonly (string | null)[]): { group: MarkerGroup; count: number }[] {
  const groups = MARKER_GROUPS[feedId];
  if (!groups && !isAircraft(feedId)) return [];
  const counts = new Map<MarkerGroup, number>();
  for (const label of labels) {
    const group = groupFor(feedId, label)!;
    counts.set(group, (counts.get(group) ?? 0) + 1);
  }
  const order = groups ?? [...counts.keys()].filter((g) => g !== OTHER).sort((a, b) => counts.get(b)! - counts.get(a)! || a.name.localeCompare(b.name));
  return [...order, OTHER].filter((g, i, all) => all.indexOf(g) === i && counts.has(g)).map((group) => ({ group, count: counts.get(group)! }));
}

/** A group's colour as a CSS value: an airline's own (for the page's theme, with light-dark()), its series colour, or the muted text colour. */
export function groupColor(group: MarkerGroup | null): string {
  if (group?.slot == null) return group ? "var(--muted)" : "var(--series-1)";
  const series = `var(--series-${group.slot + 1})`;
  return group.brand ? `light-dark(${group.brand.light ?? series}, ${group.brand.dark ?? series})` : series;
}

/** A group's colour for drawing on a canvas, from the theme's colours: as groupColor(), without CSS. */
export function groupDrawColor(group: MarkerGroup | null, colors: { muted: string; series: readonly string[]; dark: boolean }): string {
  if (!group) return colors.series[0]!;
  if (group.slot === null) return colors.muted;
  return (colors.dark ? group.brand?.dark : group.brand?.light) ?? colors.series[group.slot]!;
}
