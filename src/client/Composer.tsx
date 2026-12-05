import { useState } from "react";
import { LIMITS } from "../shared/protocol.js";
import { btnSecondary, field, hint } from "./ui.js";

interface Props {
  placeholder: string;
  disabled?: boolean;
  autoFocus?: boolean;
  /** Return false to keep the text (e.g. the send failed). */
  onSubmit: (body: string) => boolean | void;
  onCancel?: () => void;
}

export function Composer({ placeholder, disabled, autoFocus, onSubmit, onCancel }: Props) {
  const [body, setBody] = useState("");
  const trimmed = body.trim();

  const submit = () => {
    if (!trimmed || disabled) return;
    if (onSubmit(trimmed) !== false) setBody("");
  };

  return (
    <form
      className="flex flex-col gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <textarea
        value={body}
        autoFocus={autoFocus}
        maxLength={LIMITS.bodyMax}
        placeholder={placeholder}
        rows={2}
        enterKeyHint="send"
        className={`${field} min-h-11 resize-y`}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          // Enter sends; Shift + Enter adds a line. Ignore Enter while an IME is composing text.
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          } else if (e.key === "Escape" && onCancel) {
            onCancel();
          }
        }}
      />
      <div className="flex items-center justify-end gap-2">
        <span className={`${hint} mr-auto`}>Enter to send · Shift + Enter for a new line</span>
        {onCancel && (
          <button type="button" className={btnSecondary} onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
