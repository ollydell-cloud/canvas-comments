import { describe, expect, it } from "vitest";
import type { HistoryEntry, ServerMessage } from "../shared/protocol.js";
import { createDiagram, DIAGRAM_RULES } from "./diagrams.js";
import { type ItemOutlet, pairedSize, SharedItems } from "./sharedItems.js";

// What people and assistants are told is tested on the running server (server.test.ts); this is what that can't wait for.
describe("edits that share a line in the history", () => {
  const editedAfter = async (ms: number) => {
    const diagram = createDiagram("demo", "Bo", { x: 0, y: 0, source: "flowchart LR" });
    const lines: string[] = [];
    const outlet: ItemOutlet<null> = {
      publish: (_canvasId, _msg: ServerMessage) => {},
      answer: () => {},
      movePinned: async () => {},
      record: async (_canvasId, type) => void lines.push(type),
      lastRecorded: async () => ({ type: "diagram.edited", diagramId: diagram.id, by: "Bo", at: new Date(Date.now() - ms).toISOString() }) as HistoryEntry,
    };
    const store = { find: () => diagram, count: () => 1, put: async () => {} };
    await new SharedItems(DIAGRAM_RULES, store, outlet).update(diagram, { source: "flowchart TD" }, "Bo");
    return lines;
  };

  it("do so for two minutes after it", async () => {
    expect(await editedAfter(110_000)).toEqual([]);
    expect(await editedAfter(130_000)).toEqual(["diagram.edited"]);
  });
});

describe("pairedSize", () => {
  const item = { w: 400, h: 300 };
  it("keeps both sizes given, and gives nothing when neither is", () => {
    expect(pairedSize(item, 200, 100, true)).toEqual({ w: 200, h: 100 });
    expect(pairedSize(item, undefined, undefined, true)).toEqual({});
  });
  it("keeps a picture's shape when given one size", () => {
    expect(pairedSize(item, 200, undefined, true)).toEqual({ w: 200, h: 150 });
    expect(pairedSize(item, undefined, 600, true)).toEqual({ w: 800, h: 600 });
  });
  it("keeps the other size of anything else", () => {
    expect(pairedSize(item, 200, undefined, false)).toEqual({ w: 200, h: 300 });
    expect(pairedSize(item, undefined, 100, false)).toEqual({ w: 400, h: 100 });
  });
});
