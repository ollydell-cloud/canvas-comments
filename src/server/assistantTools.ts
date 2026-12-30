import * as z from "zod";
import type { ProviderTool } from "./aiProviders.js";
import type { CanvasTool } from "./mcp.js";

/**
 * The canvas's AI assistant's tools: the MCP endpoint's own (readTools() and writeTools() in mcp.ts,
 * one list), offered to Claude, ChatGPT, Gemini or an OpenRouter model while it answers, run as the person who asked.
 * Tied to the assistant's canvas: `canvasId` is left out of every schema and filled in, and a
 * thread must be on that canvas, so text on the canvas can't steer it to change another one.
 * See DECISIONS.md (128) and docs-site/docs/technical/ai-assistant.md, Tools.
 */

/** The tools the assistant gets, in the order offered: reading where things are, then changes. */
export const ASSISTANT_TOOLS = [
  "get_canvas",
  "find_space",
  "get_frame_html",
  "list_models",
  "list_feeds",
  "add_comment",
  "reply",
  "resolve_thread",
  "add_item",
  "add_items",
  "make_component",
  "add_linked_copies",
  "copy_frame",
  "set_colours",
  "create_3d_model",
  "update_item",
  "move_items",
  "arrange_items",
  "align_items",
  "delete_items",
  "restore_items",
  "undo_last_change",
] as const;

/** How each tool that changes something is described in the answer's summary of what it did. */
const DONE: Record<string, string> = {
  add_comment: "added a comment",
  reply: "replied",
  resolve_thread: "resolved or reopened a thread",
  add_item: "added an item",
  add_items: "added several items",
  make_component: "made a component",
  add_linked_copies: "added linked copies",
  copy_frame: "made copies of a frame",
  set_colours: "changed named colours",
  create_3d_model: "started making a 3D model",
  update_item: "changed an item",
  move_items: "moved items",
  arrange_items: "changed the layer order",
  align_items: "lined up items",
  delete_items: "deleted items",
  restore_items: "brought items back",
  undo_last_change: "undid its last change",
};

/** One line saying what the assistant changed, from the tool calls that worked; null if it changed nothing. */
export function changeSummary(used: readonly string[]): string | null {
  const counts = new Map<string, number>();
  for (const name of used) if (DONE[name]) counts.set(name, (counts.get(name) ?? 0) + 1);
  if (counts.size === 0) return null;
  const parts = [...counts].map(([name, n]) => (n > 1 ? `${DONE[name]} (${n} times)` : DONE[name]));
  const said = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0]!;
  return `On this canvas, it ${said}.`;
}

/** A tool's argument schema as JSON Schema, without `canvasId`, for a provider. */
function schemaOf(shape: z.ZodRawShape): Record<string, unknown> {
  const { $schema: _schema, ...schema } = z.toJSONSchema(z.object(shape), {
    // A record's keys are always strings in JSON: a keyword not every provider knows, for nothing.
    override: ({ jsonSchema }) => void delete jsonSchema.propertyNames,
  }) as Record<string, unknown>;
  return schema;
}

/**
 * The tools for an assistant on `canvasId`, from the MCP endpoint's list: only ASSISTANT_TOOLS, each
 * with `canvasId` filled in, and a `threadId` checked with `threadOnCanvas`.
 */
export function assistantTools(tools: readonly CanvasTool[], canvasId: string, threadOnCanvas: (threadId: string) => boolean): ProviderTool[] {
  const byName = new Map(tools.map((t) => [t.name, t]));
  return ASSISTANT_TOOLS.flatMap((name) => {
    const tool = byName.get(name);
    if (!tool) return [];
    const { canvasId: _canvasId, ...shape } = tool.inputSchema;
    const needsCanvas = "canvasId" in tool.inputSchema;
    const check = z.object(shape);
    return [
      {
        name,
        description: tool.description,
        schema: schemaOf(shape),
        async run(args: unknown) {
          const parsed = check.safeParse(args ?? {});
          if (!parsed.success) return { text: `Those arguments don't fit: ${z.prettifyError(parsed.error)}`, isError: true };
          const values = parsed.data as Record<string, unknown>;
          if (typeof values.threadId === "string" && !threadOnCanvas(values.threadId)) {
            return { text: "There's no thread with that id on this canvas.", isError: true };
          }
          const result = await tool.run(needsCanvas ? { ...values, canvasId } : values);
          return { text: result.content.map((c) => c.text).join("\n"), isError: result.isError === true };
        },
      },
    ];
  });
}
