import { randomUUID } from "node:crypto";
import { CHECKLIST_DEFAULT_WIDTH, type Checklist, type ChecklistTask, LIMITS } from "../shared/protocol.js";
import type { StartingChecklist } from "../shared/checklist.js";
import { excerpt } from "./history.js";
import { cleanNoteCoordinate, cleanZ } from "./notes.js";
import type { ItemChange, ItemRules } from "./sharedItems.js";
import { CONTROL_CHARS, UserError } from "./threads.js";

/** A checklist as saved: deleted ones are kept for LIMITS.trashTtlMs, for checklist.restore (undo). */
export type StoredChecklist = Checklist & { deletedAt: string | null; deletedBy: string | null };

/** What a checklist.update or checklist.tick changed, for History. A new width or layer order isn't recorded. */
export type ChecklistChange = "content" | "position" | "width" | "order" | "ticked" | "unticked";

/** A new checklist's title, when none is given. */
export const DEFAULT_CHECKLIST_TITLE = "Checklist";

/** One line of text: control characters and new lines removed, spaces kept, at most `max` characters. */
function cleanLine(value: unknown, max: number, what: string): string {
  if (typeof value !== "string") throw new UserError(`${what} must be text.`);
  const text = value.replace(CONTROL_CHARS, "").replace(/[\r\n\t]+/g, " ");
  if (text.length > max) throw new UserError(`${what} can be at most ${max} characters.`);
  return text;
}

/** A checklist's title: one line, at most LIMITS.checklistTitleMax characters. May be empty. */
export const cleanChecklistTitle = (value: unknown) => cleanLine(value, LIMITS.checklistTitleMax, "A checklist's title");

/** A task's text: one line, at most LIMITS.checklistTaskMax characters. May be empty (a task just added). */
export const cleanTaskText = (value: unknown) => cleanLine(value, LIMITS.checklistTaskMax, "A task");

/** A task's id, made by the client: 1–64 letters, digits, `_` or `-`. */
export function cleanTaskId(value: unknown): string {
  if (typeof value !== "string" || !/^[\w-]{1,64}$/.test(value)) throw new UserError("Invalid task.");
  return value;
}

/** A width: a finite number from LIMITS.checklistWidthMin to checklistWidthMax, rounded to a whole unit. */
export function cleanChecklistWidth(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < LIMITS.checklistWidthMin || value > LIMITS.checklistWidthMax) {
    throw new UserError(`A checklist's width must be from ${LIMITS.checklistWidthMin} to ${LIMITS.checklistWidthMax}.`);
  }
  return Math.round(value);
}

function taskList<T>(value: unknown, clean: (task: Record<string, unknown>) => T): T[] {
  if (!Array.isArray(value)) throw new UserError("A checklist's tasks must be a list.");
  if (value.length > LIMITS.checklistTasksMax) throw new UserError(`A checklist can hold at most ${LIMITS.checklistTasksMax} tasks.`);
  return value.map((task) => {
    if (typeof task !== "object" || task === null) throw new UserError("Invalid task.");
    return clean(task as Record<string, unknown>);
  });
}

const cleanDone = (value: unknown): boolean | undefined => {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") throw new UserError("A task is done or not.");
  return value;
};

/** A checklist.update's tasks: ids unique, each with its text, and `done` if given. */
export function cleanTasks(value: unknown): { id: string; text: string; done?: boolean }[] {
  const tasks = taskList(value, (t) => ({ id: cleanTaskId(t.id), text: cleanTaskText(t.text), done: cleanDone(t.done) }));
  if (new Set(tasks.map((t) => t.id)).size !== tasks.length) throw new UserError("Each task needs its own id.");
  return tasks;
}

/** A checklist.create's tasks (a pasted copy's), without ids: the server gives them theirs. */
export function cleanNewTasks(value: unknown): ChecklistTask[] {
  return taskList(value, (t) => ({ id: newTaskId(), text: cleanTaskText(t.text), done: cleanDone(t.done) ?? false }));
}

const newTaskId = () => randomUUID().slice(0, 8) + randomUUID().slice(0, 4);

/** The fields of a checklist.create or checklist.update, cleaned; only the ones given. */
export interface ChecklistFields {
  title?: string;
  tasks?: { id: string; text: string; done?: boolean }[];
  x?: number;
  y?: number;
  w?: number;
  z?: number;
}

export function cleanChecklistFields(msg: { title?: unknown; tasks?: unknown; x?: unknown; y?: unknown; w?: unknown; z?: unknown }): ChecklistFields {
  const fields: ChecklistFields = {};
  if (msg.z !== undefined) fields.z = cleanZ(msg.z);
  if (msg.title !== undefined) fields.title = cleanChecklistTitle(msg.title);
  if (msg.tasks !== undefined) fields.tasks = cleanTasks(msg.tasks);
  if ((msg.x === undefined) !== (msg.y === undefined)) throw new UserError("Move a checklist with both x and y.");
  if (msg.x !== undefined) {
    fields.x = cleanNoteCoordinate(msg.x);
    fields.y = cleanNoteCoordinate(msg.y);
  }
  if (msg.w !== undefined) fields.w = cleanChecklistWidth(msg.w);
  return fields;
}

/** A new checklist, from a checklist.create (its fields cleaned, its tasks given ids). */
export function createChecklist(
  canvasId: string,
  author: string,
  place: { x: number; y: number; w?: number },
  title: string,
  tasks: ChecklistTask[],
  now = new Date(),
  id: string = randomUUID(),
): StoredChecklist {
  const at = now.toISOString();
  return {
    id,
    canvasId,
    x: place.x,
    y: place.y,
    w: place.w ?? CHECKLIST_DEFAULT_WIDTH,
    title,
    tasks,
    z: Date.parse(at), // the server puts a new checklist on top (topZ in index.ts)
    createdBy: author,
    createdAt: at,
    updatedBy: author,
    updatedAt: at,
    deletedAt: null,
    deletedBy: null,
  };
}

