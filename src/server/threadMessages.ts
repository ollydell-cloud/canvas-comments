import {
  type Canvas,
  type ClientMessage,
  type Comment,
  type HistoryEntry,
  type HistoryType,
  LIMITS,
  type ServerMessage,
  type Thread,
} from "../shared/protocol.js";
import { excerpt, subjectOf } from "./history.js";
import {
  addComment,
  cleanAnchor,
  cleanBody,
  cleanThreadIds,
  createThread,
  deleteCommentKeeping,
  editComment,
  moveThread,
  resolveThreads,
  restoreComment,
  setResolved,
  toggleLike,
  type TrashEntry,
  UserError,
} from "./threads.js";

/**
 * What the server does with people's messages about comments and threads: each is checked by the rules
 * in threads.ts, saved, sent to everyone on the canvas and recorded in its history. What it needs from
 * the rest of the server is given to it (ThreadServer), set up in index.ts. Assistants' tools do the
 * same without a connection (MCP_WRITES in index.ts). See DECISIONS.md (156).
 */

const TYPES = [
  "thread.create",
  "thread.move",
  "thread.resolve",
  "threads.resolve",
  "comment.add",
  "comment.edit",
  "comment.like",
  "comment.delete",
  "comment.restore",
  "typing",
] as const;

/** The messages about comments and threads. */
export type ThreadMessage = Extract<ClientMessage, { type: (typeof TYPES)[number] }>;

export const isThreadMessage = (msg: ClientMessage): msg is ThreadMessage => (TYPES as readonly string[]).includes(msg.type);

/** A change to threads, as clients are told of it. */
export type ThreadChange = Extract<ServerMessage, { type: "thread.upsert" | "threads.upsert" | "thread.remove" }>;

/** The rest of the server, as these messages need it. `To` is who asked: their connection, and the request to answer. */
export interface ThreadServer<To> {
  readonly threads: {
    readonly size: number;
    get(id: string): Thread | undefined;
    save(thread: Thread): Promise<void>;
    remove(id: string): Promise<void>;
  };
  /** Deleted comments, kept for undo. */
  readonly trash: {
    get(id: string): TrashEntry | undefined;
    save(entry: TrashEntry): Promise<void>;
    remove(id: string): Promise<void>;
  };
  /** The canvas they're on, if any. */
  canvasOf(to: To): Canvas | undefined;
  /** The canvas they're on, to change it: refuses if there's none, or it's locked and not theirs. */
  requireCanvas(to: To): Canvas;
  /** A thread on that canvas, to change it: refuses in the same way. */
  requireThread(to: To, id: unknown): Thread;
  /** To everyone on the canvas, and the new counts to the dashboard; the one who asked gets their answer with it. */
  publish(canvasId: string, change: ThreadChange, to: To): void;
  /** Only to the one who asked: nothing changed. */
  answer(change: ThreadChange, to: To): void;
  record(canvasId: string, type: HistoryType, by: string, fields: Partial<HistoryEntry>, at?: string): Promise<void>;
  /** Shows them writing in a thread, or no longer (null). */
  setTyping(to: To, threadId: string | null): void;
  /** Passes a new comment on to the assistants it mentions. */
  mentions(to: To, thread: Thread, comment: Comment, author: string): Promise<void>;
}

/** History fields for a thread: its id and first words. */
export const aboutThread = (thread: Thread) => ({ threadId: thread.id, subject: subjectOf(thread) });

