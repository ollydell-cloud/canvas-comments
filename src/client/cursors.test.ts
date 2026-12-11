import { describe, expect, it, vi } from "vitest";
import { CursorStore, cursorSender } from "./cursors.js";

describe("CursorStore", () => {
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
