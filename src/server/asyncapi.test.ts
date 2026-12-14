import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { studioUrl } from "./studio.js";

// public/asyncapi.yaml documents the WebSocket API. These checks keep it in step with protocol.ts:
// every message type, both ways, must be described there.
const protocol = readFileSync(new URL("../shared/protocol.ts", import.meta.url), "utf8");
const spec = readFileSync(new URL("../../public/asyncapi.yaml", import.meta.url), "utf8");

/** The `type` of every member of a union type in protocol.ts, such as ClientMessage. */
function typesOf(union: string): string[] {
  const start = protocol.indexOf(`export type ${union} =`);
  const end = protocol.indexOf(";\n\n", start) === -1 ? protocol.length : protocol.indexOf(";\n\n", start);
  return [...protocol.slice(start, end).matchAll(/\{\s*type: "([^"]+)"/g)].map((m) => m[1]!);
}

/** The `type` constants of the spec's messages, in one direction. */
function specTypes(section: "Client → server" | "Server → client"): string[] {
  const start = spec.indexOf(`# ── ${section}`);
  const next = spec.indexOf("# ──", start + 1);
  const schemas = spec.indexOf("\n  schemas:");
  return [...spec.slice(start, next > start && next < schemas ? next : schemas).matchAll(/const: ([a-z.]+) \}/g)].map((m) => m[1]!);
}

describe("public/asyncapi.yaml", () => {
  it("is AsyncAPI 3.0", () => {
    expect(spec).toMatch(/^asyncapi: 3\.0\.0$/m);
  });

  it("describes every message a client sends", () => {
    const types = typesOf("ClientMessage");
    expect(types.length).toBeGreaterThan(10);
    expect(specTypes("Client → server").sort()).toEqual([...types].sort());
  });

  it("describes every message the server sends", () => {
    const types = typesOf("ServerMessage");
    expect(types.length).toBeGreaterThan(10);
    expect(specTypes("Server → client").sort()).toEqual([...types].sort());
  });

  it("has the same limits as LIMITS", () => {
    for (const [name, value] of [
      ["authorMax", 40],
      ["bodyMax", 4000],
      ["canvasNameMax", 60],
      ["robotsMax", 50],
      ["batchMax", 500],
    ] as const) {
      expect(protocol).toMatch(new RegExp(`${name}: ${value},`));
    }
    expect(spec).toContain("maxLength: 40, description: A username");
    expect(spec).toContain("maxLength: 4000, description: Comment text");
    expect(spec).toContain("CanvasName: { type: string, minLength: 1, maxLength: 60 }");
    expect(spec).toContain("maxItems: 500, uniqueItems: true");
  });
});

describe("studioUrl", () => {
  it("opens this server's document in Studio, read-only", () => {
    const url = new URL(studioUrl("https://example.com"));
    expect(url.origin).toBe("https://studio.asyncapi.com");
    expect(url.searchParams.get("url")).toBe("https://example.com/asyncapi.yaml");
    expect(url.searchParams.get("readOnly")).toBe("true");
  });

  it("opens the editor with edit", () => {
    const url = new URL(studioUrl("http://localhost:3001", true));
    expect(url.searchParams.get("url")).toBe("http://localhost:3001/asyncapi.yaml");
    expect(url.searchParams.has("readOnly")).toBe(false);
  });
});
