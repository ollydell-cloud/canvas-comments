import { describe, expect, it } from "vitest";
import { namesOn, newByCanvas, newFor, READS_MAX, type Reads, readTo, withRead } from "./newForYou.js";
import type { Comment, Thread } from "./protocol.js";

const at = (minute: number) => `2027-01-01T10:${String(minute).padStart(2, "0")}:00.000Z`;
/** A thread with a comment a minute, from 10:01: who wrote it, and what. */
const thread = (...comments: ([string, string?] | Partial<Comment>)[]): Thread =>
  ({
    id: "t",
    canvasId: "c",
    updatedAt: at(comments.length),
    comments: comments.map((c, i) => ({
      id: `${i}`,
      body: "Hello",
      createdAt: at(i + 1),
      deleted: false,
      ...(Array.isArray(c) ? { author: c[0], ...(c[1] && { body: c[1] }) } : c),
    })),
  }) as unknown as Thread;
const NAMES = ["Ada", "Ada Lovelace", "Bo", "Eve"];
const since = (minute: number, read: Record<string, string> = {}): Reads => ({ since: at(minute), threads: read });
/** Which comments are new, by number. */
const found = (t: Thread, { me = "Ada", owner = null as string | null, reads = since(0) } = {}) => newFor(me, t, owner, NAMES, reads).map((c) => c.id);

describe("what's new for someone", () => {
  it("is what comes after they've written in a thread, by others", () => {
    expect(found(thread(["Bo"], ["Eve"], ["Ada"], ["Bo"], ["Ada"], ["Eve"]))).toEqual(["3", "5"]);
    expect(found(thread(["Bo"], ["Eve"]))).toEqual([]);
  });

  it("is a comment with their name, but not one with a longer name or their own", () => {
    expect(found(thread(["Bo", "What do you think, @ada?"], ["Eve", "I'd ask @Ada Lovelace"], ["Bo", "Ada knows"]))).toEqual(["0"]);
    expect(found(thread(["Bo", "I'd ask @Ada Lovelace"]), { me: "Ada Lovelace" })).toEqual(["0"]);
    expect(found(thread(["Ada", "Note to @Ada"]))).toEqual([]);
  });

  it("is what their own assistant answers, and what others say after it, but not somebody else's assistant alone", () => {
    expect(found(thread(["Bo"], ["Claude (for Ada)"], ["Bo"]))).toEqual(["1", "2"]);
    expect(found(thread(["Bo"], ["✨ Ada's assistant"]))).toEqual(["1"]);
    expect(found(thread(["Bo"], ["Claude (for Bo)"]))).toEqual([]);
    expect(found(thread(["Ada"], ["Claude (for Bo)"]))).toEqual(["1"]);
  });

  it("is a new thread on a canvas they made, and only its start", () => {
    expect(found(thread(["Bo"], ["Eve"]), { owner: "Ada" })).toEqual(["0"]);
    expect(found(thread(["Bo"], ["Eve"]), { owner: "Bo" })).toEqual([]);
  });

  it("isn't what's deleted, or a robot user's", () => {
    expect(found(thread(["Ada"], { author: "Bo", deleted: true }, ["🤖 Bo"], ["Bo"]))).toEqual(["3"]);
  });

  it("isn't what was there when it began for them, or what they've read", () => {
    const t = thread(["Ada"], ["Bo"], ["Eve"], ["Bo"]);
    expect(found(t, { reads: since(2) })).toEqual(["2", "3"]);
    expect(found(t, { reads: since(0, { t: at(3) }) })).toEqual(["3"]);
    expect(found(t, { reads: since(0, { t: readTo(t) }) })).toEqual([]);
    expect(found(t, { reads: since(3, { t: at(1) }) })).toEqual(["3"]);
  });
});

describe("what's new on each canvas", () => {
  const on = (canvasId: string, id: string, ...comments: Parameters<typeof thread>): Thread => ({ ...thread(...comments), id, canvasId });
  const canvases = [
    { id: "a", createdBy: "Ada" },
    { id: "b", createdBy: "Bo" },
    { id: "c", createdBy: null },
  ];
  const threads = [
    on("a", "1", ["Bo"]),
    on("a", "2", ["Ada"], ["Eve"], ["Bo"]),
    on("b", "3", ["Bo"]),
    on("c", "4", ["Eve", "Hi @Ada Lovelace"]),
    on("gone", "5", ["Bo", "@Ada"]),
  ];

  it("is added up, without canvases that have nothing", () => {
    expect(newByCanvas("Ada", canvases, threads, new Map(), since(0))).toEqual({ a: 3, c: 1 });
    expect(newByCanvas("Ada", canvases, threads, new Map(), since(0, { 1: at(1), 2: at(2) }))).toEqual({ a: 1, c: 1 });
    expect(newByCanvas("Ada", canvases, threads, new Map(), since(3))).toEqual({});
  });

  it("knows a longer name by who's there, as the canvas does", () => {
    expect(newByCanvas("Ada", canvases, threads, new Map([["c", ["Ada Lovelace"]]]), since(0))).toEqual({ a: 3 });
    expect(namesOn([on("c", "4", ["Eve"], ["🤖 Bo"], ["Claude (for Ada)"], { author: "Gone", deleted: true })], ["✨ Ada's assistant", "Cleo"], "Ada")).toEqual(
      ["Ada", "Cleo", "Eve"],
    );
  });
});

describe("marking threads read", () => {
  it("only goes forward, and gives the same object when nothing changes", () => {
    const reads = since(5, { a: at(10) });
    expect(withRead(reads, { a: at(9), b: at(4) })).toBe(reads);
    expect(withRead(reads, { a: at(12), b: at(6) })).toEqual(since(5, { a: at(12), b: at(6) }));
  });

  it("remembers the latest threads, and takes those before as read", () => {
    const time = (n: number) => new Date(Date.UTC(2027, 0, 1) + n * 1000).toISOString();
    const many = Object.fromEntries(Array.from({ length: READS_MAX + 2 }, (_, i) => [`t${i}`, time(i + 1)]));
    const reads = withRead({ since: time(0), threads: {} }, many);
    expect(Object.keys(reads.threads)).toHaveLength(READS_MAX);
    expect(reads.since).toBe(time(2));
    expect(reads.threads.t1).toBeUndefined();
    expect(reads.threads.t2).toBe(time(3));
  });
});
