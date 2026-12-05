// Types and limits shared by the server and the browser client.

export const LIMITS = {
  authorMax: 40,
  bodyMax: 4000,
  objectIdMax: 128,
} as const;

/**
 * Where a thread is pinned. Unused by the current UI; reserved for the
 * infinite canvas, where a thread will attach to an object (or a free point).
 */
export interface Anchor {
  objectId: string | null;
  x: number;
  y: number;
}

export interface Comment {
  id: string;
  /** null for a top-level comment in the thread; otherwise the comment replied to. */
  parentId: string | null;
  author: string;
  body: string;
  createdAt: string;
  /** Usernames that liked this comment. */
  likes: string[];
  /** Soft-deleted: kept as a placeholder because it still has replies. */
  deleted: boolean;
}

export interface Thread {
  id: string;
  createdAt: string;
  updatedAt: string;
  anchor: Anchor | null;
  comments: Comment[];
}

export type ClientMessage =
  | { type: "hello"; author: string }
  | { type: "thread.create"; body: string; anchor?: Anchor | null }
  | { type: "comment.add"; threadId: string; parentId: string | null; body: string }
  | { type: "comment.like"; threadId: string; commentId: string }
  | { type: "comment.delete"; threadId: string; commentId: string };

export type ServerMessage =
  | { type: "snapshot"; threads: Thread[] }
  | { type: "thread.upsert"; thread: Thread }
  | { type: "thread.remove"; threadId: string }
  | { type: "presence"; authors: string[] }
  | { type: "error"; message: string };
