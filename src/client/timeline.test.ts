import { describe, expect, it } from "vitest";
import type { Comment, ThreadEvent } from "../shared/protocol.js";
import { timeline } from "./timeline.js";

const at = (minute: number) => `2026-01-01T10:${String(minute).padStart(2, "0")}:00.000Z`;
const comment = (id: string, minute: number): Comment => ({
  id,
  parentId: null,
  author: "Ann",
  body: id,
  createdAt: at(minute),
  editedAt: null,
  likes: [],
  deleted: false,
});
const event = (type: ThreadEvent["type"], minute: number): ThreadEvent => ({ type, by: "Bob", at: at(minute) });
const labels = (entries: ReturnType<typeof timeline>) => entries.map((e) => (e.kind === "comment" ? e.comment.id : e.event.type));

describe("timeline", () => {
  it("places events between the comments, by time", () => {
    const entries = timeline([comment("c1", 1), comment("c2", 5)], [event("resolved", 2), event("reopened", 4), event("resolved", 9)]);
    expect(labels(entries)).toEqual(["c1", "resolved", "reopened", "c2", "resolved"]);
  });

  it("puts an event after a comment from the same moment", () => {
    expect(labels(timeline([comment("c1", 1)], [event("resolved", 1)]))).toEqual(["c1", "resolved"]);
  });

  it("works with no events, and with no comments", () => {
    expect(labels(timeline([comment("c1", 1)], []))).toEqual(["c1"]);
    expect(labels(timeline([], [event("resolved", 1)]))).toEqual(["resolved"]);
  });
});
