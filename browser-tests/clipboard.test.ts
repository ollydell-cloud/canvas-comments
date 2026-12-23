import type { Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import type { NewItemMessage } from "../src/shared/protocol.js";
import { App, addNote, isLive, layer, layers, noteWith, polling, shows } from "./browserkit.js";

const app = App.forTests();

/** The lists a canvas's items come in. */
const LISTS = ["notes", "checklists", "diagrams", "shapes", "images", "videos", "widgets", "models", "strokes"] as const;
type Item = Record<string, unknown> & { id: string; x: number; y: number; z: number };

/** Everything on a canvas now, as the server has it, the lowest first. */
async function itemsOn(canvasId: string): Promise<Item[]> {
  const eve = await app.server.person("Eve", canvasId);
  const snapshot = (await eve.sees("snapshot")) as unknown as Record<string, Item[]>;
  eve.leave();
  return LISTS.flatMap((list) => snapshot[list]!).sort((a, b) => a.z - b.z);
}
/** What makes an item the way it is: not which it is, where it is, or when and by whom it was made. */
function look(item: Item): object {
  const { tasks, ...rest } = item;
  const about = Object.fromEntries(Object.entries(rest).filter(([field]) => !/^(id|x|y|z|\w+(At|By)|author)$/.test(field)));
  return { ...about, ...(Array.isArray(tasks) && { tasks: (tasks as { text: string; done: boolean }[]).map(({ text, done }) => ({ text, done })) }) };
}

/** Bo on a canvas with these on it, with Layers open, allowed to use the clipboard. */
async function bosCanvas(...items: NewItemMessage[]) {
  const canvasId = await app.server.canvas("Olga");
  const olga = await app.server.person("Olga", canvasId);
  const added = await olga.ask({ type: "items.create", items });
  if (added.type !== "items.added") throw new Error(JSON.stringify(added));
  const bo = await app.open("Bo", `/c/${canvasId}`, { permissions: ["clipboard-read", "clipboard-write"] });
  await isLive(bo);
  await bo.keyboard.press("p");
  await shows(layers(bo));
  return { bo, canvasId };
}
const clipboard = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as { navigator: { clipboard: { readText(): Promise<string> } } }).navigator.clipboard.readText());
const putOnClipboard = (page: Page, text: string) =>
  page.evaluate(
    (t) => (globalThis as unknown as { navigator: { clipboard: { writeText(text: string): Promise<void> } } }).navigator.clipboard.writeText(t),
    text,
  );

/** One of each kind, looking like no new one does, by its name in Layers; and the text other apps get for it. */
const EACH: [name: string, text: string, item: NewItemMessage][] = [
  ["Milk", "Milk", { type: "note.create", x: 0, y: 0, color: "pink", text: "Milk" }],
  [
    "Checklist",
    "Trip\n- [x] Pack\n- [ ] Go",
    { type: "checklist.create", x: 300, y: 0, w: 340, title: "Trip", tasks: [{ text: "Pack", done: true }, { text: "Go" }] },
  ],
  ["Diagram", "flowchart LR\n  A --> B", { type: "diagram.create", x: 0, y: 500, w: 500, h: 300, source: "flowchart LR\n  A --> B" }],
  [
    "Box",
    "Box",
    { type: "shape.create", shapeType: "ellipse", x: 700, y: 0, w: 200, h: 120, rotation: 30, text: "Box", fill: "#ffcc00", strokeWidth: 5, fontSize: 30 },
  ],
  ["YouTube", "https://www.youtube.com/watch?v=dQw4w9WgXcQ", { type: "video.create", x: 600, y: 500, w: 500, h: 320, url: "https://youtu.be/dQw4w9WgXcQ" }],
  ["Riders", "Riders (simulated) · Number", { type: "widget.create", x: 1200, y: 500, w: 420, h: 300, feedId: "sim.riders", view: "kpi" }],
  ["Cube", "3D model · Cube", { type: "model.create", x: 1000, y: 0, w: 250, h: 250, assetId: "cube", color: "#00aa55", finish: "metal", explode: 0.4 }],
  ["Highlight", "1 item from Canvas Comments", { type: "stroke.create", points: [0, 900, 200, 950, 400, 900], color: "green", width: 20 }],
];