/** Does one message, or throws a UserError that says why not. One that changes nothing and sends nothing is answered with "ok" by the caller. */
export async function handleThreadMessage<To>(server: ThreadServer<To>, msg: ThreadMessage, author: string, to: To): Promise<void> {
  const { threads, trash } = server;
  const saved = async (thread: Thread) => {
    await threads.save(thread);
    server.publish(thread.canvasId, { type: "thread.upsert", thread }, to);
  };

  switch (msg.type) {
    case "thread.create": {
      const canvas = server.requireCanvas(to);
      if (threads.size >= LIMITS.threadsMax) throw new UserError("There are too many comments to add another. Resolve or delete some threads first.");
      const thread = createThread(author, cleanBody(msg.body), cleanAnchor(msg.anchor), canvas);
      await saved(thread);
      await server.record(canvas.id, "thread.created", author, aboutThread(thread), thread.createdAt);
      return server.mentions(to, thread, thread.comments[0]!, author);
    }
    case "comment.add": {
      const thread = server.requireThread(to, msg.threadId);
      addComment(thread, author, cleanBody(msg.body), msg.parentId);
      await saved(thread);
      server.setTyping(to, null); // the comment has arrived, so stop showing "typing"
      const comment = thread.comments.at(-1)!;
      await server.record(thread.canvasId, "comment.added", author, { ...aboutThread(thread), to: excerpt(comment.body) }, comment.createdAt);
      return server.mentions(to, thread, comment, author);
    }
    case "comment.edit": {
      const thread = server.requireThread(to, msg.threadId);
      const body = cleanBody(msg.body);
      const comment = thread.comments.find((c) => c.id === msg.commentId);
      const before = comment?.editedAt;
      editComment(thread, author, msg.commentId, body);
      if (!comment || comment.editedAt === before) return; // unchanged
      await saved(thread);
      return server.record(thread.canvasId, "comment.edited", author, { ...aboutThread(thread), to: excerpt(body) }, comment.editedAt ?? undefined);
    }
    case "comment.like": {
      const thread = server.requireThread(to, msg.threadId);
      toggleLike(thread, author, msg.commentId);
      return saved(thread);
    }
    case "comment.delete": {
      const thread = server.requireThread(to, msg.threadId);
      const fields = aboutThread(thread); // before the comment goes
      const { remains, trash: kept } = deleteCommentKeeping(thread, author, msg.commentId);
      if (!kept) return; // already deleted: nothing changed
      await trash.save(kept); // so undo can bring it back
      if (remains) {
        await saved(thread);
        return server.record(thread.canvasId, "comment.deleted", author, fields);
      }
      await threads.remove(thread.id);
      server.publish(thread.canvasId, { type: "thread.remove", threadId: thread.id, by: author }, to);
      return server.record(thread.canvasId, "thread.deleted", author, fields);
    }
    case "comment.restore": {
      // The thread is on this canvas, or was (the delete removed it): look it up in what was kept.
      const canvas = server.requireCanvas(to);
      const kept = typeof msg.commentId === "string" ? trash.get(msg.commentId) : undefined;
      if (kept && (kept.canvasId !== canvas.id || kept.threadId !== msg.threadId)) throw new UserError("That comment can no longer be brought back.");
      const existing = kept ? threads.get(kept.threadId) : undefined;
      if (!existing && kept?.thread && threads.size >= LIMITS.threadsMax) throw new UserError("There are too many comments to bring this thread back.");
      const thread = restoreComment(existing, kept, author);
      await threads.save(thread);
      await trash.remove(kept!.id);
      server.publish(canvas.id, { type: "thread.upsert", thread }, to);
      return server.record(canvas.id, existing ? "comment.restored" : "thread.restored", author, aboutThread(thread));
    }
    case "thread.resolve": {
      const thread = server.requireThread(to, msg.threadId);
      const was = thread.resolved;
      setResolved(thread, author, msg.resolved);
      if (thread.resolved === was) return; // already that way
      await saved(thread);
      const type = thread.resolved ? "thread.resolved" : "thread.reopened";
      return server.record(thread.canvasId, type, author, aboutThread(thread), thread.events.at(-1)!.at);
    }
    case "threads.resolve": {
      // Only threads on this canvas; others are skipped like missing ones. All in memory
      // first, in one go, so no other message lands between them; then saved.
      const canvas = server.requireCanvas(to);
      const onCanvas = (id: string) => {
        const thread = threads.get(id);
        return thread?.canvasId === canvas.id ? thread : undefined;
      };
      const resolved = msg.resolved !== false;
      const changed = resolveThreads(cleanThreadIds(msg.threadIds).map(onCanvas), author, resolved);
      await Promise.all(changed.map((thread) => threads.save(thread)));
      if (changed.length === 0) return server.answer({ type: "threads.upsert", threads: [] }, to); // nothing to tell the others
      server.publish(canvas.id, { type: "threads.upsert", threads: changed }, to);
      const at = changed[0]!.events.at(-1)!.at;
      if (changed.length === 1) return server.record(canvas.id, resolved ? "thread.resolved" : "thread.reopened", author, aboutThread(changed[0]!), at);
      return server.record(canvas.id, resolved ? "threads.resolved" : "threads.reopened", author, { count: changed.length }, at);
    }
    case "thread.move": {
      const thread = server.requireThread(to, msg.threadId);
      const moved = moveThread(thread, server.requireCanvas(to), author, cleanAnchor(msg.anchor));
      if (!moved) return server.answer({ type: "thread.upsert", thread }, to); // nothing changed for the others
      await saved(thread);
      return server.record(thread.canvasId, "thread.moved", author, aboutThread(thread), thread.events.at(-1)!.at);
    }
    case "typing": {
      // Ignore threads that don't exist here (e.g. deleted while someone was typing) rather than show an error.
      // On a locked canvas, only the owner can comment, so only they are shown typing.
      const thread = typeof msg.threadId === "string" ? threads.get(msg.threadId) : undefined;
      const canvas = server.canvasOf(to);
      const canType = thread && canvas && thread.canvasId === canvas.id && (!canvas.locked || canvas.createdBy === author);
      return server.setTyping(to, canType ? thread.id : null);
    }
    default:
      msg satisfies never; // every type in TYPES has its case above
  }
}
