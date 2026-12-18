import { describe, expect, it } from "vitest";
import { migrate } from "./migrations.js";

/** A pool that records the statements it is sent. */
function fakePool(done: number[] = []) {
  const log: string[] = [];
  const client = {
    query: async (sql: string) => {
      log.push(sql.trim().split(/\s+/).slice(0, 2).join(" "));
      return { rows: sql.startsWith("SELECT id FROM") ? done.map((id) => ({ id })) : [] };
    },
    release: () => undefined,
  };
  return { pool: { connect: async () => client } as never, log };
}

describe("migrate", () => {
  it("applies migrations in id order, each in a transaction", async () => {
    const { pool, log } = fakePool();
    const applied = await migrate(pool, [
      { id: 2, name: "b", sql: "SELECT 2" },
      { id: 1, name: "a", sql: "SELECT 1" },
    ]);
    expect(applied).toEqual([1, 2]);
    expect(log.filter((l) => l === "BEGIN" || l === "COMMIT")).toHaveLength(4);
  });

  it("skips migrations already recorded", async () => {
    const { pool } = fakePool([1]);
    expect(
      await migrate(pool, [
        { id: 1, name: "a", sql: "SELECT 1" },
        { id: 2, name: "b", sql: "SELECT 2" },
      ]),
    ).toEqual([2]);
  });
});
