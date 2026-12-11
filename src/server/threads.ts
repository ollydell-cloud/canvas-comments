import { randomUUID } from "node:crypto";
import { AVATAR_COLOR_PATTERN, LIMITS, type Anchor, type Canvas, type Comment, type Thread } from "../shared/protocol.js";

/** Thrown for bad requests; the message is sent back to the client that sent it. */
export class UserError extends Error {}

// Control characters are what this strips, so the pattern has to contain them.
// oxlint-disable-next-line no-control-regex
export const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

export function cleanAuthor(value: unknown): string {
  if (typeof value !== "string") throw new UserError("Username is required.");
  const author = value.replace(CONTROL_CHARS, "").replace(/\s+/g, " ").trim();
  if (!author) throw new UserError("Username is required.");
  if (author.length > LIMITS.authorMax) {
    throw new UserError(`Username must be at most ${LIMITS.authorMax} characters.`);
  }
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

function touch(thread: Thread): void {
  thread.updatedAt = new Date().toISOString();
}

/** A new thread on `canvas`. A blank canvas has no items, so its pins aren't on one. */
export function createThread(author: string, body: string, anchor: Anchor, canvas: Canvas): Thread {
  const now = new Date().toISOString();
  return {
    id: randomUUID(),
    canvasId: canvas.id,
    createdAt: now,
    updatedAt: now,
    anchor: canvas.template === "blank" ? { ...anchor, objectId: null } : anchor,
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
  touch(thread);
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
  touch(thread);
}

/**
 * Resolves the threads that are still open, all at the same moment. Missing threads (deleted)
 * and resolved ones are skipped rather than failing the rest. Returns the threads it changed.
 */
export function resolveThreads(threads: (Thread | undefined)[], author: string): Thread[] {
  const changed: Thread[] = [];
  for (const thread of threads) {
    if (!thread || thread.resolved) continue;
    setResolved(thread, author, true);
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
 * canvas, the caller has already refused anyone but the owner). On a blank canvas, pins aren't on
 * items. Records a "moved" event. False if the anchor is unchanged.
 */
export function moveThread(thread: Thread, canvas: Canvas, author: string, anchor: Anchor): boolean {
  if (author !== starterOf(thread) && author !== canvas.createdBy) {
    throw new UserError("Only the person who started this thread, or the canvas's owner, can move it.");
  }
  const next = canvas.template === "blank" ? { ...anchor, objectId: null } : anchor;
  const now = thread.anchor;
  if (now.x === next.x && now.y === next.y && now.objectId === next.objectId && now.zoom === next.zoom) return false;
  const at = new Date().toISOString();
  thread.anchor = next;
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
  if (comment.author !== author) throw new UserError("You can only delete your own comments.");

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
