import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createSlugger, plainText, readPage, writeImageIndex } from "./docs-image-index.mjs";

describe("createSlugger", () => {
  it("makes anchors as Docusaurus does, numbering repeats", () => {
    const slug = createSlugger();
    expect(slug("A vehicle's or aircraft's summary")).toBe("a-vehicles-or-aircrafts-summary");
    expect(slug("Phones & touch screens")).toBe("phones--touch-screens");
    expect(slug("Undo and redo")).toBe("undo-and-redo");
    expect(slug("Undo and redo")).toBe("undo-and-redo-1");
    expect(slug("Undo and redo")).toBe("undo-and-redo-2");
  });

  it("slugs what a reader sees, not the Markdown", () => {
    expect(plainText("The **Share** dialog and `npm run seed` ([more](x.md))")).toBe("The Share dialog and npm run seed (more)");
  });
});

describe("readPage", () => {
  const page = [
    "---",
    "title: Widgets",
    "---",
    "",
    "# Live data widgets",
    "",
    "![Before any section](img/top.jpg)",
    "",
    "## Adding a widget",
    "",
    'Text, then ![A map](img/map.jpg "title") and <img src="img/b.png" alt="A chart" />.',
    "Quoted, not shown: `![Not a picture](img/no.jpg)`.",
    "",
    "```md",
    "![In a code block](img/no.jpg)",
    "## Not a heading",
    "```",
    "",
    "### What **each** feed shows {#feeds}",
    "",
    "```mermaid",
    "flowchart LR",
    "  A --> B",
    "```",
  ].join("\n");

  it("finds images and diagrams with their sections, skipping code", () => {
    const { title, pictures } = readPage(page);
    expect(title).toBe("Widgets");
    expect(pictures.map((p) => [p.kind, p.src, p.alt, p.section?.anchor ?? null])).toEqual([
      ["image", "img/top.jpg", "Before any section", null],
      ["image", "img/map.jpg", "A map", "adding-a-widget"],
      ["image", "img/b.png", "A chart", "adding-a-widget"],
      ["diagram", null, "Mermaid diagram: flowchart", "feeds"],
    ]);
  });

  it("takes the title from the first heading without front matter", () => {
    expect(readPage("# Shortcuts\n\n![Keys](k.jpg)").title).toBe("Shortcuts");
  });
});

describe("writeImageIndex", () => {
  it("lists each picture once, with every page and section, in sidebar order", () => {
    const docs = mkdtempSync(join(tmpdir(), "docs-"));
    mkdirSync(join(docs, "guide"));
    mkdirSync(join(docs, "tech"));
    writeFileSync(join(docs, "guide", "b.md"), "# Bee\n\n## Second\n\n![Shared](img/s.jpg)\n");
    writeFileSync(join(docs, "guide", "a.md"), "# Ay\n\n## First | one\n\n![Shared](img/s.jpg)\n\n![Own {x}](img/a.jpg)\n");
    const outFile = join(docs, "tech", "images.md");
    expect(writeImageIndex({ docsDir: docs, outFile, order: ["guide/a", "guide/b"] })).toBe(3);
    const text = readFileSync(outFile, "utf8");
    expect(text).toContain("2 on 2 pages");
    expect(text).toContain('require("../guide/img/s.jpg").default');
    expect(text).toContain("[Ay](../guide/a.md) › [First \\| one](../guide/a.md#first--one)<br />[Bee](../guide/b.md) › [Second](../guide/b.md#second)");
    expect(text).toContain("Own \\{x\\}");
    // Not rewritten when nothing changed, and not reading itself.
    expect(writeImageIndex({ docsDir: docs, outFile, order: ["guide/a", "guide/b"] })).toBe(3);
    expect(readFileSync(outFile, "utf8")).toBe(text);
  });
});

describe("the user guide's index", () => {
  it("lists only the user guide's pictures, in plain words, without files", () => {
    const docs = mkdtempSync(join(tmpdir(), "docs-"));
    mkdirSync(join(docs, "user-guide"));
    mkdirSync(join(docs, "technical"));
    writeFileSync(join(docs, "user-guide", "a.md"), "# Ay\n\n![A screen](img/a.jpg)\n\n## Later\n\n![Another](img/b.jpg)\n");
    writeFileSync(join(docs, "technical", "t.md"), "# Tech\n\n![Internals](img/t.jpg)\n");
    const technical = join(docs, "technical", "images.md");
    const user = join(docs, "user-guide", "screens.md");
    const skip = [technical, user];
    writeImageIndex({ docsDir: docs, outFile: technical, variant: "technical", skip });
    expect(writeImageIndex({ docsDir: docs, outFile: user, variant: "user", only: "user-guide", skip })).toBe(2);
    const text = readFileSync(user, "utf8");
    expect(text).toContain("# Screens at a glance");
    expect(text).toContain('<div className="picture-grid">');
    expect(text).toContain("A screen\n\nExplained in [Ay](./a.md)\n");
    expect(text).toContain("Explained in [Ay](./a.md) › [Later](./a.md#later)");
    expect(text).not.toContain("Internals");
    expect(text).not.toContain("img/a.jpg`");
    // The technical index lists every picture and not the other index's.
    expect(readFileSync(technical, "utf8")).toContain("3 on 2 pages");
  });
});
