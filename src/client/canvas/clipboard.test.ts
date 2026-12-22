import { beforeEach, describe, expect, it } from "vitest";
import type { AddedItem, Shape, Stroke } from "../../shared/protocol.js";
import { clearCopied, clipboardText, type CopiedItems, copyItem, createMessageFor, itemToPaste, wordsOf } from "./clipboard.js";

const note = { kind: "note" as const, x: 100, y: 200, text: "Ship it", color: "yellow" as const };
const diagram = { kind: "diagram" as const, x: 0, y: 0, w: 300, h: 200, source: "flowchart TD\n  A --> B" };

describe("copying and pasting canvas items", () => {
  beforeEach(clearCopied);

  it("pastes nothing before anything is copied", () => {
    expect(itemToPaste("", "Ship it", 24)).toBeNull();
  });

  it("puts a note's text or a diagram's Mermaid on the clipboard", () => {
    expect(clipboardText(note)).toBe("Ship it");
    expect(clipboardText(diagram)).toBe(diagram.source);
  });

  it("puts a checklist on the clipboard as its title and a Markdown task list", () => {
    const tasks = [
      { text: "Write", done: true },
      { text: "Test", done: false },
    ];
    expect(clipboardText({ kind: "checklist", x: 0, y: 0, w: 280, title: "Launch", tasks })).toBe("Launch\n- [x] Write\n- [ ] Test");
    expect(clipboardText({ kind: "checklist", x: 0, y: 0, w: 280, title: "", tasks })).toBe("- [x] Write\n- [ ] Test");
  });

  it("pastes the copy offset from the original, cascading", () => {
    const token = copyItem(note);
    expect(itemToPaste(token, "Ship it", 24)).toEqual({ ...note, x: 124, y: 224 });
    expect(itemToPaste(token, "Ship it", 24)).toEqual({ ...note, x: 148, y: 248 });
  });

  it("matches by text when the browser dropped the token, ignoring Windows line ends", () => {
    copyItem(diagram);
    expect(itemToPaste("", "flowchart TD\r\n  A --> B", 10)).toMatchObject({ kind: "diagram", x: 10, y: 10, w: 300, h: 200 });
  });

  it("ignores other clipboard contents and old tokens", () => {
    const old = copyItem(note);
    copyItem(diagram);
    expect(itemToPaste(old, "Ship it", 24)).toBeNull();
    expect(itemToPaste("", "something else", 24)).toBeNull();
  });

  it("doesn't match an empty clipboard by text", () => {
    copyItem({ ...note, text: "" });
    expect(itemToPaste("", "", 24)).toBeNull();
  });

  it("starts the cascade again from a new copy", () => {
    const first = copyItem(note);
    itemToPaste(first, "", 24);
    const second = copyItem(note);
    expect(itemToPaste(second, "", 24)).toMatchObject({ x: 124, y: 224 });
  });
});

describe("copying and pasting several", () => {
  beforeEach(clearCopied);
  const stroke = { kind: "stroke", item: { x: 10, y: 20, points: [2, 2, 30, 40], color: "yellow", width: 4 } as unknown as Stroke } as const;
  const shape = { kind: "shape", item: { type: "rect", x: 100, y: 0, w: 50, h: 60, text: "Box", layout: null } as unknown as Shape } as const;
  const copy = (beside: CopiedItems["beside"]): CopiedItems => ({
    kind: "items",
    x: 10,
    y: 0,
    items: [stroke, shape].map(createMessageFor),
    picked: [0, 1],
    beside,
    label: wordsOf([stroke, shape]),
  });

  it("moves them together, a stroke by its points", () => {
    const pasted = itemToPaste(copyItem(copy(null)), "", 24);
    expect(pasted).toMatchObject({
      items: [
        { type: "stroke.create", points: [36, 46, 64, 84] },
        { type: "shape.create", shapeType: "rect", x: 124, y: 24, w: 50, h: 60 },
      ],
    });
  });
  it("copies a freeform shape with its points and size", () => {
    const item = { type: "path", x: 5, y: 6, w: 80, h: 60, points: [0, 30, 40, 0], closed: false, layout: null } as unknown as Shape;
    expect(createMessageFor({ kind: "shape", item })).toMatchObject({ shapeType: "path", x: 5, y: 6, w: 80, h: 60, points: [0, 30, 40, 0], closed: false });
  });
  it("puts a copy with a frame beside the last one", () => {
    const token = copyItem(copy({ w: 152, h: 80 }));
    itemToPaste(token, "", 24);
    expect(itemToPaste(token, "", 24)).toMatchObject({ x: 410, y: 0, items: [{}, { x: 500, y: 0 }] });
  });
  it("skips places where something lies, but not for ever", () => {
    const token = copyItem(copy({ w: 152, h: 80 }));
    expect(itemToPaste(token, "", 24, ({ x }) => x > 500)).toMatchObject({ x: 610, y: 0 });
    expect(itemToPaste(token, "", 24, () => false)).not.toBeNull();
  });
  it("gives other apps the words in them, or how many there are", () => {
    expect(clipboardText(copy(null))).toBe("Box");
    expect(wordsOf([stroke] as AddedItem[])).toBe("1 item from Canvas Comments");
  });
});
