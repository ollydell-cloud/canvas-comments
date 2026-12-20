import { describe, expect, it, vi } from "vitest";
import { CursorStore, cursorSender } from "./cursors.js";
import { AGENT_FLASH_MS } from "../shared/protocol.js";

describe("CursorStore", () => {
  it("keeps an assistant's label while it has one, and drops it when a move comes without", () => {
    const store = new CursorStore();
    store.moveAll([{ id: "a1", author: "✨ Ann's assistant", at: { x: 1, y: 2 }, status: "adding a note" }]);
    expect(store.get().get("a1")).toEqual({ id: "a1", author: "✨ Ann's assistant", x: 1, y: 2, status: "adding a note" });
    store.moveAll([{ id: "a1", author: "✨ Ann's assistant", at: { x: 1, y: 2 } }]);
    expect(store.get().get("a1")).toEqual({ id: "a1", author: "✨ Ann's assistant", x: 1, y: 2 });
  });

  it("outlines changed items for a while, telling subscribers when they show and when they go", () => {
    const later: (() => void)[] = [];
    const store = new CursorStore((fn, ms) => {
      expect(ms).toBe(AGENT_FLASH_MS);
      later.push(fn);
    });
    const listener = vi.fn();
    store.subscribe(listener);
    store.flash("✨ Ann's assistant", []);
    expect(listener).not.toHaveBeenCalled();
    store.flash("✨ Ann's assistant", [{ x: 0, y: 0, w: 200, h: 200 }]);
    store.flash("✨ Ann's assistant", [{ x: 300, y: 0, w: 200, h: 200 }]);
    expect(store.getFlashes().map((f) => f.boxes[0]!.x)).toEqual([0, 300]);
    later[0]!();
    expect(store.getFlashes().map((f) => f.boxes[0]!.x)).toEqual([300]);
    store.clear();
    expect(store.getFlashes()).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(4);
  });

  it("adds, moves and removes cursors, telling subscribers each time", () => {
    const store = new CursorStore();
    const listener = vi.fn();
    store.subscribe(listener);
    store.move("c1", "Ann", { x: 1, y: 2 });
    store.move("c1", "Ann", { x: 3, y: 4 });
    expect([...store.get().values()]).toEqual([{ id: "c1", author: "Ann", x: 3, y: 4 }]);
    store.move("c1", "Ann", null);
    expect(store.get().size).toBe(0);
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("gives a new Map after each change, and keeps it otherwise", () => {
    const store = new CursorStore();
    const empty = store.get();
    store.move("c1", "Ann", null); // not showing: nothing to do
    store.clear();
    expect(store.get()).toBe(empty);
    store.move("c1", "Ann", { x: 1, y: 2 });
    expect(store.get()).not.toBe(empty);
  });

  it("replaces all cursors on reset, and empties on clear", () => {
    const store = new CursorStore();
    store.move("c1", "Ann", { x: 1, y: 2 });
    store.reset([{ id: "c2", author: "Bob", x: 5, y: 6 }]);
    expect([...store.get().keys()]).toEqual(["c2"]);
    store.clear();
    expect(store.get().size).toBe(0);
  });

  it("applies several moves as one change", () => {
    const store = new CursorStore();
    store.move("r1", "Robot Ada", { x: 0, y: 0 });
    const listener = vi.fn();
    store.subscribe(listener);
    store.moveAll([
      { id: "r1", author: "Robot Ada", at: null },
      { id: "r2", author: "Robot Bo", at: { x: 1, y: 1 } },
      { id: "r3", author: "Robot Cleo", at: { x: 2, y: 2 } },
      { id: "r9", author: "Robot Kai", at: null }, // not showing: nothing to remove
    ]);
    expect(listener).toHaveBeenCalledTimes(1);
    expect([...store.get().keys()]).toEqual(["r2", "r3"]);
  });

  it("changes nothing for moves that change nothing", () => {
    const store = new CursorStore();
    const before = store.get();
    const listener = vi.fn();
    store.subscribe(listener);
    store.moveAll([{ id: "r1", author: "Robot Ada", at: null }]);
    store.moveAll([]);
    expect(store.get()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });

  it("stops telling a listener once unsubscribed", () => {
    const store = new CursorStore();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    unsubscribe();
    store.move("c1", "Ann", { x: 1, y: 2 });
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("cursorSender", () => {
  /** A fake clock and timer queue. */
  function setup() {
    let time = 0;
    let timer: { fn: () => void; at: number } | null = null;
    const sent: unknown[] = [];
    const sender = cursorSender(
      (at) => sent.push(at),
      50,
      () => time,
      (fn, ms) => {
        timer = { fn, at: time + ms };
        return () => (timer = null);
      },
    );
    const advance = (ms: number) => {
      time += ms;
      if (timer && timer.at <= time) {
        const { fn } = timer;
        timer = null;
        fn();
      }
    };
    return { sender, sent, advance };
  }

  it("sends the first move at once", () => {
    const { sender, sent } = setup();
    sender.move({ x: 1, y: 1 });
    expect(sent).toEqual([{ x: 1, y: 1 }]);
  });

  it("merges moves within the interval and sends the latest when it ends", () => {
    const { sender, sent, advance } = setup();
    sender.move({ x: 1, y: 1 });
    advance(10);
    sender.move({ x: 2, y: 2 });
    advance(10);
    sender.move({ x: 3, y: 3 });
    expect(sent).toHaveLength(1);
    advance(30);
    expect(sent).toEqual([
      { x: 1, y: 1 },
      { x: 3, y: 3 },
    ]);
  });

  it("sends at once again after a quiet interval", () => {
    const { sender, sent, advance } = setup();
    sender.move({ x: 1, y: 1 });
    advance(200);
    sender.move({ x: 2, y: 2 });
    expect(sent).toHaveLength(2);
  });

  it("sends leaving at once, drops a pending move, and doesn't repeat it", () => {
    const { sender, sent, advance } = setup();
    sender.move({ x: 1, y: 1 });
    sender.move({ x: 2, y: 2 }); // pending
    sender.move(null);
    sender.move(null);
    advance(100);
    expect(sent).toEqual([{ x: 1, y: 1 }, null]);
  });

  it("sends nothing for leaving when nothing was shown", () => {
    const { sender, sent } = setup();
    sender.move(null);
    expect(sent).toEqual([]);
  });

  it("drops a pending move on cancel", () => {
    const { sender, sent, advance } = setup();
    sender.move({ x: 1, y: 1 });
    sender.move({ x: 2, y: 2 });
    sender.cancel();
    advance(100);
    expect(sent).toEqual([{ x: 1, y: 1 }]);
  });
});
