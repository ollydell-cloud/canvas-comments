import { describe, expect, it } from "vitest";
import {
  type Area,
  type Conversation,
  type OpenThread,
  ROBOT_NAMES,
  RobotHand,
  Robots,
  bezier,
  boundsOf,
  minimumJerk,
  moveDuration,
  pickLine,
  pickTarget,
  typingTime,
} from "./robots.js";
import { robotLines } from "./robotLines.js";
import { CANVAS_TEMPLATES, LIMITS } from "../shared/protocol.js";

/** A repeatable random source (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const AREA: Area = {
  items: [
    { id: "a", x: -400, y: -200, w: 200, h: 200 },
    { id: "b", x: 100, y: 0, w: 300, h: 150 },
  ],
  pins: [{ x: 0, y: 300 }],
};

describe("movement curves", () => {
  it("minimum jerk starts at 0, ends at 1, is halfway at the middle, and never goes backwards", () => {
    expect(minimumJerk(0)).toBe(0);
    expect(minimumJerk(1)).toBe(1);
    expect(minimumJerk(0.5)).toBeCloseTo(0.5);
    for (let t = 0; t < 1; t += 0.01) expect(minimumJerk(t + 0.01)).toBeGreaterThanOrEqual(minimumJerk(t));
    expect(minimumJerk(-1)).toBe(0);
    expect(minimumJerk(2)).toBe(1);
  });

  it("starts and ends slowly: little distance in the first and last tenth", () => {
    expect(minimumJerk(0.1)).toBeLessThan(0.01);
    expect(1 - minimumJerk(0.9)).toBeLessThan(0.01);
  });

  it("the curve runs from its first point to its last", () => {
    const a = { x: 0, y: 0 };
    const c = { x: 100, y: 50 };
    expect(bezier(a, { x: 50, y: -40 }, c, 0)).toEqual(a);
    expect(bezier(a, { x: 50, y: -40 }, c, 1)).toEqual(c);
  });

  it("longer moves take longer, but less than in proportion, within 250 ms to 1.8 s", () => {
    const mid = () => 0.5;
    const short = moveDuration(mid, 50);
    const long = moveDuration(mid, 800);
    expect(long).toBeGreaterThan(short);
    expect(long / short).toBeLessThan(800 / 50);
    expect(moveDuration(() => 0, 0)).toBe(250);
    expect(moveDuration(() => 0.999, 1e9)).toBe(1800);
  });
});

describe("where robots go", () => {
  it("stays in the items and pins, with a margin; a box on an empty canvas", () => {
    expect(boundsOf(AREA)).toEqual({ x: -520, y: -320, w: 1040, h: 740 });
    expect(boundsOf({ items: [], pins: [] })).toEqual({ x: -400, y: -250, w: 800, h: 500 });
  });

  it("picks targets inside the bounds, often on items or by pins", () => {
    const random = seeded(1);
    const b = boundsOf(AREA);
    let onSomething = 0;
    for (let i = 0; i < 500; i++) {
      const t = pickTarget(random, AREA, { x: 0, y: 0 });
      expect(t.x).toBeGreaterThanOrEqual(b.x);
      expect(t.x).toBeLessThanOrEqual(b.x + b.w);
      expect(t.y).toBeGreaterThanOrEqual(b.y);
      expect(t.y).toBeLessThanOrEqual(b.y + b.h);
      const onItem = AREA.items.some((it) => t.x >= it.x && t.x <= it.x + it.w && t.y >= it.y && t.y <= it.y + it.h);
      const byPin = Math.hypot(t.x - 0, t.y - 300) < 40;
      if (onItem || byPin) onSomething++;
    }
    expect(onSomething / 500).toBeGreaterThan(0.6);
  });
});

describe("RobotHand", () => {
  /** Runs a hand for `seconds`, sampled every 50 ms. */
  function run(seed: number, seconds: number) {
    const hand = new RobotHand(seeded(seed), () => AREA, 0);
    const samples: ({ x: number; y: number } | null)[] = [];
    for (let t = 0; t <= seconds * 1000; t += 50) samples.push(hand.at(t));
    return samples;
  }

  it("starts off the canvas, then arrives within 3 s", () => {
    const samples = run(2, 5);
    expect(samples[0]).toBeNull();
    expect(samples.slice(0, 61).some((p) => p !== null)).toBe(true);
  });

  it("moves smoothly: no jumps between samples while on the canvas", () => {
    for (const seed of [3, 4, 5]) {
      const samples = run(seed, 120);
      for (let i = 1; i < samples.length; i++) {
        const a = samples[i - 1];
        const b = samples[i];
        if (!a || !b) continue;
        // At most about 1.9 world units per ms at the peak of a fast move: under 100 per 50 ms.
        expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeLessThan(100);
      }
    }
  });

  it("both moves and pauses", () => {
    const samples = run(6, 120).filter((p) => p !== null);
    let still = 0;
    for (let i = 1; i < samples.length; i++) if (samples[i]!.x === samples[i - 1]!.x && samples[i]!.y === samples[i - 1]!.y) still++;
    const share = still / samples.length;
    expect(share).toBeGreaterThan(0.3);
    expect(share).toBeLessThan(0.9);
  });

  it("stays near the area", () => {
    const b = boundsOf(AREA);
    for (const p of run(7, 300)) {
      if (!p) continue;
      // Overshoots and fidgets can go a little past the edge.
      expect(p.x).toBeGreaterThan(b.x - 100);
      expect(p.x).toBeLessThan(b.x + b.w + 100);
      expect(p.y).toBeGreaterThan(b.y - 100);
      expect(p.y).toBeLessThan(b.y + b.h + 100);
    }
  });

  it("sometimes leaves the canvas, and comes back", () => {
    let left = false;
    for (const seed of [8, 9, 10, 11]) {
      const samples = run(seed, 600);
      const firstIn = samples.findIndex((p) => p !== null);
      const awayAfter = samples.slice(firstIn).findIndex((p) => p === null);
      if (awayAfter >= 0) {
        left = true;
        expect(samples.slice(firstIn + awayAfter).some((p) => p !== null)).toBe(true);
      }
    }
    expect(left).toBe(true);
  });

  it("catches up after a long gap in time", () => {
    const hand = new RobotHand(seeded(12), () => AREA, 0);
    hand.at(0);
    expect(() => hand.at(60_000)).not.toThrow();
  });
});

