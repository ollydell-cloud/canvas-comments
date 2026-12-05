// Types and limits shared by the server and the browser client.

export const LIMITS = {
  authorMax: 40,
  bodyMax: 4000,
  objectIdMax: 128,
  /** Canvas zoom range (0.1 = 10%). */
  zoomMin: 0.1,
  zoomMax: 64,
  /** A "typing" signal lasts this long unless the client repeats it. */
  typingTtlMs: 5000,
} as const;

/**
 * Where a thread is pinned, in canvas (world) coordinates, so the pin stays put
 * however the canvas is panned or zoomed. `objectId` names the canvas item the
 * pin was dropped on, or is null for empty canvas.
 */
export interface Anchor {
  objectId: string | null;
  x: number;
  y: number;
  /**
   * The commenter's zoom when they placed the pin, so others can open the
   * comment at the same zoom. Null for pins placed before zoom was saved.
   */
  zoom: number | null;
}

export interface Comment {
  id: string;
  /** null for a top-level comment in the thread; otherwise the comment replied to. */
  parentId: string | null;
  author: string;
  body: string;
  createdAt: string;
  /** Set when the author edits the text. */
  editedAt: string | null;
  /** Usernames that liked this comment. */
  likes: string[];
  /** Soft-deleted: kept as a placeholder because it still has replies. */
  deleted: boolean;
}

export interface Thread {
  id: string;
  createdAt: string;
  updatedAt: string;
  /** Null for threads created before the canvas; they appear only in the list. */
  anchor: Anchor | null;
  resolved: boolean;
  resolvedBy: string | null;
  resolvedAt: string | null;
  comments: Comment[];
}

/** Avatar colours are 6-digit hex, e.g. "#3a5bd9". */
export const AVATAR_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

/** Username → avatar colour, for everyone who has chosen one. */
export type Avatars = Record<string, string>;

/** Thread id → names of the people writing a comment in it now. Not stored. */
export type Typing = Record<string, string[]>;

export type ClientMessage =
  | { type: "hello"; author: string; color?: string }
  | { type: "thread.create"; body: string; anchor?: Anchor | null }
  | { type: "comment.add"; threadId: string; parentId: string | null; body: string }
  | { type: "comment.edit"; threadId: string; commentId: string; body: string }
  | { type: "comment.like"; threadId: string; commentId: string }
  | { type: "comment.delete"; threadId: string; commentId: string }
  | { type: "thread.resolve"; threadId: string; resolved: boolean }
  /** Writing in a thread (repeat every few seconds while typing), or null when stopped. */
  | { type: "typing"; threadId: string | null };

export type ServerMessage =
  | { type: "snapshot"; threads: Thread[] }
  | { type: "thread.upsert"; thread: Thread }
  | { type: "thread.remove"; threadId: string }
  | { type: "presence"; authors: string[] }
  | { type: "avatars"; avatars: Avatars }
  | { type: "typing"; typing: Typing }
  | { type: "error"; message: string };
