import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Liveness, retryDelay, sinceLabel } from "./connection.js";

describe("retryDelay", () => {
  it("doubles from half a second up to 30 s", () => {
    const middle = () => 0.5; // no jitter
    expect([0, 1, 2, 3, 4, 5, 6, 7, 20].map((a) => retryDelay(a, middle))).toEqual([500, 1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000]);
  });

  it("spreads retries by a quarter either way", () => {
    expect(retryDelay(2, () => 0)).toBe(1500);
    expect(retryDelay(2, () => 0.999999)).toBe(2500);
  });
});

describe("Liveness", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const setup = (answer: () => Promise<unknown> | null) => {
    const ping = vi.fn(answer);
    const onDead = vi.fn();
    const live = new Liveness(ping, onDead, 1000, 300);
    return { ping, onDead, live };
  };

  it("pings on a schedule, and stays quiet while answers come", async () => {
    const { ping, onDead, live } = setup(() => Promise.resolve());
    live.start();
    await vi.advanceTimersByTimeAsync(3500);
    expect(ping).toHaveBeenCalledTimes(3);
    expect(onDead).not.toHaveBeenCalled();
    live.stop();
  });

  it("calls onDead once when a ping goes unanswered", async () => {
    const { onDead, live } = setup(() => new Promise(() => {}));
    live.start();
    await vi.advanceTimersByTimeAsync(1299);
    expect(onDead).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5000);
    expect(onDead).toHaveBeenCalledTimes(1);
  });

  it("counts an error answer as alive", async () => {
    const { onDead, live } = setup(() => Promise.reject(new Error("too quickly")));
    live.check();
    await vi.advanceTimersByTimeAsync(1000);
    expect(onDead).not.toHaveBeenCalled();
  });

  it("is dead at once if the ping can't be sent", () => {
    const { onDead, live } = setup(() => null);
    live.check();
    expect(onDead).toHaveBeenCalledTimes(1);
  });

  it("sends one ping at a time, and nothing after stop", async () => {
    const { ping, onDead, live } = setup(() => new Promise(() => {}));
    live.check();
    live.check();
    expect(ping).toHaveBeenCalledTimes(1);
    live.stop();
    await vi.advanceTimersByTimeAsync(5000);
    live.check();
    expect(ping).toHaveBeenCalledTimes(1);
    expect(onDead).not.toHaveBeenCalled();
  });
});

describe("sinceLabel", () => {
  it("shows only the time today, and the date before", () => {
    const now = new Date(2026, 11, 12, 18, 0).getTime();
    expect(sinceLabel(new Date(2026, 11, 12, 14, 5).getTime(), now)).not.toMatch(/Dec/);
    expect(sinceLabel(new Date(2026, 11, 10, 14, 5).getTime(), now)).toMatch(/10/);
  });
});
