import { describe, expect, it } from "vitest";
import { HANDOVERS_MAX, MentionTurns, type Turn, WAITING_MAX } from "./mentionTurns.js";

const turn = (over: Partial<Turn> = {}): Turn => ({
  canvasId: "c",
  threadId: "t",
  author: "Ada",
  accountId: "a1",
  provider: "anthropic",
  commentId: "m1",
  askedId: "m1",
  handovers: 0,
  ...over,
});

/** Turns that end only when told to, noting who worked. */
function setup() {
  const log: string[] = [];
  const ends: (() => void)[] = [];
  const signals: AbortSignal[] = [];
  let changes = 0;
  const turns = new MentionTurns(
    (t, stopped) => {
      log.push(`${t.author}:${t.provider}`);
      signals.push(stopped);
      return new Promise((resolve) => ends.push(resolve));
    },
    () => changes++,
  );
  const end = async () => {
    ends.shift()!();
    await new Promise((r) => setTimeout(r));
  };
  return { turns, log, end, signals, changes: () => changes };
}

describe("MentionTurns", () => {
  it("runs one at a time in a thread, in order", async () => {
    const { turns, log, end } = setup();
    turns.add([turn(), turn({ provider: "openai" })]);
    turns.add([turn({ provider: "gemini", author: "Bo" })]);
    expect(log).toEqual(["Ada:anthropic"]);
    expect(turns.waiting("c")).toEqual({ t: ["ChatGPT (for Ada)", "Gemini (for Bo)"] });
    expect(turns.waiting("other")).toEqual({});
    await end();
    expect(log).toEqual(["Ada:anthropic", "Ada:openai"]);
    await end();
    await end();
    expect(log.at(-1)).toBe("Bo:gemini");
    expect(turns.waiting("c")).toEqual({});
    turns.add([turn()]);
    expect(log).toHaveLength(4);
  });

  it("works in different threads at once", () => {
    const { turns, log } = setup();
    turns.add([turn()]);
    turns.add([turn({ threadId: "u" })]);
    expect(log).toHaveLength(2);
  });

  it("goes on after a turn that fails", async () => {
    const seen: string[] = [];
    const turns = new MentionTurns(
      async (t) => {
        seen.push(t.provider);
        if (t.provider === "anthropic") throw new Error("no");
      },
      () => {},
    );
    turns.add([turn(), turn({ provider: "openai" })]);
    await new Promise((r) => setTimeout(r));
    expect(seen).toEqual(["anthropic", "openai"]);
  });

  it("limits a person's threads, and how many wait in one", () => {
    const { turns } = setup();
    turns.add([turn()]);
    turns.add([turn({ threadId: "u" })]);
    expect(turns.refusal("v", "Ada")).toBe("threads");
    expect(turns.refusal("t", "Ada")).toBeNull();
    expect(turns.refusal("v", "Bo")).toBeNull();
    expect(turns.refusal("t", "Bo", WAITING_MAX)).toBeNull();
    expect(turns.refusal("t", "Bo", WAITING_MAX + 1)).toBe("waiting");
    expect(turns.refusal("v", "Bo", WAITING_MAX + 1)).toBeNull(); // the first starts at once
  });

  it("stops a person's own: the one working and those waiting", async () => {
    const { turns, log, end, signals } = setup();
    turns.add([turn(), turn({ provider: "openai" }), turn({ provider: "gemini", author: "Bo" })]);
    expect(turns.stop("t", "Cy")).toBe("Ada");
    expect(signals[0]!.aborted).toBe(false);
    expect(turns.stop("t", "Ada")).toBeNull();
    expect(signals[0]!.aborted).toBe(true);
    expect(turns.waiting("c")).toEqual({ t: ["Gemini (for Bo)"] });
    await end();
    expect(log).toEqual(["Ada:anthropic", "Bo:gemini"]);
    expect(signals[1]!.aborted).toBe(false);
    expect(turns.stop("nothing", "Ada")).toBeNull();
  });

  it("lets a person take back waiting turns while someone else's works", () => {
    const { turns, signals } = setup();
    turns.add([turn({ author: "Bo" }), turn()]);
    expect(turns.stop("t", "Ada")).toBeNull();
    expect(signals[0]!.aborted).toBe(false);
    expect(turns.waiting("c")).toEqual({});
  });

  it("hands over, keeping the person's comment, a limited number of times", () => {
    const { turns } = setup();
    const first = turn();
    turns.add([first]);
    expect(turns.handOver(first, "anthropic", "m2")).toBe(false); // itself
    expect(turns.handOver(first, "openai", "m2")).toBe(true);
    expect(turns.handOver(first, "openai", "m3")).toBe(false); // already waiting
    expect(turns.waiting("c")).toEqual({ t: ["ChatGPT (for Ada)"] });
    expect(turns.handOver(turn({ handovers: HANDOVERS_MAX }), "gemini", "m9")).toBe(false);
  });
});
