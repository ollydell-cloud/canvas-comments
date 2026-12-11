import { LIMITS, type Point, type RemoteCursor } from "../shared/protocol.js";

/**
 * A cursor position from a client: finite numbers within LIMITS.cursorRange, rounded to 1/100
 * of a world unit (a sixth of a screen pixel at the highest zoom). Anything else is null,
 * which hides the cursor rather than showing an error: cursors are signals, not data.
 */
export function cleanCursorPoint(value: unknown): Point | null {
  if (typeof value !== "object" || value === null) return null;
  const { x, y } = value as Partial<Point>;
  if (typeof x !== "number" || typeof y !== "number") return null;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (Math.abs(x) > LIMITS.cursorRange || Math.abs(y) > LIMITS.cursorRange) return null;
  const round = (n: number) => Math.round(n * 100) / 100 || 0; // || 0 turns -0 into 0
  return { x: round(x), y: round(y) };
}

/**
 * Where each connection's cursor is, in memory only. Keyed by connection, with an id per
 * connection that clients use to tell cursors apart.
 */
export class Cursors<K> {
  private readonly ids = new Map<K, string>();
  private readonly points = new Map<K, Point>();
  private next = 0;

  /** The connection's cursor id, made on first use. */
  idOf(key: K): string {
    let id = this.ids.get(key);
    if (!id) {
      id = `c${++this.next}`;
      this.ids.set(key, id);
    }
    return id;
  }

  /** Records a position (or none); true if that changed anything. */
  set(key: K, at: Point | null): boolean {
    const before = this.points.get(key);
    if (!at) return this.points.delete(key);
    if (before && before.x === at.x && before.y === at.y) return false;
    this.points.set(key, at);
    return true;
  }

  /** Forgets a connection entirely; true if it had a cursor showing. */
  forget(key: K): boolean {
    this.ids.delete(key);
    return this.points.delete(key);
  }

  /** The cursors of the given connections, except `except`, with each one's author. */
  list(keys: Iterable<K>, authorOf: (key: K) => string | undefined, except?: K): RemoteCursor[] {
    const result: RemoteCursor[] = [];
    for (const key of keys) {
      const at = this.points.get(key);
      const author = authorOf(key);
      if (key === except || !at || !author) continue;
      result.push({ id: this.idOf(key), author, ...at });
    }
    return result;
  }
}
