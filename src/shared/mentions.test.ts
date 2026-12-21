import { describe, expect, it } from "vitest";
import { handlesMentioned, isAssistantName, mentionParts, mentionReplyName, mentionReplyOwner, mentionedProvider } from "./mentions.js";

describe("mentionedProvider", () => {
  it("finds each assistant's name, in any case", () => {
    expect(mentionedProvider("@Claude make this blue")).toBe("anthropic");
    expect(mentionedProvider("Can you help, @chatgpt?")).toBe("openai");
    expect(mentionedProvider("cc @GEMINI.")).toBe("gemini");
    expect(mentionedProvider("@openrouter tidy these up")).toBe("openrouter");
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

describe("mentionReplyName", () => {
  it("names the model and whom it's for, and reads the person back", () => {
    expect(mentionReplyName("anthropic", "Ada")).toBe("Claude (for Ada)");
    expect(mentionReplyName("openai", "Ada Lovelace")).toBe("ChatGPT (for Ada Lovelace)");
    expect(mentionReplyName("openrouter", "Ada")).toBe("OpenRouter (for Ada)");
    expect(mentionReplyOwner("Gemini (for Bo (Design))")).toBe("Bo (Design)");
    expect(mentionReplyOwner("claude (for ada)")).toBe("ada");
  });

  it("reads nothing from other names", () => {
    expect(mentionReplyOwner("Ada")).toBeNull();
    expect(mentionReplyOwner("Claude")).toBeNull();
    expect(mentionReplyOwner("Claude for Ada")).toBeNull();
    expect(mentionReplyOwner("Claudia (for Ada)")).toBeNull();
    expect(mentionReplyOwner("✨ Ada's assistant")).toBeNull();
  });
});

describe("isAssistantName", () => {
  it("knows both kinds of assistant name", () => {
    expect(isAssistantName("✨ Ada's assistant")).toBe(true);
    expect(isAssistantName("Claude (for Ada)")).toBe(true);
    expect(isAssistantName("Ada")).toBe(false);
    expect(isAssistantName("Claude")).toBe(false);
  });
});

describe("handlesMentioned", () => {
  it("finds a person's agents by handle, as whole words, in any case", () => {
    expect(handlesMentioned("@cursor and @Coder-2, please", ["Cursor", "Coder-2", "Other"])).toEqual(["Cursor", "Coder-2"]);
    expect(handlesMentioned("@Cursory look, me@Cursor", ["Cursor"])).toEqual([]);
    expect(handlesMentioned("nothing here", [])).toEqual([]);
  });
});
