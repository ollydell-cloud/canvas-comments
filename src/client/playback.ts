import type { Comment, Thread } from "../shared/protocol.js";

/** How long each comment is shown during playback before moving to the next. */
export const PLAYBACK_STEP_MS = 3000;

export interface PlaybackStep {
  thread: Thread;
  comment: Comment;
}

/** Where playback is: the comment shown, and when it was written (to find its place if it disappears). */
export interface PlaybackState {
  commentId: string;
  createdAt: string;
  playing: boolean;
  /** The last comment's countdown has finished. */
  ended: boolean;
  /** Changes on every step, so the countdown restarts even when the same comment is shown again. */
  run: number;
}

/** Every comment in the given threads, oldest first. Deleted comments are skipped. */
export function playbackSteps(threads: Thread[]): PlaybackStep[] {
  const steps = threads.flatMap((thread) =>
    thread.comments.filter((c) => !c.deleted).map((comment) => ({ thread, comment })),
  );
  return steps.sort(
    (a, b) => a.comment.createdAt.localeCompare(b.comment.createdAt) || a.comment.id.localeCompare(b.comment.id),
  );
}

/**
 * The position of the current comment in `steps`. If it has gone (deleted, or hidden by the
 * filter), `index` is the first later comment and `exact` is false, so "next" doesn't skip it.
 */
export function positionOf(steps: PlaybackStep[], state: PlaybackState): { index: number; exact: boolean } {
  const index = steps.findIndex((s) => s.comment.id === state.commentId);
  if (index >= 0) return { index, exact: true };
  const later = steps.findIndex((s) => s.comment.createdAt > state.createdAt);
  return { index: later < 0 ? steps.length : later, exact: false };
}
