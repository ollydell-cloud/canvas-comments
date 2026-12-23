import { describe, expect, it } from "vitest";
import { addNote, App, drag, gone, isAt, noteWith, pinWith, placeOf, polling, shows, startThread } from "./browserkit.js";

const app = App.forTests();

describe("a sticky note", () => {
  it("is written, moved with its comment, undone and redone, for both people", async () => {
    const { pages } = await app.together("Bo", "Eve");
    const [bo, eve] = pages;
    await addNote(bo, 300, 250, "Buy milk");
    const [mine, hers] = [noteWith(bo, "Buy milk"), noteWith(eve, "Buy milk")];
    const start = await placeOf(mine);
    await isAt(hers, start);
    await startThread(eve, start.x + 100, start.y - 100, "Oat milk");
    const pin = pinWith(bo, "Oat milk");
    await shows(pin);
    const pinned = await placeOf(pin);

    await drag(bo, { x: start.x + 30, y: start.y - 30 }, { x: start.x + 150, y: start.y + 30 });
    const [moved, pinMoved] = [
      { x: start.x + 120, y: start.y + 60 },
      { x: pinned.x + 120, y: pinned.y + 60 },
    ];
    for (const page of [bo, eve]) {
      await isAt(noteWith(page, "Buy milk"), moved);
      await isAt(pinWith(page, "Oat milk"), pinMoved);
    }
    await bo.keyboard.press("Control+z");
    await isAt(hers, start);
    await isAt(pinWith(eve, "Oat milk"), pinned);
    await bo.keyboard.press("Control+Shift+z");
    await isAt(hers, moved);
  });

  it("keeps undo to the words while it's written in", async () => {
    const { pages } = await app.together("Bo", "Eve");
    const [bo, eve] = pages;
    await addNote(bo, 300, 250, "One");
    await noteWith(bo, "One").dblclick();
    const box = bo.getByLabel("Sticky note text");
    await box.press("End");
    await bo.keyboard.type(" two");
    await shows(noteWith(eve, "One two"));
    await bo.keyboard.press("Control+z");
    await expect.poll(() => box.inputValue(), polling).not.toBe("One two");
    await shows(bo.getByLabel("Sticky note text")); // still there to write in: the note itself wasn't undone
    await bo.keyboard.press("Escape");
    await gone(noteWith(eve, "One two"));
  });
});

describe("on a slow connection, undo", () => {
  /** Bo's page, 400 ms from the server each way, with two notes of his, One selected. */
  async function bosNotes() {
    const canvasId = await app.server.canvas("Olga");
    const bo = await app.openSlowly("Bo", `/c/${canvasId}`, 400);
    await addNote(bo, 250, 200, "One");
    await addNote(bo, 550, 200, "Two");
    const { x, y } = await placeOf(noteWith(bo, "One"));
    await bo.mouse.click(x + 30, y - 30);
    return { canvasId, bo };
  }

  it("takes back the change just made, not the one before it", async () => {
    const { bo } = await bosNotes();
    await bo.keyboard.press("Delete");
    await bo.keyboard.press("Control+z"); // the server hasn't even heard of the delete
    await shows(bo.getByText("Undid “delete note”."));
    expect(await noteWith(bo, "One").count()).toBe(1);
    expect(await noteWith(bo, "Two").count()).toBe(1);
    await bo.keyboard.press("Control+Shift+z");
    await gone(noteWith(bo, "One"));
    await bo.keyboard.press("Control+z");
    await shows(noteWith(bo, "One"));
  });

  it("takes back nothing when the change just made is refused", async () => {
    const { canvasId, bo } = await bosNotes();
    const olga = await app.server.person("Olga", canvasId);
    const one = (await olga.sees("snapshot")).notes.find((n) => n.text === "One")!;
    await olga.ask({ type: "items.flags", items: [{ id: one.id, locked: true }] });
    await bo.keyboard.press("Delete"); // he hasn't been told it's locked
    await bo.keyboard.press("Control+z");
    await shows(bo.getByText(/That item is locked/));
    // What he does next comes after anything undo would have sent.
    await addNote(bo, 250, 550, "Three");
    for (const text of ["One", "Two"]) expect(await noteWith(bo, text).count()).toBe(1);
  });
});

