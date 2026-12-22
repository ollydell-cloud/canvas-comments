import { randomUUID } from "node:crypto";
import {
  AGENT_MARK,
  AVATAR_COLOR_PATTERN,
  LIMITS,
  agentNameFor,
  isAgentName,
  type Anchor,
  type Canvas,
  type Comment,
  type Thread,
} from "../shared/protocol.js";
import { mentionReplyOwner } from "../shared/mentions.js";

/** Thrown for bad requests; the message is sent back to the client that sent it. */
export class UserError extends Error {}

// Control characters are what this strips, so the pattern has to contain them.
// oxlint-disable-next-line no-control-regex
export const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/** Room for what an assistant's name adds to its person's: "OpenRouter (for …)", "✨ …'s assistant". */
const ASSISTANT_NAME_EXTRA = 20;

/** A name to look someone up by: anyone shown in the app, AI assistants included, which cleanAuthor() refuses as usernames. */
export function cleanShownName(value: unknown): string {
  const name = typeof value === "string" ? value.replace(CONTROL_CHARS, "").replace(/\s+/g, " ").trim() : "";
  if (!name || name.length > LIMITS.authorMax + ASSISTANT_NAME_EXTRA) throw new UserError("Whose activity? Give a name.");
  return name;
}

export function cleanAuthor(value: unknown): string {
  if (typeof value !== "string") throw new UserError("Username is required.");
  const author = value.replace(CONTROL_CHARS, "").replace(/\s+/g, " ").trim();
  if (!author) throw new UserError("Username is required.");
  if (author.length > LIMITS.authorMax) {
    throw new UserError(`Username must be at most ${LIMITS.authorMax} characters.`);
  }
  // "✨ Ada's assistant" is how an AI assistant acting for Ada is shown, and it replies under that name: nobody can type one.
  if (isAgentName(author)) throw new UserError(`Usernames starting with ${AGENT_MARK} are kept for AI assistants.`);
  // "Claude (for Ada)" is how an assistant replies to Ada's mention (shared/mentions.ts).
  if (mentionReplyOwner(author) !== null) throw new UserError(`Names like "${author}" are kept for AI assistants' replies.`);
  return author;
}

/** Avatar colour from hello: optional, 6-digit hex. */
export function cleanColor(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value !== "string" || !AVATAR_COLOR_PATTERN.test(value)) throw new UserError("Invalid avatar colour.");
  return value.toLowerCase();
}

/**
 * A client's request id, to echo back. Never throws: it is also read for error replies,
 * so anything invalid is just left out.
 */
export function cleanRequestId(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 && value.length <= LIMITS.requestIdMax ? value : undefined;
}

/** The ids in a threads.resolve: 1 to LIMITS.batchMax strings, duplicates removed. */
export function cleanThreadIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0 || !value.every((id) => typeof id === "string")) {
    throw new UserError("Invalid list of threads.");
  }
  if (value.length > LIMITS.batchMax) throw new UserError(`Choose at most ${LIMITS.batchMax} threads at once.`);
  return [...new Set(value as string[])];
}

export function cleanBody(value: unknown): string {
  if (typeof value !== "string") throw new UserError("Message is required.");
  const body = value.replace(CONTROL_CHARS, "").trim();
  if (!body) throw new UserError("Message is empty.");
  if (body.length > LIMITS.bodyMax) {
    throw new UserError(`Message must be at most ${LIMITS.bodyMax} characters.`);
  }
  return body;
}

export function cleanAnchor(value: unknown): Anchor {
  if (value == null) throw new UserError("A comment needs a position on the canvas.");
  const a = value as Partial<Anchor>;
  const objectId = a.objectId ?? null;
  const zoom = a.zoom ?? null;
  if (
    typeof value !== "object" ||
    !Number.isFinite(a.x) ||
    !Number.isFinite(a.y) ||
    (objectId !== null && (typeof objectId !== "string" || objectId.length > LIMITS.objectIdMax)) ||
    (zoom !== null && (!Number.isFinite(zoom) || zoom < LIMITS.zoomMin || zoom > LIMITS.zoomMax))
  ) {
    throw new UserError("Invalid anchor.");
  }
  return { objectId, x: a.x as number, y: a.y as number, zoom };
}

function newComment(author: string, body: string, parentId: string | null): Comment {
  return {
    id: randomUUID(),
    parentId,
    author,
    body,
    createdAt: new Date().toISOString(),
    editedAt: null,
    likes: [],
    deleted: false,
  };
}

function findComment(thread: Thread, commentId: unknown): Comment {
  const comment = thread.comments.find((c) => c.id === commentId);
  if (!comment) throw new UserError("That comment no longer exists.");
  return comment;
}

