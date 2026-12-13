import { useEffect, useRef } from "react";
import { Avatar } from "./avatar.js";
import { PLAYBACK_STEP_MS, type PlaybackStep } from "./playback.js";
import { timeAgo } from "./time.js";
import { Tooltip } from "./Tooltip.js";

interface Props {
  /** The comment shown, or null if it is no longer in the list. */
  step: PlaybackStep | null;
  /** 1-based position, and the number of comments. */
  position: number;
  total: number;
  playing: boolean;
  /** At the last comment, with nothing left to play. */
  ended: boolean;
  /** Restarts the countdown when it changes. */
  run: number;
  onToggle: () => void;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  /** Called when the countdown completes. */
  onElapsed: () => void;
}

const iconButton =
  "grid size-8 cursor-pointer place-items-center rounded-full text-fg hover:bg-bg disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent";

/** Controls for comment playback, shown at the bottom centre of the canvas. */
export function PlaybackBar({ step, position, total, playing, ended, run, onToggle, onPrev, onNext, onClose, onElapsed }: Props) {
  const label = ended ? "Replay from the first comment" : playing ? "Pause" : "Play";
  // Start with keyboard focus in the bar, on its play and pause button.
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (document.activeElement === document.body || !document.activeElement) toggle.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div role="region" aria-label="Comment playback" className="flex items-center gap-1 rounded-full border border-line bg-card py-1 pr-2 pl-1 shadow-lg">
      <Tooltip label="Previous comment" keys={["←"]}>
        <button className={iconButton} onClick={onPrev} disabled={position <= 1} aria-label="Previous comment">
          <Icon d="M6 6h2.5v12H6zM19 6l-9 6 9 6z" />
        </button>
      </Tooltip>

      <Tooltip label={label} keys={["Space"]}>
        <button ref={toggle} className={`${iconButton} relative size-10`} onClick={onToggle} aria-label={label}>
          {/* The countdown: fills over PLAYBACK_STEP_MS, and its end moves to the next comment. */}
          <svg className="absolute inset-0 -rotate-90" viewBox="0 0 40 40" aria-hidden="true">
            <circle cx="20" cy="20" r="17" fill="none" strokeWidth="3" className="stroke-line" />
            {!ended && (
              <circle
                key={run}
                cx="20"
                cy="20"
                r="17"
                fill="none"
                strokeWidth="3"
                strokeLinecap="round"
                pathLength={100}
                strokeDasharray={100}
                className="stroke-accent"
                style={{
                  animation: `playback-countdown ${PLAYBACK_STEP_MS}ms linear forwards`,
                  animationPlayState: playing ? "running" : "paused",
                }}
                onAnimationEnd={onElapsed}
              />
            )}
          </svg>
          {ended ? <Icon d="M4 12a8 8 0 1 0 2.5-5.8M4 4v4.5h4.5" stroke /> : playing ? <Icon d="M8 6h3v12H8zM13 6h3v12h-3z" /> : <Icon d="M9 6l9 6-9 6z" />}
        </button>
      </Tooltip>

      <Tooltip label="Next comment" keys={["→"]}>
        <button className={iconButton} onClick={onNext} disabled={position >= total} aria-label="Next comment">
          <Icon d="M15.5 6H18v12h-2.5zM5 6l9 6-9 6z" />
        </button>
      </Tooltip>

      {/* A fixed width: the bar is centred, so a width that followed the text would move its buttons at every step. */}
      <div className="mx-2 flex w-64 max-w-[calc(100vw-14rem)] items-center gap-2 text-[13px]" aria-live="polite">
        {step && <Avatar name={step.comment.author} size="xs" />}
        <span className="min-w-0 flex-1 truncate font-semibold">{step?.comment.author ?? "—"}</span>
        {/* The comment itself is on the canvas; read it out here too, as the playback moves on. */}
        {step && <span className="sr-only">: {step.comment.body}.</span>}
        {step && (
          <time className="text-xs whitespace-nowrap text-muted" dateTime={step.comment.createdAt}>
            {timeAgo(step.comment.createdAt)}
          </time>
        )}
        <span className="text-xs whitespace-nowrap text-muted tabular-nums">
          {position} of {total}
        </span>
      </div>

      <Tooltip label="Stop playback" keys={["Esc"]}>
        <button className={`${iconButton} size-7 text-muted`} onClick={onClose} aria-label="Stop playback">
          <Icon d="M7 7l10 10M17 7L7 17" stroke />
        </button>
      </Tooltip>
    </div>
  );
}

function Icon({ d, stroke = false }: { d: string; stroke?: boolean }) {
  return (
    <svg className="relative size-4" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d={d}
        fill={stroke ? "none" : "currentColor"}
        stroke={stroke ? "currentColor" : "none"}
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
