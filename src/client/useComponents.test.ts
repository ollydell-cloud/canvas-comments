import { expect, it } from "vitest";
import { followedText } from "./useComponents.js";

it("says what linked copies got or lost, and how many", () => {
  expect(followedText({ copies: 1, added: true, removed: false })).toBe("Added to its linked copy too.");
  expect(followedText({ copies: 3, added: false, removed: true })).toBe("Taken out of its 3 linked copies too.");
  expect(followedText({ copies: 3, added: true, removed: true })).toBe("Changed what's in its 3 linked copies too.");
});
