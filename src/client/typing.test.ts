import { describe, expect, it } from "vitest";
import { typingText } from "./typing.js";

describe("who is typing", () => {
  it("names two people at most", () => {
    expect(typingText(["Ann"])).toBe("Ann is typing…");
    expect(typingText(["Ann", "Bob"])).toBe("Ann and Bob are typing…");
    expect(typingText(["Ann", "Bob", "Cy"])).toBe("Ann, Bob and 1 other are typing…");
  });
  it("lists an assistant and those it split its work with as one", () => {
    const [lead, two, three] = ["Claude (for Ada)", "Claude 2 (for Ada)", "Claude 3 (for Ada)"];
    expect(typingText([lead!, two!, three!])).toBe("Claude (for Ada) and 2 helpers are working…");
    expect(typingText([lead!, two!])).toBe("Claude (for Ada) and 1 helper are working…");
    expect(typingText([lead!, two!, three!, "Bob"])).toBe("Claude (for Ada) and Bob are typing…");
  });
});