function hasReplies(thread: Thread, commentId: string): boolean {
  return thread.comments.some((c) => c.parentId === commentId);
}

/** Marks a thread changed, at `at` when the change already has a time, so the two match. */
function touch(thread: Thread, at = new Date().toISOString()): void {
  thread.updatedAt = at;
}

/** A new thread on `canvas`, pinned to the item in its anchor, if any (on a blank canvas, a note or shape people added). */
export function createThread(author: string, body: string, anchor: Anchor, canvas: Canvas): Thread {
  const now = new Date().toISOString();
  return {
    id: randomUUID(),
    canvasId: canvas.id,
    createdAt: now,
    updatedAt: now,
    anchor,
    resolved: false,
    resolvedBy: null,
    resolvedAt: null,
    comments: [newComment(author, body, null)],
    events: [],
  };
}

export function addComment(thread: Thread, author: string, body: string, parentId: unknown): void {
  if (thread.comments.length >= LIMITS.commentsPerThreadMax) {
    throw new UserError(`This thread is full (${LIMITS.commentsPerThreadMax} comments). Start a new one.`);
  }
  if (parentId != null) {
    const parent = findComment(thread, parentId);
    if (parent.deleted) throw new UserError("You can't reply to a deleted comment.");
  }
  thread.comments.push(newComment(author, body, (parentId as string | null) ?? null));
  touch(thread);
}

export function editComment(thread: Thread, author: string, commentId: unknown, body: string): void {
  const comment = findComment(thread, commentId);
  if (comment.deleted) throw new UserError("You can't edit a deleted comment.");
  if (comment.author !== author) throw new UserError("You can only edit your own comments.");
  if (comment.body === body) return;
  comment.body = body;
  comment.editedAt = new Date().toISOString();
  touch(thread, comment.editedAt);
}

/** Anyone can resolve or reopen a thread (there are no roles in this demo). */
export function setResolved(thread: Thread, author: string, resolved: unknown): void {
  if (typeof resolved !== "boolean") throw new UserError("Invalid resolved value.");
  if (thread.resolved === resolved) return;
  const at = new Date().toISOString();
  thread.resolved = resolved;
  thread.resolvedBy = resolved ? author : null;
  thread.resolvedAt = resolved ? at : null;
  thread.events.push({ type: resolved ? "resolved" : "reopened", by: author, at });
  touch(thread, at);
}

/**
 * Resolves the threads that are still open, all at the same moment. Missing threads (deleted)
 * and resolved ones are skipped rather than failing the rest. Returns the threads it changed.
 */
export function resolveThreads(threads: (Thread | undefined)[], author: string, resolved = true): Thread[] {
  const changed: Thread[] = [];
  for (const thread of threads) {
    if (!thread || thread.resolved === resolved) continue;
    setResolved(thread, author, resolved);
    changed.push(thread);
  }
  return changed;
}

/** Who started the thread: its first comment's author (kept on a deleted placeholder). */
export function starterOf(thread: Thread): string | undefined {
  return thread.comments[0]?.author;
}

/**
 * Moves a thread's pin to a new anchor: its starter or the canvas's owner only (on a locked
 * canvas, the caller has already refused anyone but the owner). Records a "moved" event. False if the anchor is unchanged.
 */
export function moveThread(thread: Thread, canvas: Canvas, author: string, anchor: Anchor): boolean {
  if (author !== starterOf(thread) && author !== canvas.createdBy) {
    throw new UserError("Only the person who started this thread, or the canvas's owner, can move it.");
  }
  const now = thread.anchor;
  if (now.x === anchor.x && now.y === anchor.y && now.objectId === anchor.objectId && now.zoom === anchor.zoom) return false;
  const at = new Date().toISOString();
  thread.anchor = anchor;
  thread.events.push({ type: "moved", by: author, at });
  thread.updatedAt = at;
  return true;
}

export function toggleLike(thread: Thread, author: string, commentId: unknown): void {
  const comment = findComment(thread, commentId);
  if (comment.deleted) throw new UserError("You can't like a deleted comment.");
  const i = comment.likes.indexOf(author);
  if (i === -1) comment.likes.push(author);
  else comment.likes.splice(i, 1);
  touch(thread);
}

/**
 * Deletes a comment. A comment with replies becomes a "deleted" placeholder so
 * the replies keep their context; otherwise it is removed, along with any
 * placeholders left with no replies. Returns false when the thread is now empty.
 */
