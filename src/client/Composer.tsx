import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { LIMITS } from "../shared/protocol.js";
import { TOUCH, useMediaQuery } from "./media.js";
import { AI_PROVIDER_INFO } from "../shared/ai.js";
import { type MentionOption, askIn, mentionAt, mentionOptions, useMentionables } from "./mentionsContext.js";
import { keepText, keptText } from "./keptText.js";
import { SparkIcon } from "./SparkIcon.js";
import { Tooltip } from "./Tooltip.js";
import { btn, btnSecondary, field } from "./ui.js";
import { MAC } from "./UndoButtons.js";

const ASK_KEYS = MAC ? ["⌘", "I"] : ["Ctrl", "I"];

interface Props {
  placeholder: string;
  /** Accessible name of the field, e.g. "Reply to Ann". Defaults to the placeholder without "…". */
  label?: string;
  /** Starting text, e.g. when editing a comment. */
  initialValue?: string;
  /** The box's name in keptText.ts, such as "reply:<comment id>": closed with words in it, it has them when it's opened again. */
  keepAs?: string;
  /** What sending does, for the button on touch screens: its label, capitalised. */
  action?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  /** Return false to keep the text (e.g. the send failed). */
  onSubmit: (body: string) => boolean | void;
  onCancel?: () => void;
  /** Show a Cancel button when `onCancel` is set (default). Escape cancels either way; touch screens, with no Escape key, always show it. */
  cancelButton?: boolean;
  /** Told true on each change while there is text, and false when it's emptied, sent, cancelled or left. */
  onTyping?: (active: boolean) => void;
}

