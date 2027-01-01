/**
 * What's written in a comment box but not sent, by box, so that closing it (Escape, a click elsewhere,
 * another thread) loses nothing: opened again, it has the words. Only until the page is loaded again,
 * and only in this tab.
 */
const kept = new Map<string, string>();

export const keptText = (box: string): string => kept.get(box) ?? "";

/** Keeps what a box holds now. Nothing is kept for an empty one. */
export function keepText(box: string, text: string): void {
  if (text.trim()) kept.set(box, text);
  else kept.delete(box);
}
