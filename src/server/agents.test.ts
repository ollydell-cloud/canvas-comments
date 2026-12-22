import { describe, expect, it } from "vitest";
import { AGENT_IDLE_MS, AGENT_STATUS_MS, AgentPresence, AnswerChanges, LastBatches, UNDO_TTL_MS, agentName, agentStatus } from "./agents.js";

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
    expect(agentStatus("moving", ["note", "note"])).toBe("moving 2 notes");
    expect(agentStatus("arranging", ["diagram"])).toBe("arranging a diagram");
    expect(agentStatus("adding", ["shape", "shape"])).toBe("adding 2 shapes");
    expect(agentStatus("moving", ["image"])).toBe("moving a picture");
    expect(agentStatus("arranging", ["image", "image"])).toBe("arranging 2 pictures");
    expect(agentStatus("moving", ["assistant"])).toBe("moving an assistant");
    expect(agentStatus("deleting", ["stroke"])).toBe("deleting a highlight");
    expect(agentStatus("moving", ["model", "model"])).toBe("moving 2 3D models");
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

  it("shows a model answering for someone under its own name, as its own pointer", () => {
    const agents = new AgentPresence(() => 0);
    agents.act("c1", "Ada", { x: 0, y: 0 }, "adding a note");
    const claude = agents.act("c1", "Ada", { x: 5, y: 5 }, "editing a shape", "Claude (for Ada)");
    expect(claude.arrived).toBe(true);
    expect(claude.move.author).toBe("Claude (for Ada)");
    expect(agents.names("c1").sort()).toEqual(["Claude (for Ada)", "✨ Ada's assistant"]);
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

describe("LastBatches", () => {
  function setup() {
    let now = 0;
    const batches = new LastBatches<string>(() => now);
    return { batches, advance: (ms: number) => (now += ms) };
  }

  const claude = { id: "Claude (for Ada)", name: "Claude (for Ada)" };
  const cursor = { id: "token:1", name: "✨ Ada's assistant" };
  const coder = { id: "token:2", name: "✨ Ada's assistant" };

  it("keeps each assistant's last change on each canvas, and gives it back once", () => {
    const { batches } = setup();
    batches.set("c1", "Ada", claude, ["first"]);
    batches.set("c1", "Ada", claude, ["second", "third"]);
    batches.set("c1", "Ada", cursor, ["the agent's"]);
    batches.set("c1", "Grace", { id: "token:9", name: "✨ Grace's assistant" }, ["hers"]);
    batches.set("c2", "Ada", claude, ["elsewhere"]);
    expect(batches.take("c1", "Ada", { name: claude.name })).toEqual(["second", "third"]);
    expect(batches.take("c1", "Ada", { name: claude.name })).toBeNull();
    expect(batches.take("c1", "Ada", { id: cursor.id })).toEqual(["the agent's"]);
    expect(batches.take("c1", "Ada", { name: "✨ Grace's assistant" })).toBeNull(); // not hers to undo
    expect(batches.take("c1", "Grace")).toEqual(["hers"]);
    expect(batches.take("c2", "Ada")).toEqual(["elsewhere"]);
  });

  it("tells agents with the same name apart by their token; by name, gives the latest first", () => {
    const { batches } = setup();
    batches.set("c1", "Ada", cursor, ["one"]);
    batches.set("c1", "Ada", coder, ["two"]);
    batches.set("c1", "Ada", cursor, ["three"]);
    expect(batches.take("c1", "Ada", { name: cursor.name })).toEqual(["three"]);
    expect(batches.take("c1", "Ada", { id: cursor.id })).toBeNull();
    expect(batches.take("c1", "Ada", { name: cursor.name })).toEqual(["two"]);
  });

  it("drops a change that was undone with its whole answer", () => {
    const { batches } = setup();
    const steps = ["blue"];
    batches.set("c1", "Ada", claude, steps);
    batches.drop(["blue"]);
    batches.set("c1", "Ada", cursor, ["other"]);
    batches.drop(steps);
    expect(batches.take("c1", "Ada", { id: claude.id })).toBeNull();
    expect(batches.take("c1", "Ada")).toEqual(["other"]);
  });

  it("lets a change go after UNDO_TTL_MS, and forgets a deleted canvas's", () => {
    const { batches, advance } = setup();
    batches.set("c1", "Ada", claude, ["old"]);
    advance(UNDO_TTL_MS);
    expect(batches.take("c1", "Ada")).toBeNull();
    batches.set("c1", "Ada", claude, ["new"]);
    batches.forget("c1");
    expect(batches.take("c1", "Ada")).toBeNull();
  });
});

describe("AnswerChanges", () => {
  function setup() {
    let now = 0;
    const told: string[] = [];
    const answers = new AnswerChanges<string>(
      (id) => told.push(id),
      () => now,
    );
    return { answers, told, advance: (ms: number) => (now += ms) };
  }

  it("keeps what a reply changed, for the person it answered", () => {
    const { answers, told } = setup();
    answers.keep("r1", "c1", "Ada", [["a"], ["b"]]);
    answers.keep("r2", "c1", "Ada", []); // changed nothing
    expect(answers.on("c1")).toEqual(["r1"]);
    expect(answers.on("c2")).toEqual([]);
    expect(answers.get("c1", "Ada", "r1")).toEqual([["a"], ["b"]]);
    expect(answers.get("c1", "Bo", "r1")).toBeNull();
    expect(answers.get("c2", "Ada", "r1")).toBeNull();
    expect(answers.get("c1", "Ada", "r2")).toBeNull();
    expect(told).toEqual(["c1"]);
  });

  it("forgets changes undone elsewhere, and the reply once none are left", () => {
    const { answers, told } = setup();
    const [first, second] = [["a"], ["b"]];
    answers.keep("r1", "c1", "Ada", [first, second]);
    answers.drop(["a"]); // equal, but another change
    expect(answers.get("c1", "Ada", "r1")).toHaveLength(2);
    answers.drop(second);
    expect(answers.get("c1", "Ada", "r1")).toEqual([["a"]]);
    answers.drop(first);
    expect(answers.on("c1")).toEqual([]);
    expect(told).toEqual(["c1", "c1"]);
  });

  it("lets replies go after UNDO_TTL_MS, and forgets a deleted canvas's", () => {
    const { answers, told, advance } = setup();
    answers.keep("r1", "c1", "Ada", [["a"]]);
    advance(UNDO_TTL_MS);
    expect(answers.get("c1", "Ada", "r1")).toBeNull();
    answers.sweep();
    expect(told).toHaveLength(2);
    answers.keep("r2", "c1", "Ada", [["a"]]);
    answers.forget("c1");
    expect(answers.on("c1")).toEqual([]);
  });
});
