import { describe, expect, it } from "vitest";
import { mentionParts, mentionedProvider } from "./mentions.js";

describe("mentionedProvider", () => {
  it("finds each assistant's name, in any case", () => {
    expect(mentionedProvider("@Claude make this blue")).toBe("anthropic");
    expect(mentionedProvider("Can you help, @chatgpt?")).toBe("openai");
    expect(mentionedProvider("cc @GEMINI.")).toBe("gemini");
  });

  it("takes the first when several are mentioned", () => {
    expect(mentionedProvider("@Gemini or @Claude, whoever")).toBe("gemini");
  });

  it("needs the whole name, standing on its own", () => {
    expect(mentionedProvider("@Claudette, hi")).toBeNull();
    expect(mentionedProvider("write to me@claude.ai")).toBeNull();
    expect(mentionedProvider("ask Claude")).toBeNull();
    expect(mentionedProvider("@@Claude")).toBeNull();
    expect(mentionedProvider("@Claude_bot")).toBeNull();
  });

  it("finds one at the start of a line", () => {
    expect(mentionedProvider("First line\n@Claude second")).toBe("anthropic");
  });
});

describe("mentionParts", () => {
  it("splits the text round each mention", () => {
    expect(mentionParts("Hey @Claude, and @gemini!")).toEqual([
      { text: "Hey ", mention: null },
      { text: "@Claude", mention: "anthropic" },
      { text: ", and ", mention: null },
      { text: "@gemini", mention: "gemini" },
      { text: "!", mention: null },
    ]);
  });

  it("gives plain text back whole", () => {
    expect(mentionParts("no mentions here")).toEqual([{ text: "no mentions here", mention: null }]);
    expect(mentionParts("")).toEqual([]);
  });
});