describe("Robots", () => {
  function setup() {
    let time = 0;
    const emitted: { canvasId: string; id: string; author: string; at: unknown }[] = [];
    const batches: number[] = [];
    const robots = new Robots({
      emit: (canvasId, moved) => {
        batches.push(moved.length);
        for (const c of moved) emitted.push({ canvasId, ...c });
      },
      area: () => AREA,
      now: () => time,
      random: seeded(13),
    });
    const advance = (ms: number) => {
      for (let t = 0; t < ms; t += 50) {
        time += 50;
        robots.tick();
      }
    };
    return { robots, emitted, batches, advance };
  }

  it("has a distinct name for each robot, up to the limit", () => {
    expect(ROBOT_NAMES).toHaveLength(LIMITS.robotsMax);
    expect(new Set(ROBOT_NAMES).size).toBe(ROBOT_NAMES.length);
    for (const name of ROBOT_NAMES) expect(name).toMatch(/^🤖 [A-Z][a-z]+$/);
  });

  it("sends all of a canvas's moves in one message per tick, however many robots", () => {
    const { robots, batches, advance } = setup();
    robots.set("c", LIMITS.robotsMax, true);
    advance(10_000);
    // 200 ticks: at most one message each, and some carry many robots.
    expect(batches.length).toBeLessThanOrEqual(200);
    expect(Math.max(...batches)).toBeGreaterThan(10);
    robots.stopAll();
  });

  it("runs a canvas's robots only while it's watched, and says when who's online changed", () => {
    const { robots } = setup();
    expect(robots.set("c", 3, false)).toBe(false);
    expect(robots.namesOn("c")).toEqual([]);
    expect(robots.set("c", 3, true)).toBe(true);
    expect(robots.namesOn("c")).toEqual(ROBOT_NAMES.slice(0, 3));
    expect(robots.set("c", 3, true)).toBe(false);
    expect(robots.set("c", 3, false)).toBe(true);
    expect(robots.namesOn("c")).toEqual([]);
    robots.stopAll();
  });

  it("caps the number of robots", () => {
    const { robots } = setup();
    robots.set("c", 999, true);
    expect(robots.namesOn("c")).toHaveLength(ROBOT_NAMES.length);
    robots.stopAll();
  });

  it("sends their pointers as they move, and lists them for someone joining", () => {
    const { robots, emitted, advance } = setup();
    robots.set("c", 2, true);
    advance(5000);
    expect(new Set(emitted.map((e) => e.author))).toEqual(new Set(["🤖 Ada", "🤖 Bo"]));
    expect(emitted.every((e) => e.canvasId === "c" && (e.id === "r1" || e.id === "r2"))).toBe(true);
    const now = robots.cursorsOn("c");
    for (const c of now) {
      const last = emitted.filter((e) => e.id === c.id).at(-1);
      expect(last?.at).toEqual({ x: c.x, y: c.y });
    }
    robots.stopAll();
  });

  it("sends only changes: nothing while a robot rests", () => {
    const { robots, emitted, advance } = setup();
    robots.set("c", 1, true);
    advance(60_000);
    // At 20 a second for a minute, sending every tick would be 1200.
    expect(emitted.length).toBeLessThan(1000);
    robots.stopAll();
  });

  it("hides the pointers when stopped", () => {
    const { robots, emitted, advance } = setup();
    robots.set("c", 2, true);
    advance(5000);
    const showing = robots.cursorsOn("c").map((c) => c.id);
    emitted.length = 0;
    expect(robots.stop("c")).toBe(true);
    expect(emitted.map((e) => [e.id, e.at])).toEqual(showing.map((id) => [id, null]));
    expect(robots.cursorsOn("c")).toEqual([]);
    expect(robots.stop("c")).toBe(false);
  });
});

