import { describe, expect, it } from "vitest";
import { CHECKLIST_DEFAULT_WIDTH, LIMITS } from "../shared/protocol.js";
import { STARTING_CHECKLISTS, checklistHeight, taskLines } from "../shared/checklist.js";
import { TEMPLATE_PLACEMENTS } from "../shared/canvasItems.js";
import {
  cleanChecklistFields,
  cleanChecklistTitle,
  cleanChecklistWidth,
  cleanNewTasks,
  cleanTasks,
  createChecklist,
  publicChecklist,
  seedChecklists,
  tickTask,
  updateChecklist,
} from "./checklists.js";

const NOW = new Date("2026-12-01T00:00:00Z");
const LATER = new Date("2026-12-01T00:01:00Z");
const make = () =>
  createChecklist(
    "c1",
    "Ann",
    { x: 10, y: 20 },
    "Launch",
    [
      { id: "a", text: "Write", done: true },
      { id: "b", text: "Test", done: false },
    ],
    NOW,
  );

describe("cleaning", () => {
  it("keeps a title and task to one line, within their limits", () => {
    expect(cleanChecklistTitle("Launch\r\nplan\u0007")).toBe("Launch plan");
    expect(() => cleanChecklistTitle("x".repeat(LIMITS.checklistTitleMax + 1))).toThrow(/at most/);
    expect(() => cleanChecklistTitle(3)).toThrow(/text/);
  });
  it("needs unique task ids, and refuses too many tasks", () => {
    expect(
      cleanTasks([
        { id: "a", text: "One" },
        { id: "b", text: "", done: true },
      ]),
    ).toEqual([
      { id: "a", text: "One", done: undefined },
      { id: "b", text: "", done: true },
    ]);
    expect(() =>
      cleanTasks([
        { id: "a", text: "" },
        { id: "a", text: "" },
      ]),
    ).toThrow(/own id/);
    expect(() => cleanTasks([{ id: "a b", text: "" }])).toThrow(/Invalid task/);
    expect(() => cleanTasks([{ id: "a", text: "", done: "yes" }])).toThrow(/done/);
    expect(() => cleanTasks(Array.from({ length: LIMITS.checklistTasksMax + 1 }, (_, i) => ({ id: `t${i}`, text: "" })))).toThrow(/at most/);
    expect(() => cleanTasks("a")).toThrow(/list/);
  });
  it("gives a pasted copy's tasks new ids", () => {
    const tasks = cleanNewTasks([{ text: "One", done: true }, { text: "Two" }]);
    expect(tasks.map((t) => [t.text, t.done])).toEqual([
      ["One", true],
      ["Two", false],
    ]);
    expect(new Set(tasks.map((t) => t.id)).size).toBe(2);
  });
  it("rounds widths within the limits", () => {
    expect(cleanChecklistWidth(300.4)).toBe(300);
    expect(() => cleanChecklistWidth(LIMITS.checklistWidthMin - 1)).toThrow(/width/);
    expect(() => cleanChecklistWidth(LIMITS.checklistWidthMax + 1)).toThrow(/width/);
  });
  it("needs x with y", () => {
    expect(() => cleanChecklistFields({ x: 1 })).toThrow(/both x and y/);
    expect(cleanChecklistFields({ x: 1.26, y: -3, title: "A" })).toEqual({ x: 1.3, y: -3, title: "A" });
    expect(cleanChecklistFields({})).toEqual({});
  });
});