export function deleteComment(thread: Thread, author: string, commentId: unknown): boolean {
  const comment = findComment(thread, commentId);
  if (comment.deleted) return thread.comments.length > 0;
  // An assistant's reply to someone's mention is theirs to delete too: "Claude (for Ada)", or "✨ Ada's assistant" as the first ones were.
  if (comment.author !== author && comment.author !== agentNameFor(author) && mentionReplyOwner(comment.author) !== author) {
    throw new UserError("You can only delete your own comments.");
  }

  if (hasReplies(thread, comment.id)) {
    comment.deleted = true;
    comment.body = "";
    comment.likes = [];
  } else {
    let current: Comment | undefined = comment;
    while (current && (current === comment || (current.deleted && !hasReplies(thread, current.id)))) {
      const removed: Comment = current;
      thread.comments = thread.comments.filter((c) => c.id !== removed.id);
      current = removed.parentId ? thread.comments.find((c) => c.id === removed.parentId) : undefined;
    }
  }
  touch(thread);
  return thread.comments.length > 0;
}

/**
 * A deleted comment, kept for LIMITS.trashTtlMs so whoever deleted it can bring it back (undo).
 * Keyed by the comment's id. Holds what the delete took away, as it was.
 */
export interface TrashEntry {
  /** The comment's id. */
  id: string;
  canvasId: string;
  threadId: string;
  /** Who deleted it: the only person who can restore it (only authors can delete their comments). */
  by: string;
  at: string;
  /** The comment before it was deleted. */
  comment: Comment;
  /** Comments the delete took out of the thread: the comment, and deleted placeholders it was the last reply to. */
  removed: Comment[];
  /** The whole thread before the delete, if the delete removed it (its last comment went). */
  thread: Thread | null;
  /** The thread's comment ids before the delete, in order: where to put removed comments back. */
  order: string[];
}

/**
 * Deletes a comment like deleteComment, and returns what to keep so it can be restored: null
 * if it was already deleted (nothing changed). `remains` is false when the thread is now empty.
 */
export function deleteCommentKeeping(thread: Thread, author: string, commentId: unknown): { remains: boolean; trash: TrashEntry | null } {
  const before = structuredClone(thread);
  const target = findComment(thread, commentId);
  const wasDeleted = target.deleted;
  const remains = deleteComment(thread, author, commentId);
  if (wasDeleted) return { remains, trash: null };
  const left = new Set(thread.comments.map((c) => c.id));
  return {
    remains,
    trash: {
      id: target.id,
      canvasId: thread.canvasId,
      threadId: thread.id,
      by: author,
      at: new Date().toISOString(),
      comment: before.comments.find((c) => c.id === target.id)!,
      removed: before.comments.filter((c) => !left.has(c.id)),
      thread: remains ? null : before,
      order: before.comments.map((c) => c.id),
    },
  };
}

/**
 * Puts a comment back where it was: after the nearest comment before it in `order` that's still
 * there, or first. Comments added since stay after the ones that were there.
 */
function insertComment(thread: Thread, comment: Comment, order: string[]): void {
  const earlier = order.slice(0, Math.max(0, order.indexOf(comment.id)));
  for (let k = earlier.length - 1; k >= 0; k--) {
    const i = thread.comments.findIndex((c) => c.id === earlier[k]);
    if (i !== -1) return void thread.comments.splice(i + 1, 0, comment);
  }
  thread.comments.unshift(comment);
}

/**
 * Brings back a deleted comment from its trash entry, as it was before the delete. `thread` is the
 * thread now, or undefined if the delete removed it: then the whole thread comes back. Replies
 * and other changes made since are kept. A comment whose parent has since gone becomes a
 * top-level comment. Returns the thread to save.
 */
export function restoreComment(thread: Thread | undefined, entry: TrashEntry | undefined, author: string, now = Date.now()): Thread {
  if (!entry || now - Date.parse(entry.at) > LIMITS.trashTtlMs) throw new UserError("That comment can no longer be brought back.");
  if (entry.by !== author) throw new UserError("You can only bring back comments you deleted.");
  if (!thread) {
    if (!entry.thread) throw new UserError("That thread no longer exists.");
    const restored = structuredClone(entry.thread);
    touch(restored);
    return restored;
  }
  const has = (id: string) => thread.comments.some((c) => c.id === id);
  const missing = entry.removed.filter((c) => !has(c.id));
  if (!has(entry.comment.id) && !missing.some((c) => c.id === entry.comment.id)) missing.push(entry.comment);
  if (thread.comments.length + missing.length > LIMITS.commentsPerThreadMax) {
    throw new UserError(`This thread is full (${LIMITS.commentsPerThreadMax} comments).`);
  }
  for (const c of missing) insertComment(thread, structuredClone(c), entry.order);
  for (const c of thread.comments) if (c.parentId && !has(c.parentId)) c.parentId = null;
  // A comment with replies stays as a placeholder when deleted: give it back its text and likes.
  const current = thread.comments.find((c) => c.id === entry.comment.id)!;
  Object.assign(current, structuredClone(entry.comment), { parentId: current.parentId });
  touch(thread);
  return thread;
}
