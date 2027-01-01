import { expect, it } from "vitest";
import { keepText, keptText } from "./keptText.js";

it("keeps each box's words until they're sent or emptied", () => {
  expect(keptText("new:a")).toBe("");
  keepText("new:a", "Could this be ");
  keepText("reply:b", "Yes");
  expect(keptText("new:a")).toBe("Could this be ");
  expect(keptText("reply:b")).toBe("Yes");
  keepText("new:a", "");
  keepText("reply:b", "  ");
  expect(keptText("new:a")).toBe("");
  expect(keptText("reply:b")).toBe("");
});
