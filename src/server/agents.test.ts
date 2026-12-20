import { describe, expect, it } from "vitest";
import { AGENT_IDLE_MS, AGENT_STATUS_MS, AgentPresence, agentName, agentStatus } from "./agents.js";

describe("agentName", () => {
  it("marks an assistant and names whose it is", () => {
    expect(agentName("Ada")).toBe("✨ Ada's assistant");
  });
});

describe("agentStatus", () => {
  it("says what an assistant is doing to one item or several", () => {
    expect(agentStatus("adding", ["note"])).toBe("adding a note");
    expect(agentStatus("editing", ["diagram"])).toBe("editing a diagram");
    expect(agentStatus("deleting", ["note", "note", "note"])).toBe("deleting 3 notes");
    expect(agentStatus("restoring", ["checklist", "checklist"])).toBe("restoring 2 checklists");
    expect(agentStatus("deleting", ["note", "diagram"])).toBe("deleting 2 items");
  });
});

describe("AgentPresence", () => {
  function setup() {
    let now = 1_000_000;
    const agents = new AgentPresence(() => now);
    return { agents, advance: (ms: number) => (now += ms) };
  }

  it("brings an assistant onto the canvas at what it changed, with its label", () => {
    const { agents } = setup();
    const first = agents.act("c1", "Ada", { x: 10, y: 20 }, "adding a note");
    expect(first).toEqual({ move: { id: "a1", author: "✨ Ada's assistant", at: { x: 10, y: 20 }, status: "adding a note" }, arrived: true });
    const second = agents.act("c1", "Ada", { x: 30, y: 40 }, "editing a note");
    expect(second.arrived).toBe(false);
    expect(second.move.id).toBe("a1");
    expect(agents.names("c1")).toEqual(["✨ Ada's assistant"]);
    expect(agents.cursorsOn("c1")).toEqual([{ id: "a1", author: "✨ Ada's assistant", x: 30, y: 40, status: "editing a note" }]);
    expect(agents.names("c2")).toEqual([]);
  });

  it("gives each person's assistant, on each canvas, its own pointer", () => {
    const { agents } = setup();
    agents.act("c1", "Ada", { x: 0, y: 0 }, "adding a note");
    agents.act("c1", "Grace", { x: 0, y: 0 }, "adding a note");
    agents.act("c2", "Ada", { x: 0, y: 0 }, "adding a note");
    expect(agents.names("c1").sort()).toEqual(["✨ Ada's assistant", "✨ Grace's assistant"]);
    expect(new Set([...agents.cursorsOn("c1"), ...agents.cursorsOn("c2")].map((c) => c.id)).size).toBe(3);
    expect(agents.canvasIds().sort()).toEqual(["c1", "c2"]);
  });

  it("drops the label after a while, then the assistant once it's been quiet", () => {
    const { agents, advance } = setup();
    agents.act("c1", "Ada", { x: 1, y: 2 }, "adding a note");
    expect(agents.sweep()).toEqual([]);
    advance(AGENT_STATUS_MS);
    expect(agents.sweep()).toEqual([{ canvasId: "c1", moves: [{ id: "a1", author: "✨ Ada's assistant", at: { x: 1, y: 2 } }], left: false }]);
    expect(agents.cursorsOn("c1")[0]).not.toHaveProperty("status");
    expect(agents.sweep()).toEqual([]); // once
    advance(AGENT_IDLE_MS - AGENT_STATUS_MS);
    expect(agents.sweep()).toEqual([{ canvasId: "c1", moves: [{ id: "a1", author: "✨ Ada's assistant", at: null }], left: true }]);
    expect(agents.names("c1")).toEqual([]);
    expect(agents.canvasIds()).toEqual([]);
  });

  it("stays while it keeps working", () => {
    const { agents, advance } = setup();
    agents.act("c1", "Ada", { x: 0, y: 0 }, "adding a note");
    advance(AGENT_IDLE_MS - 1000);
    agents.act("c1", "Ada", { x: 5, y: 5 }, "editing a note");
    advance(2000);
    expect(agents.sweep()).toEqual([]);
    expect(agents.names("c1")).toEqual(["✨ Ada's assistant"]);
  });

  it("forgets a deleted canvas's assistants", () => {
    const { agents } = setup();
    agents.act("c1", "Ada", { x: 0, y: 0 }, "adding a note");
    agents.forget("c1");
    expect(agents.names("c1")).toEqual([]);
  });
});
