import { memo, useEffect, useMemo, useRef, useState } from "react";
import { type ClientMessage, type Comment, type Thread, type ThreadEvent, agentNameFor } from "../shared/protocol.js";
import { CommentText } from "./CommentText.js";
import { mentionReplyOwner } from "../shared/mentions.js";
import { Composer } from "./Composer.js";
import { ConfirmDialog } from "./ConfirmDialog.js";
import { Avatar } from "./avatar.js";
import { PersonButton } from "./PersonPanel.js";
import { dateTime, timeAgo } from "./time.js";
import { timeline } from "./timeline.js";
import { UndoAnswer } from "./UndoAnswer.js";
import { TypingIndicator, useTypingSignal } from "./typing.js";
import { btnLink, btnLinkDanger, hint } from "./ui.js";

interface Props {
  thread: Thread;
  me: string;
  disabled: boolean;
  send: (msg: ClientMessage) => boolean;
  /** The comment being shown by playback: highlighted and scrolled into view. */
  highlightId?: string | null;
  /** Sends signals that aren't saved, such as "typing". */
  notify: (msg: ClientMessage) => void;
  /** Other people writing in this thread now. */
  typing: string[];
  /** Without its own border and padding, when it's already inside a card. */
  plain?: boolean;
  /** On a canvas locked by someone else: its owner. Replaces the comment box with a note. */
  lockedBy?: string | null;
}

/** A whole thread. Memoised: it re-renders when this thread, its typing or the playback highlight changes. */
export const ThreadCard = memo(function ThreadCard({ thread, me, disabled, send, highlightId = null, notify, typing, plain = false, lockedBy = null }: Props) {
  const onTyping = useTypingSignal(notify, thread.id);
  const children = useMemo(() => {
    const map = new Map<string | null, Comment[]>();
    for (const c of thread.comments) {
      const list = map.get(c.parentId) ?? [];
      list.push(c);
      map.set(c.parentId, list);
    }
    return map;
  }, [thread.comments]);

  const entries = useMemo(() => timeline(children.get(null) ?? [], thread.events), [children, thread.events]);

  // Stable while this thread is unchanged, so the memoised comments don't re-render for typing
  // indicators or anything else outside the thread.
  const ctx = useMemo<Ctx>(
    () => ({ thread, me, disabled, send, highlightId, notify, onTyping, children }),
    [thread, me, disabled, send, highlightId, notify, onTyping, children],
  );

  return (
    <article className={`flex flex-col gap-1 ${plain ? "" : "rounded-[10px] border border-line bg-card px-4 py-3.5"}`}>
      {entries.map((entry) =>
        entry.kind === "comment" ? (
          <CommentView key={entry.comment.id} comment={entry.comment} depth={0} ctx={ctx} />
        ) : (
          <EventView key={`${entry.event.type}-${entry.event.at}`} event={entry.event} />
        ),
      )}
      <TypingIndicator names={typing} threadId={thread.id} className="mt-1" />
      <div className="mt-1 border-t border-line pt-2.5">
        {lockedBy ? (
          <p className={hint}>This canvas is locked. You can read it, but only {lockedBy} can comment.</p>
        ) : (
          <Composer
            keepAs={`thread:${thread.id}`}
            placeholder="Add to thread, or ask @Claude…"
            disabled={disabled}
            onTyping={onTyping}
            onSubmit={(body) => send({ type: "comment.add", threadId: thread.id, parentId: null, body })}
          />
        )}
      </div>
    </article>
  );
});

const EVENT_LOOK = {
  resolved: { icon: "✓", verb: "resolved", tone: "bg-line text-muted" },
  reopened: { icon: "↺", verb: "reopened", tone: "bg-[color-mix(in_srgb,var(--accent)_15%,transparent)] text-accent" },
  moved: { icon: "↔", verb: "moved", tone: "bg-line text-muted" },
} as const;

/** "Ann resolved this thread · 2h ago": a line in the conversation, not a comment. */
function EventView({ event }: { event: ThreadEvent }) {
  const look = EVENT_LOOK[event.type];
  return (
    <p className="my-1.5 flex items-center gap-2 text-[13px] text-muted">
      <span aria-hidden="true" className={`grid size-5 shrink-0 place-items-center rounded-full text-[11px] leading-none ${look.tone}`}>
        {look.icon}
      </span>
      <span>
        <span className="font-semibold text-fg">{event.by}</span> {look.verb} this thread{" "}
        <time className="text-xs" dateTime={event.at} title={dateTime(event.at)}>
          · {timeAgo(event.at)}
        </time>
      </span>
    </p>
  );
}

interface Ctx extends Omit<Props, "typing" | "plain"> {
  children: Map<string | null, Comment[]>;
  onTyping: (active: boolean) => void;
}

const MAX_INDENT = 4;

