/** The blue dot on what has something new for me. Its element says it in words too, for screen readers. */
export const NewDot = ({ className }: { className: string }) => (
  <span aria-hidden="true" data-new className={`absolute size-3 rounded-full bg-accent ring-2 ring-card ${className}`} />
);
