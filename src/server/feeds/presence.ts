import { LIMITS } from "../../shared/protocol.js";
import { ROBOT_MARK } from "../robots.js";
import { type Clock, type FeedSource, realClock } from "./hub.js";
import type { RawEvent } from "./normalize.js";

/** Who's online now, as the server knows it: each canvas's people (robots included), and everyone elsewhere. */
export interface Presence {
  canvases: { id: string; name: string; people: readonly string[] }[];
  /** People on the dashboard or a widget's page: connected, on no canvas. */
  elsewhere: readonly string[];
}

/** The total's key and the dashboard's: a canvas with either name gets a number after it. */
export const EVERYONE = "Everyone";
export const DASHBOARD = "Dashboard";
/** How often the feed sends everyone's numbers (FEEDS: app.online's everyMs). */
export const PRESENCE_EVERY_MS = 2000;
/** Names listed in a label before "and N more". */
const NAMES_SHOWN = 3;

const isRobot = (name: string) => name.startsWith(`${ROBOT_MARK} `);

/** "Ann, Bo and 2 more", people before robots, or "no one" when empty. */
function who(names: readonly string[]): string {
  if (names.length === 0) return "no one";
  const ordered = [...names.filter((n) => !isRobot(n)), ...names.filter(isRobot)];
  const shown = ordered.slice(0, NAMES_SHOWN).join(", ");
  return names.length > NAMES_SHOWN ? `${shown} and ${names.length - NAMES_SHOWN} more` : shown;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * The feed's events for one moment: one per canvas (its name is the key, so it reads well in a
 * chart and the key menu; the label adds who's there), one for the dashboard, and one for
 * everyone. Two canvases with the same name, or named like the other two, get "(2)" and so on,
 * in the order of their ids, so a key always means the same canvas. Every canvas is sent, at 0
 * when no one's there, so the feed ranks them all.
 */
export function presenceEvents(presence: Presence, ts: number): RawEvent[] {
  const used = new Set([EVERYONE, DASHBOARD]);
  const events: RawEvent[] = [];
  const humans = new Set(presence.elsewhere);
  let robots = 0;
  for (const canvas of [...presence.canvases].sort((a, b) => a.id.localeCompare(b.id))) {
    const base = canvas.name.slice(0, LIMITS.feedKeyMax - 5).trim() || "Untitled";
    let key = base;
    for (let n = 2; used.has(key); n++) key = `${base} (${n})`;
    used.add(key);
    for (const name of canvas.people) {
      if (isRobot(name)) robots++;
      else humans.add(name);
    }
    events.push({ key, ts, payload: { value: canvas.people.length, label: `${key}: ${who(canvas.people)}` } });
  }
  events.push({ key: DASHBOARD, ts, payload: { value: presence.elsewhere.length, label: `Dashboard and widget pages: ${who(presence.elsewhere)}` } });
  const everyone = `${plural(humans.size, "person", "people")}${robots ? `, ${plural(robots, "robot", "robots")}` : ""}`;
  events.push({ key: EVERYONE, ts, payload: { value: humans.size + robots, label: `Everyone online: ${everyone}` } });
  return events;
}

/**
 * People online in this app (app.online): every PRESENCE_EVERY_MS, from `read`, which the server
 * answers from its connections and canvases. A canvas that goes away (deleted, or renamed: a new
 * key) is sent once more at 0, so it doesn't stay at its last number.
 */
export function presenceSource(read: () => Presence, { clock = realClock }: { clock?: Clock } = {}): FeedSource {
  return {
    start(emit) {
      let previous = new Set<string>();
      const send = () => {
        const ts = clock.now();
        const events = presenceEvents(read(), ts);
        const now = new Set(events.map((e) => e.key as string));
        for (const key of previous) if (!now.has(key)) events.push({ key, ts, payload: { value: 0, label: `${key}: gone` } });
        previous = now;
        emit(events);
      };
      send();
      return clock.every(PRESENCE_EVERY_MS, send);
    },
  };
}