describe("createChecklist, updateChecklist and tickTask", () => {
  it("creates one with the default width", () => {
    expect(make()).toMatchObject({ canvasId: "c1", x: 10, y: 20, w: CHECKLIST_DEFAULT_WIDTH, title: "Launch", createdBy: "Ann", deletedAt: null });
  });

  it("adds, removes, reorders and renames tasks, keeping each remaining task's tick", () => {
    const c = make();
    const changes = updateChecklist(
      c,
      {
        title: "Launch day",
        tasks: [
          { id: "b", text: "Test it", done: true }, // `done` of a task still there is ignored
          { id: "a", text: "Write", done: false },
          { id: "c", text: "Ship" },
        ],
      },
      "Bob",
      LATER,
    );
    expect(changes).toEqual(["content"]);
    expect(c.title).toBe("Launch day");
    expect(c.tasks).toEqual([
      { id: "b", text: "Test it", done: false },
      { id: "a", text: "Write", done: true },
      { id: "c", text: "Ship", done: false },
    ]);
    expect(c.updatedBy).toBe("Bob");
    expect(c.updatedAt).toBe(LATER.toISOString());
  });

  it("brings back a removed task as it was (undo)", () => {
    const c = make();
    updateChecklist(c, { tasks: [{ id: "b", text: "Test" }] }, "Ann");
    updateChecklist(
      c,
      {
        tasks: [
          { id: "a", text: "Write", done: true },
          { id: "b", text: "Test" },
        ],
      },
      "Ann",
    );
    expect(c.tasks[0]).toEqual({ id: "a", text: "Write", done: true });
  });

  it("says what changed, and nothing when nothing did", () => {
    const c = make();
    expect(updateChecklist(c, { title: "Launch", tasks: c.tasks.map((t) => ({ ...t })) }, "Bob", LATER)).toEqual([]);
    expect(c.updatedBy).toBe("Ann");
    expect(updateChecklist(c, { x: 5, y: 6, w: 400, z: 3 }, "Bob")).toEqual(["position", "width", "order"]);
  });

  it("ticks and unticks a task", () => {
    const c = make();
    expect(tickTask(c, "b", true, "Bob", LATER)).toEqual({ id: "b", text: "Test", done: true });
    expect(c.updatedBy).toBe("Bob");
    expect(tickTask(c, "b", true, "Bob")).toBeNull();
    expect(() => tickTask(c, "zz", true, "Bob")).toThrow(/no longer exists/);
    expect(() => tickTask(c, "b", "yes", "Bob")).toThrow(/done/);
  });

  it("leaves out the deleted fields for clients", () => {
    expect(publicChecklist(make())).not.toHaveProperty("deletedAt");
  });
});

describe("seedChecklists", () => {
  it("makes a kind's starting checklists with their places' ids, stacked in order", () => {
    const seeded = seedChecklists("c1", STARTING_CHECKLISTS.ceramics, "Ann", NOW);
    const place = TEMPLATE_PLACEMENTS.ceramics["sign-off"];
    expect(seeded).toHaveLength(1);
    expect(seeded[0]).toMatchObject({ id: "sign-off", x: place.x, y: place.y, w: place.w, title: "Before sign-off", createdBy: "Ann", z: 1 });
    expect(seeded[0]!.tasks.map((t) => [t.id, t.done])).toEqual([
      ["t1", true],
      ["t2", false],
      ["t3", false],
      ["t4", false],
    ]);
    expect(seedChecklists("c1", STARTING_CHECKLISTS.workshop, "Ann").map((c) => c.z)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("starts every kind's checklists where their kind had them", () => {
    expect(STARTING_CHECKLISTS.blank).toEqual([]);
    expect(STARTING_CHECKLISTS.demo.map((c) => c.id)).toEqual(["checklist"]);
    expect(STARTING_CHECKLISTS.planets.map((c) => c.id)).toEqual(["facts"]);
    expect(STARTING_CHECKLISTS.workshop.map((c) => c.title)[0]).toBe("Onboarding: top picks");
  });
});

describe("checklistHeight", () => {
  it("grows with each task, and with long ones, up to three lines a task", () => {
    const one = checklistHeight({ w: 280, tasks: [{ text: "A" }] });
    const two = checklistHeight({ w: 280, tasks: [{ text: "A" }, { text: "B" }] });
    expect(two - one).toBe(20 + 8);
    expect(checklistHeight({ w: 280, tasks: [] })).toBe(one); // a line saying there are none
    expect(taskLines("x".repeat(60), 280)).toBe(2);
    expect(taskLines("x".repeat(1000), 280)).toBe(3);
    expect(taskLines("x".repeat(60), 600)).toBe(1);
  });
});
