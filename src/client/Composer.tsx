import { useEffect, useId, useRef, useState } from "react";
import { LIMITS } from "../shared/protocol.js";
import { btnSecondary, field, hint } from "./ui.js";

interface Props {
  placeholder: string;
  /** Accessible name of the field, e.g. "Reply to Ann". Defaults to the placeholder without "…". */
  label?: string;
  /** Starting text, e.g. when editing a comment. */
  initialValue?: string;
  /** What Enter does, shown in the hint. */
  action?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  /** Return false to keep the text (e.g. the send failed). */
  onSubmit: (body: string) => boolean | void;
  onCancel?: () => void;
  /** Show a Cancel button when `onCancel` is set (default). Escape cancels either way. */
  cancelButton?: boolean;
  /** Told true on each change while there is text, and false when it's emptied, sent, cancelled or left. */
  onTyping?: (active: boolean) => void;
}

export function Composer({
  placeholder,
  label,
  initialValue = "",
  action = "send",
  disabled,
  autoFocus,
  onSubmit,
  onCancel,
  cancelButton = true,
  onTyping,
}: Props) {
  const [body, setBody] = useState(initialValue);
  const trimmed = body.trim();
  const textarea = useRef<HTMLTextAreaElement>(null);
  const helpId = useId();

  // Focus without letting the browser scroll ancestors: on the canvas that would shift the whole view.
  useEffect(() => {
    if (!autoFocus || !textarea.current) return;
    const el = textarea.current;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, [autoFocus]);

  // Stop "typing" if the box goes away mid-sentence (thread closed, reply cancelled).
  const typingRef = useRef(onTyping);
  typingRef.current = onTyping;
  useEffect(() => () => typingRef.current?.(false), []);

  const submit = () => {
    if (!trimmed || disabled) return;
    if (onSubmit(trimmed) !== false) {
      setBody("");
      onTyping?.(false);
    }
  };
  const cancel = () => {
    onTyping?.(false);
    onCancel?.();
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
        ref={textarea}
        maxLength={LIMITS.bodyMax}
        placeholder={placeholder}
        rows={2}
        enterKeyHint="send"
        aria-label={label ?? placeholder.replace(/…$/, "")}
        aria-describedby={helpId}
        // 14 px like the comment text with a mouse or trackpad. Touch screens keep 16 px: iOS Safari zooms into smaller text boxes.
        className={`${field} min-h-11 resize-y leading-[1.45] [@media(pointer:fine)]:text-sm`}
        onChange={(e) => {
          setBody(e.target.value);
          onTyping?.(e.target.value.trim() !== "");
        }}
        onBlur={() => onTyping?.(false)}
        onKeyDown={(e) => {
          // Enter sends; Shift + Enter adds a line. Ignore Enter while an IME is composing text.
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          } else if (e.key === "Escape" && onCancel) {
            e.preventDefault(); // handled here, so Escape doesn't also close the thread
            cancel();
          }
        }}
      />
      <div className="flex items-center justify-end gap-2">
        {/* Helper text for the field: read out with it by screen readers. */}
        <p id={helpId} className={`${hint} mr-auto`}>
          Enter to {action} · Shift + Enter for a new line
        </p>
        {onCancel && cancelButton && (
          <button type="button" className={btnSecondary} onClick={cancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
