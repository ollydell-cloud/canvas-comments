import type { Anchor, Canvas, Note, Thread } from "../shared/protocol.js";
import type { Request, WithoutId } from "./useRealtime.js";

/**
 * Undo and redo, after Figma's multiplayer undo: each person undoes only their own changes, and a
 * step is applied to the canvas as it is now, not as it was. Undoing a step records, at that
 * moment, the step that redoes it (and redoing records the undo), so undoing a lot and redoing
 * back to the present leaves the canvas as it was, even if others changed it in between.
 *
 * A step says what a thing should become ("this thread resolved", "this comment's text is …").
 * Deleting and restoring are steps too: the server keeps a deleted comment for a day, and only
 * whoever deleted it can restore it (comment.restore).
 */
export type Step =
  | { kind: "delete"; threadId: string; commentId: string }
  | { kind: "restore"; threadId: string; commentId: string }
  | { kind: "edit"; threadId: string; commentId: string; body: string }
  | { kind: "resolve"; threadIds: string[]; resolved: boolean }
  | { kind: "move"; threadId: string; anchor: Anchor }
  | { kind: "like"; threadId: string; commentId: string; liked: boolean }
  | { kind: "rename"; canvasId: string; name: string }
  | { kind: "lock"; canvasId: string; locked: boolean }
  | { kind: "note"; noteId: string; fields: NoteFields }
  | { kind: "noteDelete"; noteId: string }
  | { kind: "noteRestore"; noteId: string };

/** The parts of a sticky note a step can set. */
export type NoteFields = Partial<Pick<Note, "text" | "color" | "x" | "y">>;

/** A step on the undo or redo list, with what the person did, for the buttons: "reply", "resolve". */
export interface Entry {
  step: Step;
  label: string;
  /**
   * Entries with the same key in a row are one step: the first is kept (it takes things back to
   * before them all). Used for typing in a sticky note, saved as you go.
   */
  merge?: string;
}

/** The canvas now, and who's asking. */
export interface State {
  me: string;
  threads: ReadonlyMap<string, Thread>;
  notes: ReadonlyMap<string, Note>;
  canvas: Canvas | null;
}

/** A message that can carry a request id, without it. */
export type Change = WithoutId<Request>;

const commentIn = (state: State, threadId: string, commentId: string) => state.threads.get(threadId)?.comments.find((c) => c.id === commentId);
/** The fields of `fields` that differ from the note's. */
const differing = (note: Note, fields: NoteFields): NoteFields =>
  Object.fromEntries(Object.entries(fields).filter(([key, value]) => note[key as keyof NoteFields] !== value)) as NoteFields;
/** The note's current values of the fields given. */
const currentOf = (note: Note, fields: NoteFields): NoteFields =>
  Object.fromEntries(Object.keys(fields).map((key) => [key, note[key as keyof NoteFields]])) as NoteFields;
/** x and y go together in note.update. */
const withBothCoordinates = (note: Note, fields: NoteFields): NoteFields =>
  "x" in fields || "y" in fields ? { ...fields, x: fields.x ?? note.x, y: fields.y ?? note.y } : fields;
const sameAnchor = (a: Anchor, b: Anchor) => a.x === b.x && a.y === b.y && a.zoom === b.zoom && a.objectId === b.objectId;

/**
 * The message that applies `step` to the canvas now. "unchanged" if it's already that way (someone
 * else got there first: nothing to do). A step about a thread that has gone is still sent, so the
 * server says why it can't be done.
 */
export function messageFor(step: Step, state: State): Change | "unchanged" {
  switch (step.kind) {
    case "delete": {
      const comment = commentIn(state, step.threadId, step.commentId);
      if (state.threads.has(step.threadId) && (!comment || comment.deleted)) return "unchanged";
      return { type: "comment.delete", threadId: step.threadId, commentId: step.commentId };
    }
    case "restore": {
      const comment = commentIn(state, step.threadId, step.commentId);
      if (comment && !comment.deleted) return "unchanged";
      return { type: "comment.restore", threadId: step.threadId, commentId: step.commentId };
    }
    case "edit": {
      const comment = commentIn(state, step.threadId, step.commentId);
      if (comment?.body === step.body) return "unchanged";
      return { type: "comment.edit", threadId: step.threadId, commentId: step.commentId, body: step.body };
    }
    case "like": {
      const comment = commentIn(state, step.threadId, step.commentId);
      if (comment && comment.likes.includes(state.me) === step.liked) return "unchanged";
      return { type: "comment.like", threadId: step.threadId, commentId: step.commentId };
    }
    case "move": {
      const thread = state.threads.get(step.threadId);
      if (thread && sameAnchor(thread.anchor, step.anchor)) return "unchanged";
      return { type: "thread.move", threadId: step.threadId, anchor: step.anchor };
    }
    case "resolve": {
      const present = step.threadIds.filter((id) => state.threads.has(id));
      const toChange = present.filter((id) => state.threads.get(id)!.resolved !== step.resolved);
      if (present.length > 0 && toChange.length === 0) return "unchanged";
      const ids = present.length > 0 ? toChange : step.threadIds.slice(0, 1); // all gone: let the server say so
      if (ids.length === 1) return { type: "thread.resolve", threadId: ids[0]!, resolved: step.resolved };
      return { type: "threads.resolve", threadIds: ids, resolved: step.resolved };
    }
    case "rename":
      if (state.canvas?.id === step.canvasId && state.canvas.name === step.name) return "unchanged";
      return { type: "canvas.rename", canvasId: step.canvasId, name: step.name };
    case "lock":
      if (state.canvas?.id === step.canvasId && state.canvas.locked === step.locked) return "unchanged";
      return { type: "canvas.lock", canvasId: step.canvasId, locked: step.locked };
    case "note": {
      const note = state.notes.get(step.noteId);
      if (!note) return { type: "note.update", noteId: step.noteId, ...step.fields }; // gone: the server says so
      const fields = differing(note, step.fields);
      if (Object.keys(fields).length === 0) return "unchanged";
      return { type: "note.update", noteId: step.noteId, ...withBothCoordinates(note, fields) };
    }
    case "noteDelete":
      if (!state.notes.has(step.noteId)) return "unchanged";
      return { type: "note.delete", noteId: step.noteId };
    case "noteRestore":
      if (state.notes.has(step.noteId)) return "unchanged";
      return { type: "note.restore", noteId: step.noteId };
  }
}

