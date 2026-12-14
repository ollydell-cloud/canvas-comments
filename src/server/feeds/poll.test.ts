import { describe, expect, it } from "vitest";
import type { RawEvent } from "./normalize.js";
import { ChangeFilter, RetryLater, boundedBody, pollingSource } from "./poll.js";
import { fakeClock } from "./testkit.js";

const settle = () => new Promise((r) => setTimeout(r, 0));
const event = (key: string): RawEvent => ({ key, payload: { price: 1 } });

describe("pollingSource", () => {
  it("polls at once and then every interval, sending what each poll returns", async () => {
    const { clock, advance } = fakeClock();
    let polls = 0;
    const sent: RawEvent[][] = [];
    const source = pollingSource({ name: "t", everyMs: 1000, clock, poller: () => async () => [event(`k${++polls}`)] });
    const stop = source.start((e) => sent.push(e));
    await settle();
    advance(1000);
    await settle();
    expect(sent.map((b) => b[0]!.key)).toEqual(["k1", "k2"]);
    stop();
  });

  it("starts each run with a fresh poller, so a restarted feed sends everything again", async () => {
    const { clock } = fakeClock();
    let pollers = 0;
    const source = pollingSource({ name: "t", everyMs: 1000, clock, poller: () => (pollers++, async () => []) });
    source.start(() => {})();
    source.start(() => {})();
    expect(pollers).toBe(2);
  });

  it("waits as long as RetryLater says before polling again, logging once", async () => {
    const { clock, advance } = fakeClock();
    const answers: (() => Promise<RawEvent[]>)[] = [() => Promise.reject(new RetryLater(5000, "slow down")), async () => [event("back")]];
    let polls = 0;
    const logs: string[] = [];
    const sent: RawEvent[][] = [];
    const source = pollingSource({ name: "t", everyMs: 1000, clock, log: (m) => logs.push(m), poller: () => () => (polls++, answers.shift()!()) });
    const stop = source.start((e) => sent.push(e));
    await settle();
    for (let i = 0; i < 4; i++) {
      advance(1000);
      await settle();
    }
    expect(polls).toBe(1); // 4 s later: still waiting
    advance(1000);
    await settle();
    expect(polls).toBe(2);
    expect(sent).toEqual([[event("back")]]);
    expect(logs).toEqual(["Feed t failed", "Feed t is working again"]);
    stop();
  });

  it("abandons a poll that takes longer than 10 s, and logs it as a timeout", async () => {
    const { clock, advance } = fakeClock();
    let signal: AbortSignal | null = null;
    const logs: [string, unknown][] = [];
    const source = pollingSource({
      name: "t",
      everyMs: 60_000,
      clock,
      log: (m, e) => logs.push([m, e]),
      poller: () => (s) => {
        signal = s;
        // Like fetch: rejects when aborted.
        return new Promise((_, reject) => s.addEventListener("abort", () => reject(new DOMException("This operation was aborted", "AbortError"))));
      },
    });
    const stop = source.start(() => {});
    advance(9_999);
    expect(signal!.aborted).toBe(false);
    advance(1);
    expect(signal!.aborted).toBe(true);
    await settle();
    expect(logs).toEqual([["Feed t failed", "timed out after 10 s"]]);
    stop();
  });

  it("waits as long as `timeoutMs` allows", async () => {
    const { clock, advance } = fakeClock();
    let signal: AbortSignal | null = null;
    const source = pollingSource({
      name: "t",
      everyMs: 60_000,
      timeoutMs: 30_000,
      clock,
      poller: () => (s) => {
        signal = s;
        return new Promise(() => {});
      },
    });
    const stop = source.start(() => {});
    advance(29_999);
    expect(signal!.aborted).toBe(false);
    advance(1);
    expect(signal!.aborted).toBe(true);
    stop();
  });
});

describe("boundedBody", () => {
  it("refuses a body over the limit, by its declared length or as read", async () => {
    await expect(boundedBody(new Response(new Uint8Array(10), { headers: { "content-length": "999" } }), 100)).rejects.toThrow("too large");
    await expect(boundedBody(new Response(new Uint8Array(200)), 100)).rejects.toThrow("too large");
    expect((await boundedBody(new Response(new Uint8Array(50)), 100)).length).toBe(50);
  });
});

describe("ChangeFilter", () => {
  it("lets a key through only when its state changed", () => {
    const f = new ChangeFilter();
    expect([f.changed("a", "1"), f.changed("a", "1"), f.changed("a", "2"), f.changed("b", "1")]).toEqual([true, false, true, true]);
  });
});