describe("copy and paste", () => {
  it("makes an exact copy of any kind of item, a step away, and gives other apps its words", async () => {
    const { bo, canvasId } = await bosCanvas(...EACH.map(([, , item]) => item));
    for (const [i, [name, text]] of EACH.entries()) {
      await layer(bo, name).last().click();
      await bo.keyboard.press("Control+c");
      expect(await clipboard(bo)).toBe(text);
      await bo.keyboard.press("Control+v");
      await expect.poll(() => layer(bo, name).count(), polling).toBe(2);
      const items = await itemsOn(canvasId);
      const [original, copy] = [items[i]!, items.at(-1)!];
      expect(look(copy)).toEqual(look(original));
      expect(copy.x - original.x).toBeGreaterThan(0);
      expect(copy.y - original.y).toBe(copy.x - original.x);
    }
    expect(await itemsOn(canvasId)).toHaveLength(2 * EACH.length);
  });

  it("takes a frame with what's in it, beside the first, and to another canvas", async () => {
    const { bo, canvasId } = await bosCanvas(
      { type: "shape.create", shapeType: "frame", x: 0, y: 0, w: 600, h: 400, text: "Plan" },
      { type: "note.create", x: 100, y: 100, color: "blue", text: "Inside" },
      { type: "note.create", x: 700, y: 100, color: "blue", text: "Outside" },
    );
    await layer(bo, "Plan").click();
    await bo.keyboard.press("Control+c");
    await bo.keyboard.press("Control+v");
    await expect.poll(async () => (await itemsOn(canvasId)).length, polling).toBe(5);
    const [frame, , outside, copy, inside] = await itemsOn(canvasId);
    expect(copy).toMatchObject({ type: "frame", text: "Plan", y: 0 });
    expect(copy!.x).toBeGreaterThan(outside!.x + 200 - 1); // where nothing lies
    expect(inside).toMatchObject({ text: "Inside", x: copy!.x + 100, y: 100 });
    expect(frame!.x).toBe(0);

    // The app keeps the copy when Bo goes to another canvas in it.
    await bo.getByRole("link", { name: "Dashboard" }).click();
    await bo.getByRole("button", { name: "Create new" }).click();
    await bo.getByRole("radio", { name: /^Blank/ }).check({ force: true });
    await bo.getByRole("button", { name: "Create canvas" }).click();
    await bo.waitForURL((url) => url.pathname.startsWith("/c/") && !url.pathname.endsWith(canvasId));
    app.server.owns(new URL(bo.url()).pathname.slice("/c/".length), "Bo");
    await isLive(bo);
    await bo.keyboard.press("Control+v");
    await shows(noteWith(bo, "Inside"));
  });

  it("adds what comes from other apps and files, but not while writing", async () => {
    const { bo, canvasId } = await bosCanvas({ type: "note.create", x: 0, y: 0, color: "yellow", text: "Milk" });
    const kinds = async () => (await itemsOn(canvasId)).slice(1).map((i) => i.source ?? i.url ?? i.name);
    await putOnClipboard(bo, "just some words");
    await bo.keyboard.press("Control+v");
    await putOnClipboard(bo, "flowchart TD\n  One --> Two");
    await bo.keyboard.press("Control+v");
    await shows(layer(bo, "Diagram"));
    await putOnClipboard(bo, "https://vimeo.com/76979871");
    await bo.keyboard.press("Control+v");
    await shows(layer(bo, "Vimeo"));

    // Files: a picture pasted, then one dropped with a diagram's file on its own.
    await bo.evaluate(async () => {
      const g = globalThis as unknown as Record<string, new (...args: unknown[]) => never> & {
        window: { dispatchEvent(e: unknown): void };
        document: { querySelector(s: string): { dispatchEvent(e: unknown): void } };
        OffscreenCanvas: new (w: number, h: number) => { getContext(type: "2d"): { fillRect(...at: number[]): void }; convertToBlob(): Promise<unknown> };
      };
      const picture = new g.OffscreenCanvas(40, 30);
      picture.getContext("2d").fillRect(0, 0, 40, 30);
      const holding = (parts: unknown, name: string, type: string) => {
        const data = new g.DataTransfer!() as unknown as { items: { add(file: unknown): void } };
        data.items.add(new g.File!([parts], name, { type }));
        return data;
      };
      const blob = await picture.convertToBlob();
      const canvas = g.document.querySelector('[role="region"][aria-label="Canvas"]');
      canvas.dispatchEvent(new g.ClipboardEvent!("paste", { clipboardData: holding(blob, "image.png", "image/png"), bubbles: true, cancelable: true }));
      const at = { clientX: 700, clientY: 400, bubbles: true, cancelable: true };
      canvas.dispatchEvent(new g.DragEvent!("drop", { dataTransfer: holding(blob, "Beach.png", "image/png"), ...at }));
      canvas.dispatchEvent(new g.DragEvent!("drop", { dataTransfer: holding("flowchart LR\n  C --> D", "plan.mmd", ""), ...at }));
    });
    await expect.poll(async () => (await kinds()).length, polling).toBe(5);
    expect((await kinds()).sort()).toEqual(
      ["flowchart TD\n  One --> Two", "https://vimeo.com/76979871", "Pasted picture", "Beach", "flowchart LR\n  C --> D"].sort(),
    );

    // A picture copied here is the same file again, not a new upload.
    await layer(bo, "Beach").click();
    await bo.keyboard.press("Control+c");
    expect(await clipboard(bo)).toBe("Beach");
    await bo.keyboard.press("Control+v");
    await expect.poll(async () => (await kinds()).length, polling).toBe(6);
    const beaches = (await itemsOn(canvasId)).filter((i) => i.name === "Beach");
    expect(look(beaches[1]!)).toEqual(look(beaches[0]!));

    // In a text box, it's the browser's.
    await putOnClipboard(bo, "https://vimeo.com/76979871");
    await addNote(bo, 900, 700, "Link: ");
    await noteWith(bo, "Link:").dblclick();
    await bo.keyboard.press("End");
    await bo.keyboard.press("Control+v");
    await bo.keyboard.press("Escape");
    await shows(noteWith(bo, "Link: https://vimeo.com/76979871"));
    expect(await kinds()).toHaveLength(7);
  });
});
