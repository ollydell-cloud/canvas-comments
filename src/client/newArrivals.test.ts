import { describe, expect, it } from "vitest";
import type { Thread } from "../shared/protocol.js";
import { heldBack } from "./newArrivals.js";

const thread = (id: string, author: string) =>
  ({ id, comments: [{ id: `${id}-c`, parentId: null, author, body: "Hi", createdAt: "", editedAt: null, likes: [], deleted: false }] }) as unknown as Thread;

describe("heldBack", () => {
  it("holds other people's threads that aren't known yet", () => {
    const threads = [thread("new", "Bob"), thread("old", "Bob")];
    expect(heldBack(threads, new Set(["old"]), "Ann")).toEqual(new Set(["new"]));
  });

  it("never holds my own threads", () => {
    expect(heldBack([thread("mine", "Ann")], new Set(), "Ann")).toEqual(new Set());
  });

  it("holds nothing before the first threads have arrived", () => {
    expect(heldBack([thread("a", "Bob")], null, "Ann")).toEqual(new Set());
  });

  it("holds nothing once everything is known", () => {
    const threads = [thread("a", "Bob"), thread("b", "Cat")];
    expect(heldBack(threads, new Set(["a", "b"]), "Ann")).toEqual(new Set());
  });
});
