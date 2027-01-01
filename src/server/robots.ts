import type { ItemPlacement } from "../shared/canvasItems.js";
import { LIMITS, type Point, type RemoteCursor, ROBOT_MARK } from "../shared/protocol.js";
import { cleanCursorPoint } from "./cursors.js";

/**
 * Robot users: pretend people on a canvas, for demos. Each moves a mouse pointer around the
 * canvas like a person would: to an item, a comment pin or open space, on a slightly curved
 * path that speeds up and slows down, sometimes overshooting and correcting, then pausing to
 * "read", now and then fidgeting or leaving the canvas for a while. About once a minute per
 * canvas, one of them goes to an open thread, types for a few seconds and replies with a canned line.
 */

/** Marks a robot user's name, before the first name: "🤖 Ada". */
export { ROBOT_MARK };

const FIRST_NAMES = [
  "Ada",
  "Bo",
  "Cleo",
  "Dex",
  "Eve",
  "Finn",
  "Gus",
  "Ivy",
  "Jo",
  "Kai",
  "Lena",
  "Max",
  "Nia",
  "Otto",
  "Pia",
  "Quinn",
  "Rex",
  "Sol",
  "Tia",
  "Uma",
  "Vic",
  "Wren",
  "Xia",
  "Yuri",
  "Zoe",
  "Abe",
  "Bea",
  "Cal",
  "Dot",
  "Eli",
  "Fay",
  "Gil",
  "Hal",
  "Ida",
  "Jay",
  "Kit",
  "Lou",
  "Mae",
  "Ned",
  "Ola",
  "Pip",
  "Ray",
  "Sue",
  "Ted",
  "Una",
  "Val",
  "Wes",
  "Yan",
  "Zed",
  "Hana",
];

/** Robot names, in order: a canvas with 3 robots has the first 3. One for each of LIMITS.robotsMax. */
export const ROBOT_NAMES = FIRST_NAMES.map((name) => `${ROBOT_MARK} ${name}`);

const LEGACY_NAMES = new Map(FIRST_NAMES.map((name) => [`Robot ${name}`, `${ROBOT_MARK} ${name}`]));

/**
 * A name as it's saved now: robots were called "Robot Ada" before release 1.20; their saved
 * comments and history entries are renamed to "🤖 Ada" when loaded. Any other name is unchanged.
 */
export function currentName(name: string): string {
  return LEGACY_NAMES.get(name) ?? name;
}

/** Where on a canvas a robot may go: its items and its open threads' pins. */
export interface Area {
  items: readonly ItemPlacement[];
  pins: readonly Point[];
}

type Plan =
  /** Along a quadratic curve from → via → to; `next` is a correction after an overshoot. */
  | { kind: "move"; from: Point; via: Point; to: Point; start: number; duration: number; next: Point | null }
  | { kind: "rest"; at: Point; until: number }
  | { kind: "away"; until: number };

/** A random number in [min, max). */
const between = (random: () => number, min: number, max: number) => min + random() * (max - min);
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

/** Minimum-jerk profile: how far along (0–1) a hand is at time t (0–1); it starts and stops smoothly. */
export function minimumJerk(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c * c * c * (10 - 15 * c + 6 * c * c);
}

/** A point on the quadratic Bézier curve a → b → c at s (0–1). */
export function bezier(a: Point, b: Point, c: Point, s: number): Point {
  const u = 1 - s;
  return { x: u * u * a.x + 2 * u * s * b.x + s * s * c.x, y: u * u * a.y + 2 * u * s * b.y + s * s * c.y };
}

/**
 * How long a move takes, by Fitts's law: longer for longer distances, but less than in
 * proportion, as for a hand. Between 250 ms and 1.8 s.
 */
export function moveDuration(random: () => number, length: number): number {
  return Math.min(1800, Math.max(250, (230 + 150 * Math.log2(1 + length / 30)) * between(random, 0.85, 1.25)));
}

/** The box robots stay in: the items and pins with a margin, or a screen-sized box on an empty canvas. */
export function boundsOf(area: Area): { x: number; y: number; w: number; h: number } {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const i of area.items) {
    xs.push(i.x, i.x + i.w);
    ys.push(i.y, i.y + i.h);
  }
  for (const p of area.pins) {
    xs.push(p.x);
    ys.push(p.y);
  }
  if (!xs.length) return { x: -400, y: -250, w: 800, h: 500 };
  const margin = 120;
  const x = Math.min(...xs) - margin;
  const y = Math.min(...ys) - margin;
  return { x, y, w: Math.max(...xs) + margin - x, h: Math.max(...ys) + margin - y };
}