export function Composer({
  placeholder,
  label,
  initialValue = "",
  keepAs,
  action = "send",
  disabled,
  autoFocus,
  onSubmit,
  onCancel,
  cancelButton = true,
  onTyping,
}: Props) {
  const [body, setBodyOnly] = useState(() => (keepAs && keptText(keepAs)) || initialValue);
  const setBody = (text: string) => {
    setBodyOnly(text);
    if (keepAs) keepText(keepAs, text);
  };
  const trimmed = body.trim();
  const textarea = useRef<HTMLTextAreaElement>(null);
  const listId = useId();
  // The list after "@": where the @ is, what's offered, and which is highlighted. Only on a canvas page.
  const mentionables = useMentionables();
  // The assistant this box offers: named in its hint in place of Claude, and put in by the button and ⌘/Ctrl + I.
  const suggested = mentionables?.assistants[0];
  /** Editing a comment asks nobody. */
  const offered = action === "send" ? suggested : undefined;
  const prompt = suggested ? placeholder.replace("@Claude", `@${AI_PROVIDER_INFO[suggested].assistant}`) : placeholder;
  const [picking, setPicking] = useState<{ start: number; options: MentionOption[]; active: number } | null>(null);
  const list = useRef<HTMLUListElement>(null);
  /** Whether the focus is going to the box or its list: then the list stays open. */
  const inPicker = (to: Element | null) => !!to && (to === textarea.current || !!list.current?.contains(to));
  const lookForMention = (text: string, caret: number) => {
    const at = mentionables ? mentionAt(text, caret) : null;
    const options = at && mentionables ? mentionOptions(mentionables, at.query) : [];
    setPicking(at && options.length ? { start: at.start, options, active: 0 } : null);
  };
  /** Replaces "@" and what's typed after it with the chosen name, and puts the caret after it. */
  const choose = (option: MentionOption) => {
    const el = textarea.current;
    if (!picking || !el) return;
    const caret = el.selectionStart;
    const next = (body.slice(0, picking.start) + option.insert + body.slice(caret)).slice(0, LIMITS.bodyMax);
    // The new text is in the box before the caret moves, both before the next key is read.
    flushSync(() => {
      setBody(next);
      setPicking(null);
    });
    onTyping?.(true);
    const at = Math.min(picking.start + option.insert.length, next.length);
    el.focus({ preventScroll: true });
    el.setSelectionRange(at, at);
  };
  /** Puts the offered assistant's name in front of what's written, and leaves the caret where it was in it. */
  const askOffered = () => {
    const el = textarea.current;
    if (!offered || !el) return;
    const next = askIn(body, offered).slice(0, LIMITS.bodyMax);
    const at = el.selectionStart + next.length - body.length;
    flushSync(() => {
      setBody(next);
      setPicking(null);
    });
    onTyping?.(true);
    el.focus({ preventScroll: true });
    el.setSelectionRange(at, at);
  };
  // Touch keyboards have no Shift + Enter: there Return adds a line and a button sends.
  const touch = useMediaQuery(TOUCH);

  // Focus without letting the browser scroll ancestors: on the canvas that would shift the whole view.
  useEffect(() => {
    if (!autoFocus || !textarea.current) return;
    const el = textarea.current;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, [autoFocus, textarea]);

  // Stop "typing" if the box goes away mid-sentence (thread closed, reply cancelled).
  const stopTyping = useEffectEvent(() => onTyping?.(false));
  useEffect(() => () => stopTyping(), []);

  const submit = () => {
    if (!trimmed || disabled) return;
    setPicking(null);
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
      className="relative flex flex-col gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {picking && (
        // Above the box, so it isn't cut off at the bottom of a panel or under a phone's keyboard.
        <ul
          id={listId}
          ref={list}
          role="listbox"
          aria-label="Mention"
          className="absolute bottom-full left-0 z-20 mb-1 max-h-60 w-64 max-w-full overflow-y-auto rounded-lg border border-line bg-card py-1 text-sm shadow-lg"
          onBlur={(e) => {
            if (inPicker(e.relatedTarget)) return;
            onTyping?.(false);
            setPicking(null);
          }}
        >
          {picking.options.map((option, i) => (
            <li
              key={option.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === picking.active}
              // Focusable, so if a press does take the focus, the box's onBlur can tell it went to the list.
              tabIndex={-1}
              className={`flex cursor-pointer flex-col px-3 py-1.5 outline-none ${i === picking.active ? "bg-accent/10" : ""}`}
              // Keep the focus in the box, so choosing doesn't close the list first. Both events: on a phone,
              // cancelling pointerdown doesn't always stop the mousedown that moves the focus after a tap.
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onPointerEnter={() => setPicking((p) => (p ? { ...p, active: i } : p))}
              onClick={() => choose(option)}
            >
              <span className={option.assistant ? "font-medium text-accent" : "font-medium"}>{option.label}</span>
              <span className="text-xs text-muted">{option.detail}</span>
            </li>
          ))}
        </ul>
      )}
      <textarea
        value={body}
        role={mentionables ? "combobox" : undefined}
        aria-autocomplete={mentionables ? "list" : undefined}
        aria-expanded={mentionables ? !!picking : undefined}
        aria-controls={picking ? listId : undefined}
        aria-activedescendant={picking ? `${listId}-${picking.active}` : undefined}
        ref={textarea}
        maxLength={LIMITS.bodyMax}
        placeholder={prompt}
        rows={2}
        enterKeyHint={touch ? "enter" : "send"}
        aria-label={label ?? prompt.replace(/…$/, "")}
        // 14 px like the comment text with a mouse or trackpad. Touch screens keep 16 px: iOS Safari zooms into smaller text boxes.
        className={`${field} min-h-11 resize-y leading-[1.45] [@media(pointer:fine)]:text-sm ${offered ? "pr-10" : ""}`}
        onChange={(e) => {
          setBody(e.target.value);
          onTyping?.(e.target.value.trim() !== "");
          lookForMention(e.target.value, e.target.selectionStart);
        }}
        onSelect={(e) => picking && lookForMention(e.currentTarget.value, e.currentTarget.selectionStart)}
        onBlur={(e) => {
          if (inPicker(e.relatedTarget)) return; // a name is being chosen
          onTyping?.(false);
          setPicking(null);
        }}
        onKeyDown={(e) => {
          // With the list open: arrows move, Enter or Tab chooses, Escape closes only the list.
          if (picking && !e.nativeEvent.isComposing) {
            const n = picking.options.length;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const step = e.key === "ArrowDown" ? 1 : n - 1;
              setPicking({ ...picking, active: (picking.active + step) % n });
              return;
            }
            if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
              e.preventDefault();
              choose(picking.options[picking.active]!);
              return;
            }
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              setPicking(null);
              return;
            }
          }
          if (offered && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "i") {
            e.preventDefault();
            askOffered();
            return;
          }
          // Enter sends; Shift + Enter adds a line. Ignore Enter while an IME is composing text.
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !touch) {
            e.preventDefault();
            submit();
          } else if (e.key === "Escape" && onCancel) {
            e.preventDefault(); // handled here, so Escape doesn't also close the thread
            cancel();
          }
        }}
      />
      {offered && (
        <div className="absolute top-1 right-1">
          <Tooltip label={`Ask ${AI_PROVIDER_INFO[offered].assistant}`} keys={ASK_KEYS}>
            <button
              type="button"
              className="grid size-8 cursor-pointer place-items-center rounded-md text-accent hover:bg-accent/10"
              // Keep the focus, and a phone's keyboard, where they are.
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={askOffered}
              aria-label={`Ask ${AI_PROVIDER_INFO[offered].assistant}`}
            >
              <SparkIcon className="size-4" />
            </button>
          </Tooltip>
        </div>
      )}
      {(touch || (onCancel && cancelButton)) && (
        <div className="flex items-center justify-end gap-2">
          {onCancel && (
            <button type="button" className={btnSecondary} onClick={cancel}>
              Cancel
            </button>
          )}
          {touch && (
            <button type="submit" className={btn} disabled={!trimmed || disabled}>
              {action[0]!.toUpperCase() + action.slice(1)}
            </button>
          )}
        </div>
      )}
    </form>
  );
}
