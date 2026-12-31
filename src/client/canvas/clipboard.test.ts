import { beforeEach, describe, expect, it } from "vitest";
import { PENDING_ASSET } from "../../shared/modelLibrary.js";
import type { AddedItem } from "../../shared/protocol.js";
import { clearCopied, type Copied, copyOf, copyToPaste, createMessageFor, itemsFor, keepCopy } from "./clipboard.js";

/** An item as the canvas has it, as far as copying cares; its layer is its place in the list given to copying(). */
const item = (kind: AddedItem["kind"], id: string, fields: object) => ({ kind, item: { id, x: 0, y: 0, z: 0, ...fields } }) as unknown as AddedItem;
const note = item("note", "note", { x: 100, y: 200, text: "Ship it", color: "yellow" });
const diagram = item("diagram", "diagram", { w: 300, h: 200, source: "flowchart TD\n  A --> B" });
const stroke = item("stroke", "stroke", { x: 10, y: 20, z: 1, points: [2, 2, 30, 40], color: "yellow", width: 4 });
const shape = item("shape", "shape", { type: "rect", x: 100, z: 2, w: 50, h: 60, text: "Box", layout: null });

/** Copies these, all selected unless `ids` says which. */
function copying(
  items: AddedItem[],
  { ids = items.map((i) => i.item.id), inside = {} }: { ids?: string[]; inside?: Record<string, string[]> } = {},
): Copied | null {
  const boxes = new Map(items.map(({ kind, item: i }) => [i.id, { x: i.x, y: i.y, w: "w" in i ? i.w : 0, h: "h" in i ? i.h : 0, label: `A ${kind}` }]));
  return copyOf(ids, items, new Map(Object.entries(inside)), boxes);
}
const keep = (...items: AddedItem[]) => keepCopy(copying(items)!);

describe("copying", () => {
  it("gives other apps the words in the items, or how many there are", () => {
    expect(copying([note])!.text).toBe("Ship it");
    expect(copying([diagram])!.text).toBe("flowchart TD\n  A --> B");
    expect(copying([stroke, shape, note])!.text).toBe("Ship it\n\nBox"); // the lowest first
    expect(copying([stroke])!.text).toBe("1 item from Canvas Comments");
  });

  it("gives them a checklist as its title and a Markdown task list", () => {
    const tasks = [
      { text: "Write", done: true },
      { text: "Test", done: false },
    ];
    expect(copying([item("checklist", "c", { w: 280, title: "Launch", tasks })])!.text).toBe("Launch\n- [x] Write\n- [ ] Test");
    expect(copying([item("checklist", "c", { w: 280, title: "", tasks })])!.text).toBe("- [x] Write\n- [ ] Test");
  });

  it("gives them the name of a widget or 3D model on its own", () => {
    expect(copying([item("widget", "w", { w: 300, h: 200 })])!.text).toBe("A widget");
    expect(copying([item("model", "m", { w: 300, h: 300, assetId: "cube" })])!.text).toBe("A model");
  });

  it("takes what's in a frame along, and says what was selected", () => {
    const frame = item("shape", "frame", { type: "frame", w: 400, h: 300, text: "Plan", layout: null });
    const copy = copying([stroke, frame, shape], { ids: ["frame"], inside: { frame: ["shape"] } })!;
    expect(copy.items).toMatchObject([{ shapeType: "frame" }, { shapeType: "rect" }]);
    expect(copy).toMatchObject({ picked: [0], beside: { w: 400, h: 300 } });
  });

  it("says which frames are components or linked copies, and what a linked copy brings itself", () => {
    const base = { canvasId: "c", type: "frame", text: "", w: 400, h: 300, layout: null, component: false, copyOf: null, parts: null, createdAt: "" };
    const card = item("shape", "card", { ...base, component: true });
    const inCard = item("shape", "title", { ...base, type: "rect", x: 10, y: 10, w: 50, h: 40, z: 1 });
    const onCard = { ...note, item: { ...note.item, z: 2 } } as AddedItem;
    const parts = { card: { id: "copy", own: [] }, title: { id: "its", own: [] } };
    const linked = item("shape", "copy", { ...base, x: 900, copyOf: "card", parts, z: 3 });
    const its = item("shape", "its", { ...base, type: "rect", x: 910, y: 10, w: 50, h: 40, z: 4 });
    const copy = copying([card, inCard, onCard, linked, its], { ids: ["card", "copy"], inside: { card: ["title", "note"], copy: ["its"] } })!;
    expect(copy.canvasId).toBe("c");
    expect(copy.links).toEqual([
      { shapeId: "card", componentId: "card", at: 0, covers: [0, 1, 2] },
      { shapeId: "copy", componentId: "card", at: 3, covers: [3, 4] },
    ]);
    // Another component that lies in it isn't in its linked copies, so it's pasted by itself.
    const inner = item("shape", "inner", { ...base, component: true, x: 100, w: 100, h: 100, z: 5 });
    const inside = { card: ["title", "note", "inner"], inner: ["title"] };
    expect(copying([card, inCard, onCard, inner], { ids: ["card"], inside })!.links).toMatchObject([{ covers: [0, 2] }]);
    expect(copying([inCard])!.links).toEqual([]);
  });

  it("copies nothing when nothing's selected, or a model is still being made", () => {
    expect(copying([note], { ids: [] })).toBeNull();
    expect(copying([item("model", "m", { w: 300, h: 300, assetId: PENDING_ASSET })])).toBeNull();
  });

  it("copies a freeform shape with its points and size", () => {
    const path = item("shape", "p", { type: "path", x: 5, y: 6, w: 80, h: 60, points: [0, 30, 40, 0], closed: false, layout: null });
    expect(createMessageFor(path)).toMatchObject({ shapeType: "path", x: 5, y: 6, w: 80, h: 60, points: [0, 30, 40, 0], closed: false });
    expect(createMessageFor(item("shape", "d", { type: "frame", scales: true, clips: true, layout: null }))).toMatchObject({ scales: true, clips: true });
    const ring = item("shape", "r", { type: "path", points: [0, 0, 9, 0, 9, 9, 2, 2, 3, 6, 6, 6], starts: [3], closed: true, layout: null });
    expect(createMessageFor(ring)).toMatchObject({ points: [0, 0, 9, 0, 9, 9, 2, 2, 3, 6, 6, 6], starts: [3], closed: true });
  });
});