/** Somewhere to go next: on an item, by a pin, or in open space; usually the nearest of a few. */
export function pickTarget(random: () => number, area: Area, from: Point): Point {
  const one = (): Point => {
    const r = random();
    if (r < 0.55 && area.items.length) {
      const i = area.items[Math.floor(random() * area.items.length)]!;
      return { x: i.x + i.w * between(random, 0.15, 0.85), y: i.y + i.h * between(random, 0.15, 0.85) };
    }
    if (r < 0.8 && area.pins.length) {
      // A pin's anchor is its bottom-left tip; the pin itself is just above it.
      const p = area.pins[Math.floor(random() * area.pins.length)]!;
      return { x: p.x + between(random, 0, 16), y: p.y - between(random, 4, 24) };
    }
    const b = boundsOf(area);
    return { x: b.x + random() * b.w, y: b.y + random() * b.h };
  };
  const candidates = [one(), one(), one()];
  // People mostly look at what's near: the nearest of three, more often than not.
  if (random() < 0.6) return candidates.reduce((best, c) => (distance(from, c) < distance(from, best) ? c : best));
  return candidates[0]!;
}

/** One robot's hand: call `at(now)` as time passes for where its pointer is (null: off the canvas). */
export class RobotHand {
  private plan: Plan;
  private last: Point;
  /** After the current move, rest this long instead of a random pause (a visit). */
  private hold: number | null = null;
  /** When a visit's move ended, so the robot is there; null while on the way or not visiting. */
  arrivedAt: number | null = null;

  constructor(
    private readonly random: () => number,
    private readonly area: () => Area,
    now: number,
  ) {
    const b = boundsOf(area());
    this.last = { x: b.x + random() * b.w, y: b.y + random() * b.h };
    // Arrive one by one, not all at once.
    this.plan = { kind: "away", until: now + between(random, 300, 3000) };
  }

  at(now: number): Point | null {
    // Several plans can end between two calls (a long pause in the timer): catch up.
    for (let i = 0; i < 10; i++) {
      const p = this.plan;
      if (p.kind === "away") {
        if (now < p.until) return null;
        this.startMove(this.enterPoint(), now);
        continue;
      }
      if (p.kind === "rest") {
        if (now < p.until) return p.at;
        this.afterRest(p.at, now);
        continue;
      }
      const t = (now - p.start) / p.duration;
      if (t < 1) return (this.last = bezier(p.from, p.via, p.to, minimumJerk(t)));
      this.last = p.to;
      const end = p.start + p.duration;
      if (p.next) {
        this.startMove(p.to, end, p.next, true);
      } else if (this.hold !== null) {
        this.plan = { kind: "rest", at: p.to, until: end + this.hold };
        this.arrivedAt = end;
        this.hold = null;
      } else {
        this.plan = { kind: "rest", at: p.to, until: end + this.restLength() };
      }
    }
    return this.plan.kind === "away" ? null : this.last;
  }

  /**
   * Goes to `to` now, from wherever the pointer is (or in from an edge, if it's off the canvas),
   * and stays there for `stay` ms. `arrivedAt` says when it got there.
   */
  visit(to: Point, now: number, stay: number): void {
    const from = this.at(now) ?? this.enterPoint();
    this.startMove(from, now, to);
    this.hold = stay;
    this.arrivedAt = null;
  }

  /** Mostly short pauses, sometimes a long one, as when reading. */
  private restLength(): number {
    return this.random() < 0.12 ? between(this.random, 4000, 9000) : between(this.random, 500, 3500);
  }

  private afterRest(at: Point, now: number): void {
    const r = this.random();
    if (r < 0.04) {
      this.plan = { kind: "away", until: now + between(this.random, 3000, 12000) };
    } else if (r < 0.3) {
      // Fidget: a small nudge.
      const angle = this.random() * Math.PI * 2;
      const length = between(this.random, 12, 45);
      this.startMove(at, now, { x: at.x + Math.cos(angle) * length, y: at.y + Math.sin(angle) * length });
    } else {
      this.startMove(at, now, pickTarget(this.random, this.area(), at));
    }
  }

  /** Coming back: from just inside an edge of the area. */
  private enterPoint(): Point {
    const b = boundsOf(this.area());
    const side = Math.floor(this.random() * 4);
    const along = this.random();
    return side === 0
      ? { x: b.x, y: b.y + along * b.h }
      : side === 1
        ? { x: b.x + b.w, y: b.y + along * b.h }
        : side === 2
          ? { x: b.x + along * b.w, y: b.y }
          : { x: b.x + along * b.w, y: b.y + b.h };
  }

