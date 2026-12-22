import { describe, expect, it } from "vitest";
import { DIAGRAM_DEFAULT_SIZE, LIMITS } from "../shared/protocol.js";
import { cleanDiagramFields, cleanDiagramSize, cleanDiagramSource, createDiagram, publicDiagram, updateDiagram } from "./diagrams.js";
import { diagramTitle } from "../shared/diagramTitle.js";

describe("cleanDiagramSource", () => {
  it("keeps new lines and tabs, drops control characters, a byte order mark and Windows line ends", () => {
    expect(cleanDiagramSource("﻿flowchart TD\r\n\tA --> B\u0007\r\n")).toBe("flowchart TD\n\tA --> B\n");
  });
  it("refuses what isn't text, and sources over the limit", () => {
    expect(() => cleanDiagramSource(42)).toThrow(/text/);
    expect(() => cleanDiagramSource("x".repeat(LIMITS.diagramSourceMax + 1))).toThrow(/at most/);
    expect(cleanDiagramSource("x".repeat(LIMITS.diagramSourceMax))).toHaveLength(LIMITS.diagramSourceMax);
  });
});

describe("cleanDiagramSize", () => {
  it("rounds sizes within the limits and refuses others", () => {
    expect(cleanDiagramSize(480.4)).toBe(480);
    expect(() => cleanDiagramSize(LIMITS.diagramSizeMin - 1)).toThrow(/size/);
    expect(() => cleanDiagramSize(LIMITS.diagramSizeMax + 1)).toThrow(/size/);
    expect(() => cleanDiagramSize(Number.NaN)).toThrow(/size/);
  });
});

describe("cleanDiagramFields", () => {
  it("needs x with y and w with h", () => {
    expect(() => cleanDiagramFields({ x: 1 })).toThrow(/both x and y/);
    expect(() => cleanDiagramFields({ w: 200 })).toThrow(/both w and h/);
    expect(cleanDiagramFields({ x: 1.26, y: -3, w: 300, h: 200, source: "graph LR" })).toEqual({ x: 1.3, y: -3, w: 300, h: 200, source: "graph LR" });
    expect(cleanDiagramFields({})).toEqual({});
  });
});

describe("createDiagram and updateDiagram", () => {
  const make = () => createDiagram("c1", "Ann", { x: 10, y: 20, source: "flowchart TD\n  A --> B" }, new Date("2026-12-01T00:00:00Z"));

  it("creates a diagram with the default size", () => {
    const d = make();
    expect(d).toMatchObject({ canvasId: "c1", x: 10, y: 20, ...DIAGRAM_DEFAULT_SIZE, createdBy: "Ann", updatedBy: "Ann", deletedAt: null });
    expect(() => createDiagram("c1", "Ann", { x: 1, y: 1 })).toThrow(/source/);
  });

  it("says what changed, and nothing for the same values", () => {
    const d = make();
    expect(updateDiagram(d, { source: d.source, x: 10, y: 20, w: d.w, h: d.h }, "Bob")).toEqual([]);
    expect(d.updatedBy).toBe("Ann");
    expect(updateDiagram(d, { source: "graph LR\n  X --> Y", x: 5, y: 5, w: 300, h: 150 }, "Bob", new Date("2026-12-02T00:00:00Z"))).toEqual([
      "source",
      "position",
      "size",
    ]);
    expect(d).toMatchObject({ x: 5, y: 5, w: 300, h: 150, updatedBy: "Bob", updatedAt: "2026-12-02T00:00:00.000Z" });
  });

  it("leaves the deleted fields out of what clients see", () => {
    const shown = publicDiagram(make());
    expect(shown).not.toHaveProperty("deletedAt");
    expect(shown).not.toHaveProperty("deletedBy");
  });
});

describe("diagramTitle", () => {
  it("uses the title in front matter or a title line", () => {
    expect(diagramTitle('---\ntitle: "Release flow"\n---\nflowchart TD\n  A --> B')).toBe("Release flow");
    expect(diagramTitle('pie\n  title Pets adopted\n  "Dogs" : 386')).toBe("Pets adopted");
  });
  it("otherwise the first line that isn't a comment or front matter", () => {
    expect(diagramTitle("%% A comment\n\nsequenceDiagram\n  Alice->>Bob: Hi")).toBe("sequenceDiagram");
    expect(diagramTitle("---\nconfig:\n  theme: dark\n---\nflowchart LR")).toBe("flowchart LR");
    expect(diagramTitle("")).toBe("");
  });
});
