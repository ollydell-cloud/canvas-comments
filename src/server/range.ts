/**
 * HTTP Range requests for static files (RFC 9110, section 14). Browsers ask for parts of a video
 * to start playing it and to seek; Safari won't play one from a server that doesn't answer them.
 * Only a single range is supported, which is all browsers send for media.
 */

/** Bytes `start` to `end` of the file, both included. */
export type ByteRange = { start: number; end: number };

/**
 * The part of a file of `size` bytes that a Range header asks for. Null to send the whole file:
 * no header, or one this doesn't handle (another unit, several ranges, malformed), which the
 * standard lets a server ignore. "unsatisfiable" when it asks only for bytes past the end (416).
 */
export function parseRange(header: string | undefined, size: number): ByteRange | "unsatisfiable" | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;
  const [, first, last] = match;
  if (first === "" && last === "") return null;
  if (first === "") {
    // The last N bytes.
    const length = Number(last);
    if (length === 0) return "unsatisfiable";
    return { start: Math.max(0, size - length), end: size - 1 };
  }
  const start = Number(first);
  if (start >= size) return "unsatisfiable";
  const end = last === "" ? size - 1 : Math.min(Number(last), size - 1);
  if (end < start) return null;
  return { start, end };
}
