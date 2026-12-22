import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createNote } from "./notes.js";
import { FileBackend } from "./persistence.js";
import { NoteStore, savingOnce } from "./store.js";

const CANVAS = "11111111-1111-4111-8111-111111111111";
let dir: string;
beforeEach(async () => void (dir = await mkdtemp(path.join(os.tmpdir(), "saving-"))));
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});
const saved = async () => (JSON.parse(await readFile(path.join(dir, `${CANVAS}.json`), "utf8")) as { notes: { text: string }[] }).notes.map((n) => n.text);
const note = (text: string) => createNote(CANVAS, "Ada", 0, 0, "yellow", text);

it("writes a file once for many changes, with all of them in it", async () => {
  const write = vi.spyOn(FileBackend.prototype, "write");
  const notes = new NoteStore(dir);
  await savingOnce(async () => {
    for (const text of ["a", "b", "c"]) await savingOnce(() => notes.put(note(text)));
    expect(write).not.toHaveBeenCalled();
    expect(notes.count(CANVAS)).toBe(3);
  });
  expect(write).toHaveBeenCalledTimes(1);
  expect(await saved()).toEqual(["a", "b", "c"]);
});

it("saves what was changed before a failure", async () => {
  const notes = new NoteStore(dir);
  const run = savingOnce(async () => {
    await notes.put(note("a"));
    throw new Error("later");
  });
  await expect(run).rejects.toThrow("later");
  expect(await saved()).toEqual(["a"]);
});

it("saves as usual what carries on after it has ended", async () => {
  const notes = new NoteStore(dir);
  let later: Promise<void> | undefined;
  await savingOnce(async () => {
    later = new Promise<void>((done) => setTimeout(done, 20)).then(() => notes.put(note("late")));
  });
  await later;
  expect(await saved()).toEqual(["late"]);
});
