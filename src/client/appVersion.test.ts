import { describe, expect, it, vi } from "vitest";
import { versionWatcher } from "./appVersion.js";

describe("versionWatcher", () => {
  it("takes the first version as its own, and stays quiet while it doesn't change", () => {
    const w = versionWatcher();
    w.note("a");
    w.note("a");
    expect(w.showing()).toBe(false);
  });

  it("shows the notice once a different version arrives, and tells listeners once", () => {
    const w = versionWatcher();
    const listener = vi.fn();
    w.subscribe(listener);
    w.note("a");
    w.note("b");
    w.note("c");
    expect(w.showing()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("stays hidden after dismissing, even if another deploy follows", () => {
    const w = versionWatcher();
    w.note("a");
    w.note("b");
    w.dismiss();
    w.note("c");
    expect(w.showing()).toBe(false);
  });

  it("doesn't show for a reconnect to the version it started with", () => {
    const w = versionWatcher();
    w.note("a");
    w.dismiss(); // nothing to dismiss yet
    w.note("a");
    expect(w.showing()).toBe(false);
    w.note("b");
    expect(w.showing()).toBe(true);
  });
});

describe("the release", () => {
  const R = (version: string | null) => ({ version, url: version && `https://example/${version}`, commit: "abc1234" });

  it("keeps the release of the page's own version, including when it becomes known later", () => {
    const w = versionWatcher();
    const listener = vi.fn();
    w.subscribe(listener);
    expect(w.release()).toBeNull();
    w.note("a", R(null));
    expect(w.release()).toEqual(R(null));
    w.note("a", R("v1.16.0"));
    expect(w.release()).toEqual(R("v1.16.0"));
    w.note("a", R("v1.16.0")); // the same again: no re-render
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("ignores a newer server's release: it isn't what this page runs", () => {
    const w = versionWatcher();
    w.note("a", R("v1.16.0"));
    w.note("b", R("v1.17.0"));
    expect(w.release()).toEqual(R("v1.16.0"));
    expect(w.showing()).toBe(true);
  });
});
