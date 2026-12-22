import { describe, expect, it } from "vitest";
import { CLAIMS_MAX, CLAIM_TTL_MS, Claims } from "./claims.js";

const claude = { key: "run:1", name: "Claude (for Ada)" };
const gpt = { key: "run:2", name: "ChatGPT (for Ada)" };

function setup() {
  let now = 0;
  const changes: string[] = [];
  const claims = new Claims(
    (id) => changes.push(id),
    () => now,
  );
  return { claims, changes, wait: (ms: number) => (now += ms) };
}

describe("Claims", () => {
  it("holds items for one assistant, and says who has them", () => {
    const { claims, changes } = setup();
    expect(claims.take("c", ["a", "b"], claude)).toBe(true);
    expect(claims.on("c")).toEqual([
      { itemId: "a", by: "Claude (for Ada)" },
      { itemId: "b", by: "Claude (for Ada)" },
    ]);
    expect(claims.heldByOther("c", ["x", "b"], gpt.key)).toEqual({ itemId: "b", by: "Claude (for Ada)" });
    expect(claims.heldByOther("c", ["a", "b"], claude.key)).toBeNull();
    expect(claims.heldByOther("other", ["a"], gpt.key)).toBeNull();
    expect(changes).toEqual(["c"]);
  });

  it("tells two answers by the same assistant apart", () => {
    const { claims } = setup();
    claims.take("c", ["a"], claude);
    expect(claims.take("c", ["a"], { ...claude, key: "run:9" })).toBe(false);
  });

  it("takes all or none", () => {
    const { claims } = setup();
    claims.take("c", ["a"], claude);
    expect(claims.take("c", ["b", "a"], gpt)).toBe(false);
    expect(claims.on("c")).toHaveLength(1);
  });

  it("lets go of some or all, only its own", () => {
    const { claims, changes } = setup();
    claims.take("c", ["a", "b"], claude);
    claims.take("c", ["z"], gpt);
    expect(claims.release("c", gpt.key, ["a"])).toEqual([]);
    expect(claims.release("c", claude.key, ["a"])).toEqual(["a"]);
    expect(claims.release("c", claude.key)).toEqual(["b"]);
    expect(claims.on("c")).toEqual([{ itemId: "z", by: "ChatGPT (for Ada)" }]);
    expect(changes).toHaveLength(4);
    expect(claims.release("nowhere", claude.key)).toEqual([]);
  });

  it("runs out after a quiet while; another change keeps everything it holds", () => {
    const { claims, changes, wait } = setup();
    claims.take("c", ["a"], claude);
    wait(CLAIM_TTL_MS - 1);
    claims.take("c", ["b"], claude);
    wait(CLAIM_TTL_MS - 1);
    expect(claims.on("c")).toHaveLength(2);
    wait(1);
    expect(claims.on("c")).toEqual([]);
    expect(claims.take("c", ["a"], gpt)).toBe(true); // free before the sweep, too
    const before = changes.length;
    claims.sweep();
    expect(changes).toHaveLength(before + 1);
    expect(claims.on("c")).toEqual([{ itemId: "a", by: "ChatGPT (for Ada)" }]);
  });

  it("limits how many one assistant holds", () => {
    const { claims } = setup();
    const ids = Array.from({ length: CLAIMS_MAX }, (_, i) => `i${i}`);
    expect(claims.take("c", ids, claude)).toBe(true);
    expect(claims.take("c", ["one more"], claude)).toBe(false);
    expect(claims.take("c", ids, claude)).toBe(true);
  });
});
