import { useState } from "react";
import { mentionReplyModel } from "../shared/mentions.js";
import { useMentionables } from "./mentionsContext.js";
import { btnLink } from "./ui.js";

/**
 * **Undo changes** on my assistant's reply in a thread, while what it changed can be undone (`undoable`, 30 minutes):
 * takes back everything that answer changed on the canvas, then says how it went. In the row under the
 * comment; what it says goes on a line of its own.
 */
export function UndoAnswer({ commentId, author, disabled }: { commentId: string; author: string; disabled: boolean }) {
  const mentionables = useMentionables();
  const [state, setState] = useState<{ busy: boolean; said: string | null }>({ busy: false, said: null });
  if (!mentionables) return null;
  const undo = () => {
    const request = mentionables.undoAnswer(commentId);
    if (!request) return setState({ busy: false, said: "Not connected. Try again in a moment." });
    setState({ busy: true, said: null });
    request.then(
      ({ undone, skipped }) => setState({ busy: false, said: undoneText(undone, skipped) }),
      (err: Error) => setState({ busy: false, said: err.message }),
    );
  };
  return (
    <>
      {mentionables.undoable.has(commentId) && (
        <button
          type="button"
          className={btnLink}
          disabled={disabled || state.busy}
          aria-label={`Undo what ${mentionReplyModel(author)} changed`}
          onClick={undo}
        >
          Undo changes
        </button>
      )}
      <span role="status" className="order-last basis-full text-xs text-muted empty:hidden">
        {state.said}
      </span>
    </>
  );
}

/** Items, and named colours. */
const things = (n: number) => (n === 1 ? "1 thing" : `${n} things`);

/** What an undone answer's result says. An item can be in both: put back in part. */
export function undoneText(undone: number, skipped: number): string {
  if (undone === 0) return skipped ? "Nothing undone: what it changed has been changed again since." : "There was nothing left to undo.";
  return `Undid its changes to ${things(undone)}.${skipped ? ` Kept what was changed since on ${things(skipped)}.` : ""}`;
}