describe("robot comments", () => {
  function setup(threads: OpenThread[] = [{ id: "t1", anchor: { x: 0, y: 0 }, said: [] }]) {
    let time = 0;
    const events: string[] = [];
    const replies: { author: string; threadId: string; body: string; at: number }[] = [];
    let open = threads;
    const conversation: Conversation = {
      threads: () => open,
      lines: () => ["One", "Two", "Three"],
      typing: (_c, author, threadId) => events.push(`${time} ${author} ${threadId ? `typing in ${threadId}` : "stopped"}`),
      reply: (_c, author, threadId, body) => {
        events.push(`${time} ${author} replied`);
        replies.push({ author, threadId, body, at: time });
      },
    };
    const robots = new Robots({ emit: () => {}, area: () => AREA, now: () => time, random: seeded(21), conversation });
    const advance = (ms: number) => {
      for (let t = 0; t < ms; t += 50) {
        time += 50;
        robots.tick();
      }
    };
    return { robots, events, replies, advance, close: () => (open = []), now: () => time };
  }

  it("types for a while, then replies, first within 15–30 s plus the walk and typing", () => {
    const { robots, events, replies, advance } = setup();
    robots.set("c", 2, true);
    advance(14_900);
    expect(events).toEqual([]);
    advance(60_000);
    expect(replies.length).toBe(1);
    const [typing, stopped, replied] = events;
    expect(typing).toMatch(/🤖 (Ada|Bo) typing in t1/);
    expect(stopped).toMatch(/stopped$/);
    expect(replied).toMatch(/replied$/);
    const typedFor = Number(stopped!.split(" ")[0]) - Number(typing!.split(" ")[0]);
    expect(typedFor).toBeGreaterThanOrEqual(2500);
    expect(typedFor).toBeLessThanOrEqual(7050);
    expect(["One", "Two", "Three"]).toContain(replies[0]!.body);
    robots.stopAll();
  });

  it("moves the robot's pointer to the thread's pin before typing", () => {
    const pin = { x: 300, y: 200 };
    let time = 0;
    let typingAt: { x: number; y: number } | null = null;
    const last = new Map<string, { x: number; y: number } | null>();
    const robots = new Robots({
      emit: (_c, moved) => {
        for (const cursor of moved) last.set(cursor.author, cursor.at);
      },
      area: () => AREA,
      now: () => time,
      random: seeded(22),
      conversation: {
        threads: () => [{ id: "t", anchor: pin, said: [] }],
        lines: () => ["Hi"],
        typing: (_c, author, threadId) => {
          if (threadId) typingAt = last.get(author) ?? null;
        },
        reply: () => {},
      },
    });
    robots.set("c", 1, true);
    for (; time < 60_000; time += 50) {
      robots.tick();
      if (typingAt) break;
    }
    expect(typingAt).not.toBeNull();
    expect(Math.hypot(typingAt!.x - pin.x, typingAt!.y - pin.y)).toBeLessThan(40);
    robots.stopAll();
  });

  it("leaves at least a minute between comments on a canvas", () => {
    const { robots, replies, advance } = setup();
    robots.set("c", 3, true);
    advance(10 * 60_000);
    expect(replies.length).toBeGreaterThanOrEqual(5);
    for (let i = 1; i < replies.length; i++) expect(replies[i]!.at - replies[i - 1]!.at).toBeGreaterThanOrEqual(60_000);
    robots.stopAll();
  });

  it("says nothing without open threads", () => {
    const { robots, events, advance } = setup([]);
    robots.set("c", 2, true);
    advance(5 * 60_000);
    expect(events).toEqual([]);
    robots.stopAll();
  });

  it("stops typing and gives up if the thread closes (resolved, deleted or locked)", () => {
    const { robots, events, replies, advance, close } = setup();
    robots.set("c", 1, true);
    while (!events.some((e) => e.includes("typing in"))) advance(50);
    close();
    advance(10_000);
    expect(events.at(-1)).toMatch(/stopped$/);
    expect(replies).toEqual([]);
    robots.stopAll();
  });

  it("stops typing when the robots stop (the last person left)", () => {
    const { robots, events, advance } = setup();
    robots.set("c", 1, true);
    while (!events.some((e) => e.includes("typing in"))) advance(50);
    robots.set("c", 1, false);
    expect(events.at(-1)).toMatch(/stopped$/);
  });

  it("picks a line not yet said in the thread, while there is one", () => {
    const random = seeded(23);
    for (let i = 0; i < 50; i++) expect(pickLine(random, ["a", "b", "c"], ["a", "c"])).toBe("b");
    expect(["a", "b"]).toContain(pickLine(random, ["a", "b"], ["a", "b"]));
  });

  it("types for about 55 ms a character, between 2.5 and 7 s", () => {
    expect(typingTime("hi")).toBe(2500);
    expect(typingTime("x".repeat(100))).toBe(5500);
    expect(typingTime("x".repeat(1000))).toBe(7000);
  });
});

describe("robotLines", () => {
  it.each(CANVAS_TEMPLATES)("has lines for %s, each a valid comment", (template) => {
    const lines = robotLines(template);
    expect(lines.length).toBeGreaterThan(5);
    for (const line of lines) {
      expect(line.trim()).toBe(line);
      expect(line.length).toBeGreaterThan(0);
      expect(line.length).toBeLessThanOrEqual(LIMITS.bodyMax);
    }
  });
});