  /**
   * Starts a move from `from` to `to` (a new target when not given). Long moves sometimes
   * overshoot a little and correct (`correction`: this is that short second move).
   */
  private startMove(from: Point, start: number, to?: Point, correction = false): void {
    const target = to ?? pickTarget(this.random, this.area(), from);
    const length = distance(from, target);
    let end = target;
    let next: Point | null = null;
    if (!correction && length > 150 && this.random() < 0.25) {
      const over = between(this.random, 0.03, 0.08);
      end = { x: target.x + (target.x - from.x) * over, y: target.y + (target.y - from.y) * over };
      next = target;
    }
    // Hands move in gentle arcs, not straight lines: bend the path to one side.
    const bend = correction ? 0 : between(this.random, -0.2, 0.2) * length;
    const mid = { x: (from.x + end.x) / 2, y: (from.y + end.y) / 2 };
    const via = length ? { x: mid.x - ((end.y - from.y) / length) * bend, y: mid.y + ((end.x - from.x) / length) * bend } : mid;
    const duration = correction ? between(this.random, 120, 260) : moveDuration(this.random, length);
    this.plan = { kind: "move", from, via, to: end, start, duration, next };
    this.last = from;
  }
}

/** The gap between robot comments on one canvas: at least a minute. */
export const COMMENT_GAP = { min: 60_000, max: 90_000 };
/** The first comment comes sooner, so a demo shows it. */
export const FIRST_COMMENT = { min: 15_000, max: 30_000 };

/** How long a robot "types" a line: about 55 ms a character, between 2.5 and 7 seconds. */
export function typingTime(body: string): number {
  return Math.min(7000, Math.max(2500, body.length * 55));
}

/** A line not yet said in the thread, if there is one. */
export function pickLine(random: () => number, lines: readonly string[], said: readonly string[]): string {
  const fresh = lines.filter((l) => !said.includes(l));
  const from = fresh.length ? fresh : lines;
  return from[Math.floor(random() * from.length)]!;
}

/** An open thread a robot may reply to: its pin, and what has been said in it. */
export interface OpenThread {
  id: string;
  anchor: Point;
  said: readonly string[];
}

/** What robots need from the server to talk; without it they only move. */
export interface Conversation {
  /** Threads the robots may reply to on a canvas: open ones, none on a locked canvas. */
  threads(canvasId: string): OpenThread[];
  /** What they may say there. */
  lines(canvasId: string): readonly string[];
  /** A robot started (threadId) or stopped (null) typing. */
  typing(canvasId: string, author: string, threadId: string | null): void;
  /** A robot's reply, added like anyone's (the server checks the thread can still take it). */
  reply(canvasId: string, author: string, threadId: string, body: string): void;
}

type Talk =
  | { phase: "idle"; nextAt: number }
  /** A robot is on its way to the thread's pin. */
  | { phase: "going"; robot: number; threadId: string; body: string; giveUpAt: number }
  | { phase: "typing"; robot: number; threadId: string; body: string; until: number };

interface Session {
  hands: RobotHand[];
  /** Each robot's last position sent, to send only changes. */
  sent: (Point | null)[];
  talk: Talk;
}

/**
 * Runs the robots of the canvases someone is watching. One timer for all, every
 * LIMITS.cursorIntervalMs (as often as a person's browser sends), only while any run.
 */
