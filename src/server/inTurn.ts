/**
 * Runs what's given to it for the same key one at a time, in the order it came. For a canvas's items: a change and the
 * layouts and linked copies that follow it wait for saves in between, and another change starting meanwhile would be
 * worked out from things half moved. See DECISIONS.md (163).
 */
export class InTurn {
  /** The last in each key's queue; it never rejects. */
  private readonly last = new Map<string, Promise<void>>();

  async run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const before = this.last.get(key) ?? Promise.resolve();
    const result = before.then(task);
    const done = result.then(
      () => {},
      () => {},
    );
    this.last.set(key, done);
    try {
      return await result;
    } finally {
      if (this.last.get(key) === done) this.last.delete(key);
    }
  }
}