/**
 * The step that takes the canvas back to how it is now, once `step` is applied: worked out from
 * the canvas now, just before applying it. Null when there's nothing to take back to (e.g. the
 * thread has gone).
 */
export function inverse(step: Step, state: State): Step | null {
  switch (step.kind) {
    case "delete":
      return { kind: "restore", threadId: step.threadId, commentId: step.commentId };
    case "restore":
      return { kind: "delete", threadId: step.threadId, commentId: step.commentId };
    case "edit": {
      const comment = commentIn(state, step.threadId, step.commentId);
      return comment && !comment.deleted ? { ...step, body: comment.body } : null;
    }
    case "like": {
      const comment = commentIn(state, step.threadId, step.commentId);
      return comment ? { ...step, liked: comment.likes.includes(state.me) } : null;
    }
    case "move": {
      const thread = state.threads.get(step.threadId);
      return thread ? { ...step, anchor: thread.anchor } : null;
    }
    case "resolve": {
      const ids = step.threadIds.filter((id) => state.threads.has(id) && state.threads.get(id)!.resolved !== step.resolved);
      return ids.length > 0 ? { kind: "resolve", threadIds: ids, resolved: !step.resolved } : null;
    }
    case "rename":
      return state.canvas?.id === step.canvasId ? { ...step, name: state.canvas.name } : null;
    case "lock":
      return state.canvas?.id === step.canvasId ? { ...step, locked: state.canvas.locked } : null;
    case "note": {
      const note = state.notes.get(step.noteId);
      return note ? { ...step, fields: currentOf(note, withBothCoordinates(note, step.fields)) } : null;
    }
    case "noteDelete":
      return { kind: "noteRestore", noteId: step.noteId };
    case "noteRestore":
      return { kind: "noteDelete", noteId: step.noteId };
  }
}

/**
 * How to undo a change the person is sending, worked out from the canvas just before it, with a
 * label for the buttons. Null for messages that can't be undone (or need the server's answer
 * first: a new thread or reply is undone with addedStep()).
 */
export function undoFor(msg: Change, state: State): Entry | null {
  switch (msg.type) {
    case "comment.edit": {
      const step = inverse({ kind: "edit", threadId: msg.threadId, commentId: msg.commentId, body: msg.body }, state);
      return step && { step, label: "edit" };
    }
    case "comment.like": {
      const comment = commentIn(state, msg.threadId, msg.commentId);
      if (!comment) return null;
      const liked = comment.likes.includes(state.me);
      return { step: { kind: "like", threadId: msg.threadId, commentId: msg.commentId, liked }, label: liked ? "unlike" : "like" };
    }
    case "comment.delete":
      return { step: { kind: "restore", threadId: msg.threadId, commentId: msg.commentId }, label: "delete" };
    case "thread.resolve": {
      const step = inverse({ kind: "resolve", threadIds: [msg.threadId], resolved: msg.resolved }, state);
      return step && { step, label: msg.resolved ? "resolve" : "reopen" };
    }
    case "threads.resolve": {
      const resolved = msg.resolved !== false;
      const step = inverse({ kind: "resolve", threadIds: msg.threadIds, resolved }, state);
      return step && { step, label: resolved ? "resolve all" : "reopen all" };
    }
    case "thread.move": {
      const step = inverse({ kind: "move", threadId: msg.threadId, anchor: msg.anchor }, state);
      return step && { step, label: "move" };
    }
    case "canvas.rename": {
      const step = inverse({ kind: "rename", canvasId: msg.canvasId, name: msg.name }, state);
      return step && { step, label: "rename" };
    }
    case "canvas.lock": {
      const step = inverse({ kind: "lock", canvasId: msg.canvasId, locked: msg.locked }, state);
      return step && { step, label: msg.locked ? "lock" : "unlock" };
    }
    case "note.update": {
      const { type: _type, noteId, ...fields } = msg;
      const step = inverse({ kind: "note", noteId, fields }, state);
      const label = "text" in fields ? "note text" : "color" in fields ? "note colour" : "move note";
      return step && { step, label };
    }
    case "note.delete":
      return state.notes.has(msg.noteId) ? { step: { kind: "noteRestore", noteId: msg.noteId }, label: "delete note" } : null;
    default:
      return null;
  }
}

/**
 * How to undo a new thread or reply, from the thread the server sent back and the thread before
 * (undefined for a new thread): delete the person's comment that wasn't there before.
 */
export function addedStep(after: Thread, before: Thread | undefined, me: string): Entry | null {
  const had = new Set(before?.comments.map((c) => c.id));
  const added = [...after.comments].reverse().find((c) => c.author === me && !had.has(c.id));
  if (!added) return null;
  return { step: { kind: "delete", threadId: after.id, commentId: added.id }, label: before ? "reply" : "new comment" };
}

/** Adds an entry to the end of a list, keeping the latest `max`; one with the last entry's merge key is already covered by it. */
export function pushEntry(list: Entry[], entry: Entry, max: number): Entry[] {
  if (entry.merge !== undefined && list.at(-1)?.merge === entry.merge) return list;
  return [...list, entry].slice(-max);
}
