import { beforeEach, describe, expect, it } from "vitest";
import { clearCopied, clipboardText, copyItem, itemToPaste } from "./clipboard.js";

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
