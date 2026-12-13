import { describe, expect, it, vi } from "vitest";
import { sourceFromEnv, tagFor, watchRelease } from "./release.js";

const SHA = "cd9098cff32db003195f576aee45dd719a087aa5";

describe("sourceFromEnv", () => {
  it("reads Railway's git variables, and nothing without them", () => {
    expect(sourceFromEnv({ RAILWAY_GIT_REPO_OWNER: "o", RAILWAY_GIT_REPO_NAME: "r", RAILWAY_GIT_COMMIT_SHA: SHA })).toEqual({
      owner: "o",
      repo: "r",
      sha: SHA,
    });
    expect(sourceFromEnv({})).toBeNull();
    expect(sourceFromEnv({ RAILWAY_GIT_REPO_OWNER: "o", RAILWAY_GIT_REPO_NAME: "r", RAILWAY_GIT_COMMIT_SHA: "nope" })).toBeNull();
  });
});

describe("tagFor", () => {
  it("finds the release tag on the commit, the highest if several, ignoring other tags", () => {
    const tags = [
      { name: "v1.15.0", commit: { sha: "other" } },
      { name: "v1.9.0", commit: { sha: SHA } },
      { name: "v1.10.0", commit: { sha: SHA } },
      { name: "nightly", commit: { sha: SHA } },
    ];
    expect(tagFor(tags, SHA)).toBe("v1.10.0");
    expect(tagFor(tags, "missing")).toBeNull();
    expect(tagFor({ message: "rate limited" }, SHA)).toBeNull();
  });
});

describe("watchRelease", () => {
  it("knows only the commit until GitHub has the tag, then tells once", async () => {
    vi.useFakeTimers();
    let tagged = false;
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(tagged ? [{ name: "v1.16.0", commit: { sha: SHA } }] : []))) as unknown as typeof fetch;
    const onFound = vi.fn();
    const release = watchRelease({ owner: "o", repo: "r", sha: SHA }, onFound, fetchImpl);
    expect(release).toEqual({ version: null, url: null, commit: "cd9098c" });
    await vi.advanceTimersByTimeAsync(0);
    expect(onFound).not.toHaveBeenCalled();
    tagged = true;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(onFound).toHaveBeenCalledTimes(1);
    expect(release).toEqual({ version: "v1.16.0", url: "https://github.com/o/r/releases/tag/v1.16.0", commit: "cd9098c" });
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("does nothing without a source (development)", () => {
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    expect(watchRelease(null, vi.fn(), fetchImpl)).toEqual({ version: null, url: null, commit: null });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
