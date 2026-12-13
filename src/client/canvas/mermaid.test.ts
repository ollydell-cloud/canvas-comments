import { describe, expect, it } from "vitest";
import { diagramTitle } from "../../shared/diagramTitle.js";
import { fileNameFor, frameSize, looksLikeMermaid, STARTER_DIAGRAM } from "./mermaid.js";

const files = import.meta.glob<string>("../../../samples/mermaid/*.mmd", { query: "?raw", import: "default", eager: true });
const samples = Object.entries(files).map(([file, text]) => ({ name: file.split("/").pop()!, text }));
const thumbnails = Object.keys(import.meta.glob("../../../public/samples/mermaid/*.webp")).map((f) => f.split("/").pop());

describe("looksLikeMermaid", () => {
  it("knows diagram types, after front matter and comments", () => {
    expect(looksLikeMermaid(STARTER_DIAGRAM)).toBe(true);
    expect(looksLikeMermaid("---\ntitle: X\n---\n%% note\n\ngraph LR\n  A-->B")).toBe(true);
    expect(looksLikeMermaid("sequenceDiagram\n  A->>B: hi")).toBe(true);
    expect(looksLikeMermaid("stateDiagram-v2\n  [*] --> A")).toBe(true);
  });

  it("leaves other text alone", () => {
    expect(looksLikeMermaid("Just a comment about the flowchart")).toBe(false);
    expect(looksLikeMermaid("graphic design")).toBe(false);
    expect(looksLikeMermaid("")).toBe(false);
  });

  it("recognises every sample file", () => {
    expect(samples.length).toBeGreaterThanOrEqual(10);
    for (const sample of samples) expect(looksLikeMermaid(sample.text), sample.name).toBe(true);
  });
});

describe("frameSize", () => {
  const limits = { min: 80, max: 1600 };
  it("adds padding around the drawing", () => {
    expect(frameSize({ width: 400, height: 200 }, limits)).toEqual({ w: 432, h: 232 });
  });
  it("scales a large drawing down to fit, keeping its shape", () => {
    expect(frameSize({ width: 3168, height: 768 }, limits)).toEqual({ w: 1600, h: 400 });
  });
  it("never goes below the minimum", () => {
    expect(frameSize({ width: 10, height: 10 }, limits)).toEqual({ w: 80, h: 80 });
  });
});

describe("diagram titles and file names", () => {
  it("use the title, or the first line", () => {
    expect(diagramTitle(samples.find((s) => s.name.startsWith("01"))!.text)).toBe("Flowchart shapes");
    expect(diagramTitle("gantt\n  title Release plan")).toBe("Release plan");
    expect(diagramTitle("%% c\nclassDiagram\n  class A")).toBe("classDiagram");
  });
  it("make a safe .mmd name", () => {
    expect(fileNameFor("Review decision")).toBe("review-decision.mmd");
    expect(fileNameFor("../../etc/passwd")).toBe("etc-passwd.mmd");
    expect(fileNameFor("")).toBe("diagram.mmd");
  });
});

describe("sample thumbnails", () => {
  it("exist for every sample the editor offers (npm run sample-previews)", () => {
    const offered = samples.filter((s) => !s.name.includes("invalid")).map((s) => s.name.replace(/\.mmd$/, ".webp"));
    expect(thumbnails.sort()).toEqual(offered.sort());
  });
});
