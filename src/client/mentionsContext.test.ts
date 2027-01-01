import { describe, expect, it } from "vitest";
import { askIn, mentionAt, mentionOptions, whoIAsk } from "./mentionsContext.js";

const m = {
  assistants: ["anthropic", "gemini"] as const,
  agents: [{ handle: "Cursor", name: "Cursor on my laptop" }],
  people: ["Bo", "Ada Lovelace", "Cleo"],
  away: ["Clara", "Dan"],
  me: "Ann",
  waiting: {},
  stop: () => {},
  undoable: new Set<string>(),
  undoAnswer: () => null,
};

describe("whoIAsk", () => {
  const keys = [{ provider: "tripo" }, { provider: "openai" }, { provider: "anthropic" }] as const;

  it("starts with the services I have a key for, and has the server's Ollama last", () => {
    expect(whoIAsk(keys, "signed-in", true)).toEqual(["openai", "anthropic", "ollama"]);
    expect(whoIAsk([], "signed-in", true)).toEqual(["ollama"]);
    expect(whoIAsk(keys, null, true)).toEqual(["openai", "anthropic"]);
  });

  it("has Ollama for those who haven't signed in only where anyone may ask it", () => {
    expect(whoIAsk([], "signed-in", false)).toEqual([]);
    expect(whoIAsk([], "anyone", false)).toEqual(["ollama"]);
  });
});

describe("askIn", () => {
  it("puts the assistant's name in front, once", () => {
    expect(askIn("", "ollama")).toBe("@Ollama ");
    expect(askIn("make this blue", "ollama")).toBe("@Ollama make this blue");
    expect(askIn("@Ollama make this blue", "ollama")).toBe("@Ollama make this blue");
    expect(askIn("make this blue, @ollama", "ollama")).toBe("make this blue, @ollama");
    expect(askIn("@Claude check this", "openai")).toBe("@ChatGPT @Claude check this");
  });
});

describe("mentionAt", () => {
  it("finds an @ being typed at the caret", () => {
    expect(mentionAt("Hi @Cl", 6)).toEqual({ start: 3, query: "Cl" });
    expect(mentionAt("@", 1)).toEqual({ start: 0, query: "" });
    expect(mentionAt("line\n@ge", 8)).toEqual({ start: 5, query: "ge" });
  });

  it("ignores email addresses, finished words and text after the caret", () => {
    expect(mentionAt("me@claude", 9)).toBeNull();
    expect(mentionAt("@Claude hi", 10)).toBeNull();
    expect(mentionAt("Hi @Cl and more", 15)).toBeNull();
  });
});

describe("mentionOptions", () => {
  it("lists my assistants, then people here and those who were, matching any word's start", () => {
    expect(mentionOptions(m, "").map((o) => o.label)).toEqual(["Claude", "Gemini", "Cursor", "Bo", "Ada Lovelace", "Cleo", "Clara", "Dan"]);
    expect(mentionOptions(m, "c").map((o) => o.label)).toEqual(["Claude", "Cursor", "Cleo", "Clara"]);
    expect(mentionOptions(m, "dan")[0]).toMatchObject({ insert: "@Dan ", detail: "Not here now" });
    expect(mentionOptions(m, "cur")[0]).toMatchObject({ insert: "@Cursor ", detail: "Your agent: Cursor on my laptop" });
    expect(mentionOptions(m, "love").map((o) => o.insert)).toEqual(["@Ada Lovelace "]);
  });

  it("only offers assistants I have a key for", () => {
    expect(mentionOptions(m, "chat")).toEqual([]);
    expect(mentionOptions(m, "lla")).toEqual([]);
    expect(mentionOptions({ ...m, assistants: ["ollama"] }, "lla").map((o) => o.insert)).toEqual(["@Ollama "]);
    expect(mentionOptions(m, "claude")[0]).toMatchObject({ insert: "@Claude ", assistant: "anthropic", detail: "Asks Claude, with your Anthropic key" });
  });
});
