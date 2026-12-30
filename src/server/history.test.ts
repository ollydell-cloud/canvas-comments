import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Canvas, DEFAULT_CANVAS_OPTIONS, LIMITS, type Thread } from "../shared/protocol.js";
import { HistoryStore, excerpt, historyOf, newEntry, personHistory, rebuiltHistory, subjectOf } from "./history.js";

const CANVAS: Canvas = {
  id: "demo",
  name: "Demo canvas",
  template: "demo",
  createdAt: "2026-01-01T00:00:00.000Z",
  createdBy: null,
  locked: false,
  thumbnail: null,
  robots: 0,
  hiddenItems: [],
  lockedItems: [],
  colours: [],
  ...DEFAULT_CANVAS_OPTIONS,
};

const comment = (id: string, author: string, body: string, createdAt: string, extra: object = {}) => ({
  id,
  parentId: id === "c1" ? null : "c1",
  author,
  body,
  createdAt,
  editedAt: null,
  likes: [],
  deleted: false,
  ...extra,
});

const THREAD: Thread = {
  id: "t1",
  canvasId: "demo",
  createdAt: "2026-02-01T10:00:00.000Z",
  updatedAt: "2026-02-03T00:00:00.000Z",
  anchor: { objectId: null, x: 0, y: 0, zoom: 1 },
  resolved: true,
  resolvedBy: "Bob",
  resolvedAt: "2026-02-03T00:00:00.000Z",
  comments: [
    comment("c1", "Ann", "Is   this\nright?", "2026-02-01T10:00:00.000Z", { editedAt: "2026-02-01T11:00:00.000Z" }),
    comment("c2", "Bob", "Yes", "2026-02-02T00:00:00.000Z"),
    comment("c3", "Cy", "", "2026-02-02T01:00:00.000Z", { deleted: true }),
  ],
  events: [
    { type: "moved", by: "Ann", at: "2026-02-02T12:00:00.000Z" },
    { type: "resolved", by: "Bob", at: "2026-02-03T00:00:00.000Z" },
  ],
};

describe("excerpt and subjectOf", () => {
  it("quotes a comment's first words on one line, cut with an ellipsis", () => {
    expect(excerpt("  a \n\n b  ")).toBe("a b");
    const long = excerpt("x".repeat(200));
    expect(long).toHaveLength(LIMITS.historyExcerptMax);
    expect(long.endsWith("…")).toBe(true);
  });

  it("names a thread by its first comment, or 'a thread' when that's deleted", () => {
    expect(subjectOf(THREAD)).toBe("Is this right?");
    expect(subjectOf({ ...THREAD, comments: [{ ...THREAD.comments[0]!, deleted: true, body: "" }] })).toBe("a thread");
  });
});

describe("rebuiltHistory", () => {
  it("rebuilds what threads keep: creation, starts, replies, edits, moves and resolves, not deleted comments", () => {
    const entries = rebuiltHistory(CANVAS, [THREAD], null);
    expect(entries.map((e) => [e.type, e.by, e.at.slice(0, 13)])).toEqual([
      ["canvas.created", null, "2026-01-01T00"],
      ["thread.created", "Ann", "2026-02-01T10"],
      ["comment.edited", "Ann", "2026-02-01T11"],
      ["comment.added", "Bob", "2026-02-02T00"],
      ["thread.moved", "Ann", "2026-02-02T12"],
      ["thread.resolved", "Bob", "2026-02-03T00"],
    ]);
    expect(entries.every((e) => !e.recorded)).toBe(true);
    expect(entries.find((e) => e.type === "comment.added")).toMatchObject({ threadId: "t1", subject: "Is this right?", to: "Yes" });
    expect(new Set(entries.map((e) => e.id)).size).toBe(entries.length);
  });

  it("stops before recording began, so nothing is shown twice", () => {
    const entries = rebuiltHistory(CANVAS, [THREAD], "2026-02-02T00:00:00.000Z");
    expect(entries.map((e) => e.type)).toEqual(["canvas.created", "thread.created", "comment.edited"]);
  });
});

describe("personHistory", () => {
  const OTHER: Canvas = { ...CANVAS, id: "other", name: "Other", createdAt: "2026-01-05T00:00:00.000Z", createdBy: "Ann" };

  it("keeps only that person's entries, recorded and rebuilt, with their canvas, latest first", () => {
    const recorded = [
      newEntry("canvas.renamed", "Ann", { from: "Old", to: "Other" }, "2026-03-01T00:00:00.000Z"),
      newEntry("canvas.locked", "Bob", {}, "2026-03-02T00:00:00.000Z"),
    ];
    const entries = personHistory("Ann", [
      { canvas: CANVAS, threads: [THREAD], recorded: [] },
      { canvas: OTHER, threads: [], recorded },
    ]);
    expect(entries.map((e) => [e.type, e.canvasId, e.canvasName])).toEqual([
      ["canvas.renamed", "other", "Other"],
      ["thread.moved", "demo", "Demo canvas"],
      ["comment.edited", "demo", "Demo canvas"],
      ["thread.created", "demo", "Demo canvas"],
      ["canvas.created", "other", "Other"],
    ]);
    expect(entries.every((e) => e.by === "Ann")).toBe(true);
  });

  it("matches the name exactly, and nobody owns the default canvas's creation", () => {
    expect(personHistory("ann", [{ canvas: CANVAS, threads: [THREAD], recorded: [] }])).toEqual([]);
    expect(personHistory("Bob", [{ canvas: CANVAS, threads: [THREAD], recorded: [] }]).map((e) => e.type)).toEqual(["thread.resolved", "comment.added"]);
  });

  it("filters before cutting to LIMITS.historyMax, so others' activity doesn't crowd theirs out", () => {
    const busy = Array.from({ length: LIMITS.historyMax + 5 }, (_, i) =>
      newEntry("canvas.locked", "Bob", {}, new Date(Date.UTC(2026, 3, 1, 0, 0, i)).toISOString()),
    );
    const mine = newEntry("canvas.unlocked", "Ann", {}, "2026-03-01T00:00:00.000Z");
    expect(personHistory("Ann", [{ canvas: CANVAS, threads: [], recorded: [mine, ...busy] }])).toEqual([
      { ...mine, canvasId: "demo", canvasName: "Demo canvas" },
    ]);
    const many = Array.from({ length: LIMITS.historyMax + 5 }, (_, i) =>
      newEntry("canvas.locked", "Ann", {}, new Date(Date.UTC(2026, 3, 1, 0, 0, i)).toISOString()),
    );
    expect(personHistory("Ann", [{ canvas: CANVAS, threads: [], recorded: many }])).toHaveLength(LIMITS.historyMax);
  });
});

