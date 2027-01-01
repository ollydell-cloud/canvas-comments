/**
 * In the middle of a canvas with nothing on it: three ways to begin, with their names and keys, as
 * the tools at the left are pictures only. It's gone with the first item or comment.
 */
export function StartHere({
  onComment,
  onNote,
  onAsk,
}: {
  onComment: () => void;
  /** Null where items can't be added. */ onNote: (() => void) | null;
  onAsk: () => void;
}) {
  const button = (label: string, key: string, onClick: () => void) => (
    <button
      className="pointer-events-auto flex cursor-pointer items-center gap-2 rounded-full border border-line bg-card px-4 py-2 text-fg shadow-sm hover:border-accent"
      onClick={onClick}
    >
      {label}
      <kbd aria-hidden="true" className="rounded border border-line px-1.5 font-sans text-xs text-muted [@media(hover:none)_and_(pointer:coarse)]:hidden">
        {key}
      </kbd>
    </button>
  );
  return (
    // Presses beside the buttons go to the canvas.
    <div role="group" aria-label="Start here" className="pointer-events-none absolute inset-0 z-[5] grid place-items-center px-18 text-sm">
      <div className="flex flex-wrap justify-center gap-2">
        {button("Add a comment", "C", onComment)}
        {onNote && button("Add a sticky note", "N", onNote)}
        {button("Ask an assistant", "A", onAsk)}
      </div>
    </div>
  );
}