describe("a checklist", () => {
  it("is ticked, and unticked by undo straight after", async () => {
    const canvasId = await app.server.canvas("Olga");
    const olga = await app.server.person("Olga", canvasId);
    await olga.ask({ type: "checklist.create", x: -100, y: -100, title: "Trip", tasks: [{ text: "Pack" }, { text: "Book" }] });
    const [bo, eve] = [await app.open("Bo", `/c/${canvasId}`), await app.open("Eve", `/c/${canvasId}`)];
    const [mine, hers] = [bo.getByRole("checkbox", { name: "Pack" }), eve.getByRole("checkbox", { name: "Pack" })];
    await shows(hers);
    await mine.click();
    await expect.poll(() => hers.isChecked(), polling).toBe(true);
    await bo.keyboard.press("Control+z"); // the tick box still has the focus
    await expect.poll(() => hers.isChecked(), polling).toBe(false);
    await bo.keyboard.press("Control+y");
    await expect.poll(() => hers.isChecked(), polling).toBe(true);
  });
});

describe("several items", () => {
  it("are selected, dragged, copied, deleted and brought back together", async () => {
    const { pages } = await app.together("Bo", "Eve");
    const [bo, eve] = pages;
    await addNote(bo, 250, 200, "One");
    await addNote(bo, 550, 200, "Two");
    const places = async () => [await placeOf(noteWith(bo, "One")), await placeOf(noteWith(bo, "Two"))] as const;
    const [one, two] = await places();
    await bo.keyboard.press("Control+a");
    await shows(bo.getByRole("group", { name: "2 selected items" }));
    await drag(bo, { x: one.x + 30, y: one.y - 30 }, { x: one.x + 70, y: one.y + 30 });
    await isAt(noteWith(eve, "One"), { x: one.x + 40, y: one.y + 60 });
    await isAt(noteWith(eve, "Two"), { x: two.x + 40, y: two.y + 60 });

    await bo.keyboard.press("Control+c");
    await bo.keyboard.press("Control+v");
    for (const text of ["One", "Two"]) await expect.poll(() => noteWith(eve, text).count(), polling).toBe(2);
    await bo.keyboard.press("Control+z");
    for (const text of ["One", "Two"]) await expect.poll(() => noteWith(eve, text).count(), polling).toBe(1);

    await bo.keyboard.press("Control+a");
    await bo.keyboard.press("Delete");
    for (const text of ["One", "Two"]) await gone(noteWith(eve, text));
    await bo.keyboard.press("Control+z");
    for (const text of ["One", "Two"]) await shows(noteWith(eve, text));
  });

  it("are hidden and locked in Layers, for everyone", async () => {
    const { pages } = await app.together("Bo", "Eve");
    const [bo, eve] = pages;
    await addNote(bo, 250, 200, "One");
    await addNote(bo, 550, 200, "Two");
    const [first, second] = [await placeOf(noteWith(eve, "One")), await placeOf(noteWith(eve, "Two"))];
    const apart = [second.x - first.x, second.y - first.y];
    await bo.keyboard.press("p");
    await bo.getByRole("button", { name: "Hide One" }).click();
    await gone(noteWith(eve, "One"));
    await shows(noteWith(eve, "Two"));
    await bo.getByRole("button", { name: "Lock Two" }).click();
    const two = noteWith(eve, "Two");
    await expect.poll(() => two.getAttribute("data-locked"), polling).not.toBeNull();
    const at = await placeOf(two);
    await drag(eve, { x: at.x + 30, y: at.y - 30 }, { x: at.x + 210, y: at.y - 30 });
    await bo.getByRole("button", { name: "Hide One" }).click();
    await shows(noteWith(eve, "One"));
    // Dragging a locked note moves the view instead, so the two are as far apart as before.
    const [one, now] = [await placeOf(noteWith(eve, "One")), await placeOf(two)];
    expect([now.x - one.x, now.y - one.y]).toEqual(apart);
  });
});
