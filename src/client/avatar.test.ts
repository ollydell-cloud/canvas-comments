import { describe, expect, it } from "vitest";
import { initials } from "./avatar.js";

describe("initials", () => {
  it("takes the first letters of the first and last words", () => {
    expect(initials("Ann Lee")).toBe("AL");
    expect(initials("ann")).toBe("A");
  });

  it("skips leading symbols", () => {
    expect(initials("@bob")).toBe("B");
  });

  it("ignores words with no letters, like a robot's 🤖", () => {
    expect(initials("🤖 Ada")).toBe("A");
    expect(initials("🤖 Ada Lee")).toBe("AL");
  });

  it("falls back to the symbol when there are no letters at all", () => {
    expect(initials("🤖")).toBe("🤖");
    expect(initials("  ")).toBe("?");
  });
});
