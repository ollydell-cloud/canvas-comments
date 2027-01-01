import { describe, expect, it } from "vitest";
import { handlesMentioned, isAssistantName, mentionParts, mentionReplyName, mentionReplyOwner, mentionedProviders, peopleMentioned } from "./mentions.js";

describe("mentionedProviders", () => {
  it("finds each assistant's name, in any case", () => {
    expect(mentionedProviders("@Claude make this blue")).toEqual(["anthropic"]);
    expect(mentionedProviders("Can you help, @chatgpt?")).toEqual(["openai"]);
    expect(mentionedProviders("cc @GEMINI.")).toEqual(["gemini"]);
    expect(mentionedProviders("@openrouter tidy these up")).toEqual(["openrouter"]);
    expect(mentionedProviders("@llama what's here? @Ollama?")).toEqual(["ollama"]); // as its models are called
  });

  it("finds several, each once, in order", () => {
    expect(mentionedProviders("@Gemini draft it, @Claude check it, then @gemini again")).toEqual(["gemini", "anthropic"]);
  });

  it("needs the whole name, standing on its own", () => {
    expect(mentionedProviders("@Claudette, hi")).toEqual([]);
    expect(mentionedProviders("write to me@claude.ai")).toEqual([]);
    expect(mentionedProviders("ask Claude")).toEqual([]);
    expect(mentionedProviders("@@Claude")).toEqual([]);
    expect(mentionedProviders("@Claude_bot")).toEqual([]);
  });

  it("finds one at the start of a line", () => {
    expect(mentionedProviders("First line\n@Claude second")).toEqual(["anthropic"]);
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

  it("still knows the helpers of a split job, whose names canvases have saved", () => {
    expect(mentionReplyOwner("Claude 2 (for Ada)")).toBe("Ada");
    expect(mentionReplyOwner("Claude 22 (for Ada)")).toBeNull();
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

describe("people in a comment", () => {
  const names = ["Ada", "Ada Lovelace", "Bo (GitHub)", "Åsa", "Claude", "C.J."];

  it("are found by their whole name, in any case, the longest that fits", () => {
    expect(peopleMentioned("@ada, @ADA LOVELACE and @åsa: look", names)).toEqual(["Ada", "Ada Lovelace", "Åsa"]);
    expect(peopleMentioned("Thanks @Ada Lovelace!", names)).toEqual(["Ada Lovelace"]);
    expect(peopleMentioned("@Ada Love is close", names)).toEqual(["Ada"]);
    expect(peopleMentioned("(@Bo (GitHub)) and @C.J.", names)).toEqual(["Bo (GitHub)", "C.J."]);
  });

  it("aren't found inside other words, in addresses, or under an assistant's name", () => {
    expect(peopleMentioned("me@Ada.org, @Adam, Ada, @CxJx and @Claude", names)).toEqual([]);
    expect(peopleMentioned("@Ada", [])).toEqual([]);
  });

  it("are marked beside the assistants", () => {
    expect(mentionParts("@Ada Lovelace, ask @Claude", names)).toEqual([
      { text: "@Ada Lovelace", mention: "person" },
      { text: ", ask ", mention: null },
      { text: "@Claude", mention: "anthropic" },
    ]);
  });
});
