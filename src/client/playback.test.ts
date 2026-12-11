import { describe, expect, it } from "vitest";
import type { Comment, Thread } from "../shared/protocol.js";
import { type PlaybackState, playbackSteps, positionOf } from "./playback.js";

function comment(id: string, createdAt: string, extra: Partial<Comment> = {}): Comment {
  return { id, parentId: null, author: "Ann", body: id, createdAt, editedAt: null, likes: [], deleted: false, ...extra };
}

function thread(id: string, comments: Comment[]): Thread {
  const createdAt = comments[0]?.createdAt ?? "2026-01-01T00:00:00.000Z";
  return {
    id,
    canvasId: "demo",
    createdAt,
    updatedAt: createdAt,
    anchor: { objectId: null, x: 0, y: 0, zoom: 1 },
    resolved: false,
    resolvedBy: null,
    resolvedAt: null,
    comments,
    events: [],
  };
}

const at = (minute: number) => `2026-01-01T10:${String(minute).padStart(2, "0")}:00.000Z`;

const state = (commentId: string, createdAt: string): PlaybackState => ({ commentId, createdAt, playing: true, ended: false, run: 1 });

describe("playbackSteps", () => {
  it("lists every comment across threads, oldest first", () => {
    const a = thread("a", [comment("a1", at(1)), comment("a2", at(4))]);
    const b = thread("b", [comment("b1", at(2)), comment("b2", at(3))]);
    const steps = playbackSteps([a, b]);
    expect(steps.map((s) => s.comment.id)).toEqual(["a1", "b1", "b2", "a2"]);
    expect(steps.map((s) => s.thread.id)).toEqual(["a", "b", "b", "a"]);
  });

  it("skips deleted comments", () => {
    const a = thread("a", [comment("a1", at(1), { deleted: true, body: "" }), comment("a2", at(2))]);
    expect(playbackSteps([a]).map((s) => s.comment.id)).toEqual(["a2"]);
  });

  it("orders comments from the same moment by id, so the order is stable", () => {
    const a = thread("a", [comment("z", at(1))]);
    const b = thread("b", [comment("m", at(1))]);
    expect(playbackSteps([a, b]).map((s) => s.comment.id)).toEqual(["m", "z"]);
    expect(playbackSteps([b, a]).map((s) => s.comment.id)).toEqual(["m", "z"]);
  });

  it("is empty with no threads", () => {
    expect(playbackSteps([])).toEqual([]);
  });
});

describe("positionOf", () => {
  const steps = playbackSteps([thread("a", [comment("c1", at(1)), comment("c2", at(2)), comment("c3", at(3))])]);

  it("finds the current comment", () => {
    expect(positionOf(steps, state("c2", at(2)))).toEqual({ index: 1, exact: true });
  });

  it("points at the next later comment when the current one has gone", () => {
    // A comment from minute 2 that was deleted or filtered out sits between c2 and c3.
    expect(positionOf(steps, state("gone", "2026-01-01T10:02:30.000Z"))).toEqual({ index: 2, exact: false });
  });

  it("points past the end when nothing is later", () => {
    expect(positionOf(steps, state("gone", at(9)))).toEqual({ index: 3, exact: false });
  });
});
