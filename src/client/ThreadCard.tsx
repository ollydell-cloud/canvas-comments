import { useMemo, useState } from "react";
import type { ClientMessage, Comment, Thread } from "../shared/protocol.js";
import { Composer } from "./Composer.js";
import { timeAgo } from "./time.js";

interface Props {
  thread: Thread;
  me: string;
  disabled: boolean;
  send: (msg: ClientMessage) => boolean;
}

export function ThreadCard({ thread, me, disabled, send }: Props) {
  const children = useMemo(() => {
    const map = new Map<string | null, Comment[]>();
    for (const c of thread.comments) {
      const list = map.get(c.parentId) ?? [];
      list.push(c);
      map.set(c.parentId, list);
    }
    return map;
  }, [thread.comments]);

  const ctx: Ctx = { thread, me, disabled, send, children };

  return (
    <article className="thread">
      {(children.get(null) ?? []).map((c) => (
        <CommentView key={c.id} comment={c} depth={0} ctx={ctx} />
      ))}
      <div className="thread-footer">
        <Composer
          placeholder="Add to thread…"
          submitLabel="Add"
          disabled={disabled}
          onSubmit={(body) => send({ type: "comment.add", threadId: thread.id, parentId: null, body })}
        />
      </div>
    </article>
  );
}

interface Ctx extends Props {
  children: Map<string | null, Comment[]>;
}

const MAX_INDENT = 4;

function CommentView({ comment, depth, ctx }: { comment: Comment; depth: number; ctx: Ctx }) {
  const [replying, setReplying] = useState(false);
  const { thread, me, disabled, send } = ctx;
  const replies = ctx.children.get(comment.id) ?? [];
  const liked = comment.likes.includes(me);

  return (
    <div className="comment" style={{ marginLeft: depth > 0 && depth <= MAX_INDENT ? 20 : 0 }}>
      {comment.deleted ? (
        <p className="deleted">Comment deleted</p>
      ) : (
        <>
          <div className="comment-head">
            <span className="author">{comment.author}</span>
            <time dateTime={comment.createdAt} title={new Date(comment.createdAt).toLocaleString()}>
              {timeAgo(comment.createdAt)}
            </time>
          </div>
          <p className="body">{comment.body}</p>
          <div className="comment-actions">
            <button
              className={`like ${liked ? "liked" : ""}`}
              disabled={disabled}
              title={comment.likes.join(", ") || "Like"}
              onClick={() => send({ type: "comment.like", threadId: thread.id, commentId: comment.id })}
            >
              {liked ? "♥" : "♡"} {comment.likes.length || ""}
            </button>
            <button className="link" disabled={disabled} onClick={() => setReplying((r) => !r)}>
              Reply
            </button>
            {comment.author === me && (
              <button
                className="link danger"
                disabled={disabled}
                onClick={() => {
                  if (confirm("Delete this comment?")) {
                    send({ type: "comment.delete", threadId: thread.id, commentId: comment.id });
                  }
                }}
              >
                Delete
              </button>
            )}
          </div>
        </>
      )}

      {replying && !comment.deleted && (
        <Composer
          autoFocus
          placeholder={`Reply to ${comment.author}…`}
          submitLabel="Reply"
          disabled={disabled}
          onCancel={() => setReplying(false)}
          onSubmit={(body) => {
            const ok = send({ type: "comment.add", threadId: thread.id, parentId: comment.id, body });
            if (ok) setReplying(false);
            return ok;
          }}
        />
      )}

      {replies.map((r) => (
        <CommentView key={r.id} comment={r} depth={depth + 1} ctx={ctx} />
      ))}
    </div>
  );
}
