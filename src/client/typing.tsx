import { useCallback, useRef } from "react";
import { type ClientMessage, LIMITS } from "../shared/protocol.js";
import { helperOf, mentionReplyModel, mentionReplyOwner } from "../shared/mentions.js";
import { NOT_TYPING } from "./typingState.js";
import { useMentionables } from "./mentionsContext.js";

/**
 * How often to repeat "typing" while keys are pressed. Shorter than the server's expiry
 * (LIMITS.typingTtlMs), so the indicator stays up while someone keeps typing, and disappears
 * a few seconds after they stop.
 */
const REPEAT_MS = LIMITS.typingTtlMs / 2.5;

/**
 * Returns `(active) => void` for a comment box in `threadId`: call it with true on each change
 * while the box has text, and false when it is emptied, sent, cancelled or left.
 * Sends at most one "typing" message per REPEAT_MS, and one "stopped" message.
 */
export function useTypingSignal(notify: (msg: ClientMessage) => void, threadId: string) {
  const lastSent = useRef(0);
  return useCallback(
    (active: boolean) => {
      if (active) {
        const now = Date.now();
        if (now - lastSent.current < REPEAT_MS) return;
        lastSent.current = now;
        notify({ type: "typing", threadId });
      } else if (lastSent.current) {
        lastSent.current = 0;
        notify({ type: "typing", threadId: null });
      }
    },
    [notify, threadId],
  );
}

/** "Ann is typing…", "Ann and Bo are typing…", "Ann, Bo and 2 others are typing…". */
export function typingText(all: string[]): string {
  // An assistant that has split its work, and its helpers, are one.
  const helpers = all.filter((n) => all.includes(helperOf(n) ?? ""));
  const names = all.filter((n) => !helpers.includes(n));
  if (names.length === 1 && helpers.length > 0) return `${names[0]} and ${helpers.length} ${helpers.length === 1 ? "helper" : "helpers"} are working…`;
  if (names.length === 1) return `${names[0]} is typing…`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are typing…`;
  const others = names.length - 2;
  return `${names[0]}, ${names[1]} and ${others} ${others === 1 ? "other" : "others"} are typing…`;
}

/** Three dots that pulse one after another. */
export function TypingDots({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-[3px] ${className}`} aria-hidden="true">
      {[0, 150, 300].map((delay) => (
        <span key={delay} className="size-1 animate-pulse rounded-full bg-current" style={{ animationDelay: `${delay}ms` }} />
      ))}
    </span>
  );
}

/**
 * "Ann is typing…" with pulsing dots; renders nothing when nobody is. Announced to screen readers.
 * With `threadId`, the assistants waiting for their turn there follow ("Next: ChatGPT"), and when one
 * of mine ("Claude (for me)") is typing or waiting, a **Stop** button stops them all (`mention.stop`).
 */
export function TypingIndicator({ names, threadId, className = "" }: { names: string[]; threadId?: string; className?: string }) {
  const mentionables = useMentionables();
  const waiting = (threadId && mentionables?.waiting[threadId]) || NOT_TYPING;
  const mine = threadId && mentionables ? [...names, ...waiting].filter((n) => mentionReplyOwner(n) === mentionables.me && helperOf(n) === null) : [];
  return (
    <p className={`flex min-h-4 items-center gap-1.5 text-xs text-muted ${className}`} aria-live="polite">
      {names.length > 0 && (
        <>
          <TypingDots className="text-accent" />
          <span className="min-w-0">
            {typingText(names)}
            {waiting.length > 0 && (
              <>
                {" "}
                <span className="inline-block">Next: {waiting.map(mentionReplyModel).join(", ")}</span>
              </>
            )}
          </span>
          {mine.length > 0 && (
            <button
              type="button"
              className="ml-auto shrink-0 cursor-pointer rounded-full border border-line px-2 py-0.5 font-medium text-fg hover:bg-line/40"
              aria-label={`Stop ${mine.join(" and ")}`}
              onClick={() => mentionables!.stop(threadId!)}
            >
              Stop
            </button>
          )}
        </>
      )}
    </p>
  );
}
