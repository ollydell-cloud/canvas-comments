import { describe, expect, it } from "vitest";
import { undoneText } from "./UndoAnswer.js";

describe("undoneText", () => {
  it("says what went back and what stayed", () => {
    expect(undoneText(1, 0)).toBe("Undid its changes to 1 thing.");
    expect(undoneText(3, 1)).toBe("Undid its changes to 3 things. Kept what was changed since on 1 thing.");
    expect(undoneText(0, 2)).toContain("changed again since");
    expect(undoneText(0, 0)).toBe("There was nothing left to undo.");
  });
});
