import { expect, it } from "vitest";
import { typingText } from "./typing.js";

it("names two people who are typing at most", () => {
  expect(typingText(["Ann"])).toBe("Ann is typing…");
  expect(typingText(["Ann", "Bob"])).toBe("Ann and Bob are typing…");
  expect(typingText(["Ann", "Bob", "Cy"])).toBe("Ann, Bob and 1 other are typing…");
});
