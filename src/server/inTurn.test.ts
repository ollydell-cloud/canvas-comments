import { expect, it } from "vitest";
import { InTurn } from "./inTurn.js";

it("does one thing at a time for each key, in order, also after one that fails", async () => {
  const turns = new InTurn();
  const log: string[] = [];
  const task =
    (name: string, fails = false) =>
    async () => {
      log.push(`${name} starts`);
      await new Promise((resolve) => setTimeout(resolve, 5));
      log.push(`${name} ends`);
      if (fails) throw new Error(name);
      return name;
    };
  const all = await Promise.allSettled([turns.run("a", task("1", true)), turns.run("a", task("2")), turns.run("b", task("other")), turns.run("a", task("3"))]);
  expect(all.map((r) => (r.status === "fulfilled" ? r.value : "failed"))).toEqual(["failed", "2", "other", "3"]);
  expect(log.filter((l) => !l.startsWith("other"))).toEqual(["1 starts", "1 ends", "2 starts", "2 ends", "3 starts", "3 ends"]);
  expect(log.indexOf("other starts")).toBeLessThan(log.indexOf("1 ends")); // another key doesn't wait
});