const CommentView = memo(function CommentView({ comment, depth, ctx }: { comment: Comment; depth: number; ctx: Ctx }) {
  const [replying, setReplying] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const { thread, me, disabled, send } = ctx;
  const replies = ctx.children.get(comment.id) ?? [];
  const liked = comment.likes.includes(me);
  const highlighted = ctx.highlightId === comment.id;
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (highlighted) body.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [highlighted]);

  return (
    <div className={`pt-1.5 ${depth > 0 ? "border-l-2 border-line pl-3" : ""}`} style={{ marginLeft: depth > 0 && depth <= MAX_INDENT ? 20 : 0 }}>
      <div
        ref={body}
        aria-current={highlighted || undefined}
        className={`-mx-2 rounded-md px-2 transition-colors duration-300 ${highlighted ? "bg-[color-mix(in_srgb,var(--accent)_12%,transparent)] ring-1 ring-accent/40" : ""}`}
      >
        {comment.deleted ? (
          <p className="my-1 text-sm text-muted italic">Comment deleted</p>
        ) : (
          <>
            <div className="flex items-center gap-2 text-[13px]">
              <Avatar name={comment.author} size="xs" />
              <PersonButton name={comment.author} className="font-semibold" />
              <time className="text-xs text-muted" dateTime={comment.createdAt} title={dateTime(comment.createdAt)}>
                {timeAgo(comment.createdAt)}
              </time>
              {comment.editedAt && (
                <span className="text-xs text-muted" title={`Edited ${dateTime(comment.editedAt)}`}>
                  (edited)
                </span>
              )}
            </div>
            {editing ? (
              <div className="mt-1 mb-2">
                <Composer
                  autoFocus
                  initialValue={comment.body}
                  action="save"
                  placeholder="Edit comment…"
                  label="Edit your comment"
                  disabled={disabled}
                  onCancel={() => setEditing(false)}
                  onSubmit={(body) => {
                    const ok = body === comment.body || send({ type: "comment.edit", threadId: thread.id, commentId: comment.id, body });
                    if (ok) setEditing(false);
                    return ok;
                  }}
                />
              </div>
            ) : (
              <p className="mt-0.5 mb-1 text-sm leading-[1.45] wrap-anywhere whitespace-pre-wrap">
                <CommentText body={comment.body} />
              </p>
            )}
            <div className="mb-1 flex flex-wrap items-center gap-x-3.5 text-[13px]">
              <button
                className={`cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 enabled:hover:text-like ${liked ? "text-like" : "text-muted"}`}
                disabled={disabled}
                title={comment.likes.join(", ") || "Like"}
                aria-pressed={liked}
                aria-label={`Like${comment.likes.length ? `, ${comment.likes.length} ${comment.likes.length === 1 ? "like" : "likes"}: ${comment.likes.join(", ")}` : ""}`}
                onClick={() => send({ type: "comment.like", threadId: thread.id, commentId: comment.id })}
              >
                <span aria-hidden="true">
                  {liked ? "♥" : "♡"} {comment.likes.length || ""}
                </span>
              </button>
              <button
                className={btnLink}
                disabled={disabled}
                aria-expanded={replying}
                aria-label={`Reply to ${comment.author}`}
                onClick={() => setReplying((r) => !r)}
              >
                Reply
              </button>
              {comment.author === me && (
                <button className={btnLink} disabled={disabled} aria-expanded={editing} onClick={() => setEditing((v) => !v)}>
                  Edit
                </button>
              )}
              {/* An assistant's reply to my mention ("Claude (for me)", or "✨ me's assistant" as the first were) is mine to delete, not to edit. */}
              {(comment.author === me || comment.author === agentNameFor(me) || mentionReplyOwner(comment.author) === me) && (
                <button className={btnLinkDanger} disabled={disabled} onClick={() => setConfirmingDelete(true)} aria-haspopup="dialog">
                  Delete
                </button>
              )}
              {mentionReplyOwner(comment.author) === me && <UndoAnswer commentId={comment.id} author={comment.author} disabled={disabled} />}
              <ConfirmDialog
                open={confirmingDelete}
                title="Delete this comment?"
                confirmLabel="Delete"
                onCancel={() => setConfirmingDelete(false)}
                onConfirm={() => {
                  setConfirmingDelete(false);
                  send({ type: "comment.delete", threadId: thread.id, commentId: comment.id });
                }}
              >
                <blockquote className="line-clamp-3 border-l-2 border-line pl-3 whitespace-pre-wrap text-fg wrap-anywhere">{comment.body}</blockquote>
                <p>
                  {deleteOutcome(thread, comment, replies.length > 0)} Until you leave this page, you can bring it back with <b>Undo</b>.
                </p>
              </ConfirmDialog>
            </div>
          </>
        )}
      </div>

      {replying && !comment.deleted && (
        <div className="mb-1 mt-1.5">
          <Composer
            autoFocus
            keepAs={`reply:${comment.id}`}
            placeholder={`Reply to ${comment.author}…`}
            disabled={disabled}
            onTyping={ctx.onTyping}
            onCancel={() => setReplying(false)}
            onSubmit={(body) => {
              const ok = send({ type: "comment.add", threadId: thread.id, parentId: comment.id, body });
              if (ok) setReplying(false);
              return ok;
            }}
          />
        </div>
      )}

      {replies.map((r) => (
        <CommentView key={r.id} comment={r} depth={depth + 1} ctx={ctx} />
      ))}
    </div>
  );
});

/**
 * What deleting will do, for the confirmation. Mirrors deleteComment() in src/server/threads.ts,
 * which decides; this is only the wording.
 */
function deleteOutcome(thread: Thread, comment: Comment, hasReplies: boolean): string {
  if (hasReplies) return "It will show as “Comment deleted”, so the replies still make sense.";
  // Placeholders always have replies, so if this is the only live comment, every placeholder
  // is above it and goes with it: the thread is left empty.
  const live = thread.comments.filter((c) => !c.deleted).length;
  if (live === 1) return "It's the only comment in the thread, so the thread and its pin will be removed too.";
  return "It will be removed from the thread.";
}
