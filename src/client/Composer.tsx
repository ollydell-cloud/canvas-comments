import { useState } from "react";
import { LIMITS } from "../shared/protocol.js";

interface Props {
  placeholder: string;
  submitLabel: string;
  disabled?: boolean;
  autoFocus?: boolean;
  /** Return false to keep the text (e.g. the send failed). */
  onSubmit: (body: string) => boolean | void;
  onCancel?: () => void;
}

export function Composer({ placeholder, submitLabel, disabled, autoFocus, onSubmit, onCancel }: Props) {
  const [body, setBody] = useState("");
  const trimmed = body.trim();

  const submit = () => {
    if (!trimmed || disabled) return;
    if (onSubmit(trimmed) !== false) setBody("");
  };

  return (
    <form
      className="composer"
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
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            submit();
          } else if (e.key === "Escape" && onCancel) {
            onCancel();
          }
        }}
      />
      <div className="composer-actions">
        <span className="hint">⌘/Ctrl + Enter to send</span>
        {onCancel && (
          <button type="button" className="secondary" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="submit" disabled={!trimmed || disabled}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