describe("historyOf", () => {
  it("merges recorded and rebuilt entries, latest first, from when recording began", () => {
    const recorded = [
      newEntry("canvas.renamed", "Ann", { from: "Old", to: "New" }, "2026-02-02T00:00:00.000Z"),
      newEntry("thread.deleted", "Bob", { threadId: "t9", subject: "Gone" }, "2026-03-01T00:00:00.000Z"),
    ];
    const { entries, since } = historyOf(CANVAS, [THREAD], recorded);
    expect(since).toBe("2026-02-02T00:00:00.000Z");
    expect(entries.map((e) => [e.type, e.recorded])).toEqual([
      ["thread.deleted", true],
      ["canvas.renamed", true],
      ["comment.edited", false],
      ["thread.created", false],
      ["canvas.created", false],
    ]);
  });

  it("sends at most the latest LIMITS.historyMax entries", () => {
    const recorded = Array.from({ length: LIMITS.historyMax + 5 }, (_, i) =>
      newEntry("canvas.locked", "Ann", {}, new Date(Date.UTC(2026, 3, 1, 0, 0, i)).toISOString()),
    );
    const { entries } = historyOf(CANVAS, [], recorded);
    expect(entries).toHaveLength(LIMITS.historyMax);
    expect(entries[0]).toBe(recorded.at(-1));
  });
});

describe("HistoryStore", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "canvas-comments-history-"));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("appends entries as JSON lines and reads them back, also after a restart", async () => {
    const store = new HistoryStore(dir);
    await store.init();
    expect(await store.read("demo")).toEqual([]);
    const a = newEntry("canvas.locked", "Ann");
    const b = newEntry("canvas.unlocked", "Ann");
    await store.add("demo", a);
    await store.add("demo", b);
    expect(await store.read("demo")).toEqual([a, b]);
    expect((await readFile(path.join(dir, "demo.jsonl"), "utf8")).trim().split("\n")).toHaveLength(2);
    expect(await new HistoryStore(dir).read("demo")).toEqual([a, b]);
  });

  it('renames old robot names ("Robot Ada" → "🤖 Ada") when read, and saves the log', async () => {
    const file = path.join(dir, "demo.jsonl");
    const robot = { ...newEntry("comment.added", "Robot Ada"), threadId: "t1", to: "Nice" };
    const person = newEntry("canvas.locked", "Ann");
    await writeFile(file, `${JSON.stringify(robot)}\n${JSON.stringify(person)}\n`);
    const store = new HistoryStore(dir);
    expect((await store.read("demo")).map((e) => e.by)).toEqual(["🤖 Ada", "Ann"]);
    await store.flush();
    expect(await readFile(file, "utf8")).not.toContain("Robot Ada");
    expect((await new HistoryStore(dir).read("demo")).map((e) => e.by)).toEqual(["🤖 Ada", "Ann"]);
  });

  it("skips unreadable lines", async () => {
    const store = new HistoryStore(dir);
    await store.add("demo", newEntry("canvas.locked", "Ann"));
    const { appendFile } = await import("node:fs/promises");
    await appendFile(path.join(dir, "demo.jsonl"), "not json\n{}\n");
    expect(await new HistoryStore(dir).read("demo")).toHaveLength(1);
  });

  it("cuts a long log back to its latest entries", async () => {
    // A log at the limit (written directly: 2,000 separate writes can outlast the test's timeout),
    // then one more entry, which cuts it back.
    const full = Array.from({ length: LIMITS.historyMax * 4 }, (_, i) => JSON.stringify(newEntry("canvas.locked", `P${i}`))).join("\n");
    await writeFile(path.join(dir, "demo.jsonl"), `${full}\n`);
    const store = new HistoryStore(dir);
    await store.add("demo", newEntry("canvas.locked", `P${LIMITS.historyMax * 4}`));
    await store.flush();
    const entries = await new HistoryStore(dir).read("demo");
    expect(entries).toHaveLength(LIMITS.historyMax);
    expect(entries.at(-1)?.by).toBe(`P${LIMITS.historyMax * 4}`);
  });

  it("removes a canvas's history, and refuses ids that aren't canvas ids", async () => {
    const store = new HistoryStore(dir);
    await store.add("demo", newEntry("canvas.locked", "Ann"));
    await store.remove("demo");
    expect(await new HistoryStore(dir).read("demo")).toEqual([]);
    expect(() => store.read("../x")).toThrow();
  });
});