describe("pasting", () => {
  beforeEach(clearCopied);

  it("pastes nothing before anything is copied", () => {
    expect(copyToPaste("", "Ship it", 24)).toBeNull();
  });

  it("puts the copy a step from the original, and the next one a step further", () => {
    const token = keep(note);
    expect(copyToPaste(token, "Ship it", 24)!.items).toEqual([{ type: "note.create", x: 124, y: 224, text: "Ship it", color: "yellow" }]);
    expect(copyToPaste(token, "Ship it", 24)!.items).toMatchObject([{ x: 148, y: 248 }]);
  });

  it("starts from the original again after a new copy", () => {
    copyToPaste(keep(note), "", 24);
    expect(copyToPaste(keep(note), "", 24)).toMatchObject({ x: 124, y: 224 });
  });

  it("matches by text when the browser dropped the token, ignoring Windows line ends", () => {
    keep(diagram);
    expect(copyToPaste("", "flowchart TD\r\n  A --> B", 10)!.items).toMatchObject([{ type: "diagram.create", x: 10, y: 10, w: 300, h: 200 }]);
  });

  it("ignores other clipboard contents, an empty clipboard and old tokens", () => {
    const old = keep(note);
    keep(diagram);
    expect(copyToPaste(old, "Ship it", 24)).toBeNull();
    expect(copyToPaste("", "something else", 24)).toBeNull();
    expect(copyToPaste("", "", 24)).toBeNull();
  });

  it("moves several together, a stroke by its points", () => {
    expect(copyToPaste(keep(stroke, shape), "", 24)).toMatchObject({
      items: [
        { type: "stroke.create", points: [36, 46, 64, 84] },
        { type: "shape.create", shapeType: "rect", x: 124, y: 24, w: 50, h: 60 },
      ],
    });
  });

  it("puts one with a frame beside the last, where nothing lies, but doesn't look for ever", () => {
    const frame = item("shape", "frame", { type: "frame", x: 10, w: 152, h: 80, text: "", layout: null });
    let token = keep(frame);
    copyToPaste(token, "", 24);
    expect(copyToPaste(token, "", 24)).toMatchObject({ x: 410, y: 0, items: [{ x: 410, y: 0 }] });
    token = keep(frame);
    expect(copyToPaste(token, "", 24, ({ x }) => x > 500)).toMatchObject({ x: 610, y: 0 });
    expect(copyToPaste(token, "", 24, () => false)).not.toBeNull();
  });
});

describe("named colours", () => {
  const brand = { id: "b", name: "Brand", value: "#ff0000" };
  const box = item("shape", "s", {
    type: "rect",
    text: "",
    w: 50,
    h: 60,
    fill: "#ff0000",
    fillName: "b",
    stroke: "#ff0000",
    strokeName: "gone",
    textColor: null,
    textColorName: null,
  });
  const fillsOn = (there: (typeof brand)[]) => {
    const [msg] = itemsFor(copyOf(["s"], [box, note], new Map(), new Map(), [brand])!, there);
    return msg as { fill?: string; fillName?: string | null; strokeName?: string | null };
  };

  it("go with a copy, and are left out of one that has none", () => {
    expect(createMessageFor(box)).toMatchObject({ fill: "#ff0000", fillName: "b" });
    expect(Object.keys(createMessageFor(shape))).not.toContain("fillName");
    expect(createMessageFor(box)).not.toHaveProperty("textColorName");
    expect(createMessageFor({ kind: "shape", item: { ...box.item, fillOpacity: 0.4 } } as AddedItem)).toMatchObject({ fillOpacity: 0.4 });
    const faded = { fade: "#0000ff", fadeName: "b", fadeOpacity: 0, fadeAngle: 90, fadeFrom: 5, fadeTo: 60 };
    expect(createMessageFor({ kind: "shape", item: { ...box.item, ...faded } } as AddedItem)).toMatchObject(faded);
  });

  it("are another canvas's there, when it has the same name and colour", () => {
    expect(fillsOn([{ ...brand, id: "theirs", name: "brand" }])).toMatchObject({ fill: "#ff0000", fillName: "theirs", strokeName: null });
    expect(fillsOn([{ ...brand, value: "#00ff00" }])).toMatchObject({ fill: "#ff0000", fillName: null });
    expect(fillsOn([])).toMatchObject({ fill: "#ff0000", fillName: null });
  });
});