export class Robots {
  private readonly sessions = new Map<string, Session>();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly options: {
      /** Robots' pointers that moved or left, all of a canvas's at once (one message, however many robots). */
      emit: (canvasId: string, cursors: { id: string; author: string; at: Point | null }[]) => void;
      /** Where a canvas's robots may go; asked whenever one picks a new target. */
      area: (canvasId: string) => Area;
      /** For robots that reply to threads. */
      conversation?: Conversation;
      now?: () => number;
      random?: () => number;
    },
  ) {}

  /**
   * Starts or stops a canvas's robots: `count` of them while `watched` (someone is on it).
   * True if who's online changed.
   */
  set(canvasId: string, count: number, watched: boolean): boolean {
    const want = watched ? Math.min(Math.max(0, Math.floor(count)), LIMITS.robotsMax) : 0;
    const session = this.sessions.get(canvasId);
    if ((session?.hands.length ?? 0) === want) return false;
    if (session) this.stop(canvasId);
    if (want === 0) return true;
    const now = this.now();
    const random = this.options.random ?? Math.random;
    const hands = Array.from({ length: want }, () => new RobotHand(random, () => this.options.area(canvasId), now));
    this.sessions.set(canvasId, {
      hands,
      sent: hands.map(() => null),
      talk: { phase: "idle", nextAt: now + between(random, FIRST_COMMENT.min, FIRST_COMMENT.max) },
    });
    this.timer ??= setInterval(() => this.tick(), LIMITS.cursorIntervalMs);
    this.timer.unref?.();
    return true;
  }

  /** Stops a canvas's robots, hiding their pointers. True if any were running. */
  stop(canvasId: string): boolean {
    const session = this.sessions.get(canvasId);
    if (!session) return false;
    this.sessions.delete(canvasId);
    if (session.talk.phase === "typing") this.options.conversation?.typing(canvasId, ROBOT_NAMES[session.talk.robot]!, null);
    const leaving = session.sent.flatMap((at, i) => (at ? [{ id: robotId(i), author: ROBOT_NAMES[i]!, at: null }] : []));
    if (leaving.length) this.options.emit(canvasId, leaving);
    if (!this.sessions.size && this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    return true;
  }

  /** The names of a canvas's running robots. */
  namesOn(canvasId: string): string[] {
    return ROBOT_NAMES.slice(0, this.sessions.get(canvasId)?.hands.length ?? 0);
  }

  /** Where a canvas's robots' pointers are now, for someone joining. */
  cursorsOn(canvasId: string): RemoteCursor[] {
    const session = this.sessions.get(canvasId);
    if (!session) return [];
    return session.sent.flatMap((at, i) => (at ? [{ id: robotId(i), author: ROBOT_NAMES[i]!, ...at }] : []));
  }

  /** Moves every running robot, and sends the pointers that moved. */
  tick(): void {
    const now = this.now();
    for (const [canvasId, session] of this.sessions) {
      const moved: { id: string; author: string; at: Point | null }[] = [];
      session.hands.forEach((hand, i) => {
        const raw = hand.at(now);
        const at = raw && cleanCursorPoint(raw);
        const before = session.sent[i];
        if (at === before || (at && before && at.x === before.x && at.y === before.y)) return;
        session.sent[i] = at;
        moved.push({ id: robotId(i), author: ROBOT_NAMES[i]!, at });
      });
      if (moved.length) this.options.emit(canvasId, moved);
      this.converse(canvasId, session, now);
    }
  }

  /**
   * Robot comments, one at a time per canvas: when it's time, a robot goes to an open thread's
   * pin, types there for a while, then replies. If the thread closes meanwhile, it gives up.
   */
  private converse(canvasId: string, session: Session, now: number): void {
    const conversation = this.options.conversation;
    if (!conversation) return;
    const random = this.options.random ?? Math.random;
    const talk = session.talk;
    const later = (gap: { min: number; max: number }) => (session.talk = { phase: "idle", nextAt: now + between(random, gap.min, gap.max) });

    if (talk.phase === "idle") {
      if (now < talk.nextAt) return;
      const threads = conversation.threads(canvasId);
      if (!threads.length) return void later({ min: 10_000, max: 20_000 }); // look again soon
      const thread = threads[Math.floor(random() * threads.length)]!;
      const robot = Math.floor(random() * session.hands.length);
      const body = pickLine(random, conversation.lines(canvasId), thread.said);
      // Next to the pin, where a person's pointer would be while they type in its card.
      const spot = { x: thread.anchor.x + between(random, 6, 18), y: thread.anchor.y - between(random, 8, 22) };
      session.hands[robot]!.visit(spot, now, typingTime(body) + between(random, 1500, 3000));
      session.talk = { phase: "going", robot, threadId: thread.id, body, giveUpAt: now + 10_000 };
      return;
    }

    const author = ROBOT_NAMES[talk.robot]!;
    const stillOpen = conversation.threads(canvasId).some((t) => t.id === talk.threadId);
    if (!stillOpen) {
      if (talk.phase === "typing") conversation.typing(canvasId, author, null);
      return void later({ min: 10_000, max: 20_000 });
    }

    if (talk.phase === "going") {
      const arrived = session.hands[talk.robot]!.arrivedAt;
      if (arrived !== null && now >= arrived) {
        conversation.typing(canvasId, author, talk.threadId);
        session.talk = { phase: "typing", robot: talk.robot, threadId: talk.threadId, body: talk.body, until: now + typingTime(talk.body) };
      } else if (now >= talk.giveUpAt) {
        later({ min: 10_000, max: 20_000 });
      }
      return;
    }

    if (now < talk.until) return;
    conversation.typing(canvasId, author, null);
    conversation.reply(canvasId, author, talk.threadId, talk.body);
    later(COMMENT_GAP);
  }

  stopAll(): void {
    // Deleting from a Map while iterating it is safe: entries not yet visited are still visited.
    for (const canvasId of this.sessions.keys()) this.stop(canvasId);
  }

  private now(): number {
    return (this.options.now ?? Date.now)();
  }
}

/** Robot cursor ids: "r" and a number, unlike people's connection ids ("c…"). */
const robotId = (i: number) => `r${i + 1}`;
