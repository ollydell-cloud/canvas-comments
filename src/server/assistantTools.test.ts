import { describe, expect, it } from "vitest";
import * as z from "zod";
import { ASSISTANT_TOOLS, assistantTools, changeSummary } from "./assistantTools.js";
import type { CanvasTool, ToolResult } from "./mcp.js";

const ok = (value: unknown): ToolResult => ({ content: [{ type: "text", text: JSON.stringify(value) }] });

/** A tool that records its arguments. */
function recording(name: string, inputSchema: z.ZodRawShape, calls: unknown[]): CanvasTool {
  return {
    name,
    title: name,
    description: `The ${name} tool.`,
    inputSchema,
    annotations: {},
    run: async (args) => {
      calls.push([name, args]);
      return ok({ done: name });
    },
  };
}

describe("assistantTools", () => {
  const calls: unknown[] = [];
  const tools = assistantTools(
    [
      recording("get_canvas", { canvasId: z.string(), includeResolved: z.boolean().optional() }, calls),
      recording("add_item", { canvasId: z.string(), kind: z.enum(["note", "diagram"]), x: z.number(), y: z.number() }, calls),
      recording("reply", { threadId: z.string(), text: z.string().min(1) }, calls),
      recording("search_comments", { query: z.string() }, calls),
    ],
    "c1",
    (threadId) => threadId === "t-here",
  );

  it("offers only the assistant's tools, in its order, without canvasId in their schemas", () => {
    expect(tools.map((t) => t.name)).toEqual(["get_canvas", "add_item", "reply"]);
    const add = tools.find((t) => t.name === "add_item")!;
    expect(add.description).toBe("The add_item tool.");
    expect(add.schema).toMatchObject({ type: "object", properties: { kind: { enum: ["note", "diagram"] }, x: { type: "number" } } });
    expect(add.schema).not.toHaveProperty("$schema");
    expect(JSON.stringify(add.schema)).not.toContain("canvasId");
    expect(ASSISTANT_TOOLS).not.toContain("search_comments");
  });

  it("fills in the assistant's canvas, so it can't change another", async () => {
    const add = tools.find((t) => t.name === "add_item")!;
    expect(await add.run({ kind: "note", x: 1, y: 2, canvasId: "elsewhere" })).toEqual({ text: '{"done":"add_item"}', isError: false });
    expect(calls.at(-1)).toEqual(["add_item", { kind: "note", x: 1, y: 2, canvasId: "c1" }]);
  });

  it("refuses arguments that don't fit, and threads on other canvases, without running the tool", async () => {
    const before = calls.length;
    const add = tools.find((t) => t.name === "add_item")!;
    const bad = await add.run({ kind: "video", x: 1, y: 2 });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain("don't fit");
    const reply = tools.find((t) => t.name === "reply")!;
    expect(await reply.run({ threadId: "t-other", text: "Hi" })).toEqual({ text: "There's no thread with that id on this canvas.", isError: true });
    expect(calls.length).toBe(before);
    expect((await reply.run({ threadId: "t-here", text: "Hi" })).isError).toBe(false);
    expect(calls.at(-1)).toEqual(["reply", { threadId: "t-here", text: "Hi" }]);
  });
});

describe("changeSummary", () => {
  it("says what the assistant changed, counting repeats, and nothing for reading", () => {
    expect(changeSummary([])).toBeNull();
    expect(changeSummary(["get_canvas", "find_space"])).toBeNull();
    expect(changeSummary(["add_item"])).toBe("On this canvas, it added an item.");
    expect(changeSummary(["get_canvas", "add_item", "add_item", "move_items", "reply"])).toBe(
      "On this canvas, it added an item (2 times), moved items and replied.",
    );
  });
});