/**
 * Applies `fields` to the checklist, and says what changed (nothing if they were already so). New
 * tasks start as given (not done, unless undo brings one back done); tasks still there keep their
 * `done`, which only checklist.tick changes, so an edit never undoes someone else's tick.
 */
export function updateChecklist(checklist: StoredChecklist, fields: ChecklistFields, author: string, now = new Date()): ChecklistChange[] {
  const changes: ChecklistChange[] = [];
  let content = false;
  if (fields.title !== undefined && fields.title !== checklist.title) {
    checklist.title = fields.title;
    content = true;
  }
  if (fields.tasks !== undefined) {
    const before = new Map(checklist.tasks.map((t) => [t.id, t]));
    const tasks = fields.tasks.map((t) => ({ id: t.id, text: t.text, done: before.get(t.id)?.done ?? t.done ?? false }));
    if (JSON.stringify(tasks) !== JSON.stringify(checklist.tasks)) {
      checklist.tasks = tasks;
      content = true;
    }
  }
  if (content) changes.push("content");
  if (fields.x !== undefined && fields.y !== undefined && (fields.x !== checklist.x || fields.y !== checklist.y)) {
    checklist.x = fields.x;
    checklist.y = fields.y;
    changes.push("position");
  }
  if (fields.w !== undefined && fields.w !== checklist.w) {
    checklist.w = fields.w;
    changes.push("width");
  }
  if (fields.z !== undefined && fields.z !== checklist.z) {
    checklist.z = fields.z;
    changes.push("order");
  }
  if (changes.length > 0) {
    checklist.updatedBy = author;
    checklist.updatedAt = now.toISOString();
  }
  return changes;
}

/** Ticks or unticks a task; returns the task if it changed, null if it already was so. */
export function tickTask(checklist: StoredChecklist, taskId: unknown, done: unknown, author: string, now = new Date()): ChecklistTask | null {
  const id = cleanTaskId(taskId);
  if (typeof done !== "boolean") throw new UserError("A task is done or not.");
  const task = checklist.tasks.find((t) => t.id === id);
  if (!task) throw new UserError("That task no longer exists.");
  if (task.done === done) return null;
  task.done = done;
  checklist.updatedBy = author;
  checklist.updatedAt = now.toISOString();
  return task;
}

/** A checklist as clients see it: without the deleted fields. */
export function publicChecklist({ deletedAt: _deletedAt, deletedBy: _deletedBy, ...checklist }: StoredChecklist): Checklist {
  return checklist;
}

/**
 * What's particular to checklists when one is changed, deleted or brought back (sharedItems.ts). Its
 * update has one field more than checklist.update: `ticks`, the tasks to tick or untick.
 */
export const CHECKLIST_RULES: ItemRules<StoredChecklist, ChecklistChange> = {
  kind: "checklist",
  name: "checklist",
  plural: "checklists",
  max: LIMITS.checklistsMax,
  update: (checklist, { ticks, ...fields }, author) => {
    const changes: ItemChange<ChecklistChange>[] = updateChecklist(checklist, cleanChecklistFields(fields), author);
    for (const { id, done } of (ticks ?? []) as readonly { id: unknown; done: unknown }[]) {
      const task = tickTask(checklist, id, done, author);
      if (task) changes.push({ change: task.done ? "ticked" : "unticked", to: excerpt(task.text) });
    }
    return changes;
  },
  fromPerson: {
    // A person ticks with checklist.tick alone, so saving what they're writing never undoes someone else's tick.
    update: ({ ticks: _ticks, ...fields }) => fields,
    tick: ({ taskId, done }) => ({ ticks: [{ id: taskId, done }] }),
  },
  // An assistant gives the whole list. A task without an id is new; one with an id is ticked or unticked, if it says so.
  fromAssistant: (_checklist, { x, y, w, z, title, tasks }) => {
    const listed = tasks?.map((t) => ({ id: t.id ?? newTaskId(), text: t.text, done: t.done }));
    return { x, y, w, z, title, tasks: listed, ticks: listed?.filter((t) => t.done !== undefined) };
  },
  toPublic: publicChecklist,
  subject: (checklist) => excerpt(checklist.title),
  history: {
    content: "checklist.edited",
    position: "checklist.moved",
    width: null,
    order: null,
    ticked: "checklist.ticked",
    unticked: "checklist.unticked",
  },
  folds: ["checklist.edited"], // typing in a checklist saves it about once a second
};

/**
 * The checklists a new canvas of its kind starts with (STARTING_CHECKLISTS), created by nobody in
 * particular: `by` is the canvas's owner, or "Canvas Comments" for the default canvas. Each keeps
 * its starting place's id, so comments pinned to a kind's old fixed checklist stay on it, and
 * they're stacked in order, the first at the bottom.
 */
export function seedChecklists(canvasId: string, starting: readonly StartingChecklist[], by: string, now = new Date()): StoredChecklist[] {
  return starting.map((c, i) => {
    const checklist = createChecklist(
      canvasId,
      by,
      { x: c.x, y: c.y, w: c.w },
      c.title,
      c.tasks.map((t, k) => ({ id: `t${k + 1}`, text: t.text, done: t.done })),
      now,
      c.id,
    );
    checklist.z = i + 1; // below everything added later, which gets the time as its z
    return checklist;
  });
}
