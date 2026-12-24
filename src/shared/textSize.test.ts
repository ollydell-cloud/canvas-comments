import { describe, expect, it } from "vitest";
import { textHeight, textWidths } from "./textSize.js";

const look = (text: string, fontSize = 20, fontWeight = 400) => ({ text, fontSize, fontWeight });
/** How many lines the text takes in a box this wide. */
const lines = (text: string, width: number, fontSize = 20) => textHeight(look(text, fontSize), width) / (fontSize * 1.25);

describe("the room text takes", () => {
  it("is wider in larger and bolder letters", () => {
    const { whole } = textWidths(look("Fresh bread"));
    expect(whole).toBeGreaterThan(90);
    expect(whole).toBeLessThan(130);
    expect(textWidths(look("Fresh bread", 40)).whole / whole).toBeCloseTo(2, 1);
    expect(textWidths(look("Fresh bread", 20, 600)).whole).toBeGreaterThan(whole);
  });

  it("goes by the widest line, and the longest word", () => {
    expect(textWidths(look("one two\nseventeen")).whole).toBe(textWidths(look("seventeen")).whole);
    expect(textWidths(look("one two seventeen")).word).toBe(textWidths(look("seventeen")).whole);
    expect(textWidths(look(""))).toEqual({ whole: 0, word: 0 });
  });

  it("is a line for each new line, and for each time the words don't fit", () => {
    expect(lines("One line", 500)).toBe(1);
    expect(lines("One\n\nthree", 500)).toBe(3);
    expect(lines("Two words", textWidths(look("Two words")).whole)).toBe(1);
    expect(lines("Two words", textWidths(look("words")).whole)).toBe(2);
    expect(lines("", 100)).toBe(1);
  });

  it("breaks a word that's longer than a line", () => {
    const word = "x".repeat(100);
    expect(lines(word, textWidths(look(word)).whole / 4)).toBeGreaterThanOrEqual(4);
    expect(lines(`a ${word} b`, 200)).toBeGreaterThan(lines(word, 200) - 1);
    expect(lines(word, 1)).toBeLessThan(2000); // a box narrower than a letter
  });

  it("breaks after a hyphen", () => {
    expect(textWidths(look("hand-laminated")).word).toBe(textWidths(look("laminated")).whole);
    expect(lines("hand-laminated", textWidths(look("laminated")).whole)).toBe(2);
    expect(lines("all hand-made", textWidths(look("all hand-")).whole)).toBe(2);
    expect(lines("all hand-made - so", textWidths(look("all hand-made - so")).whole)).toBe(1);
  });

  it("knows accents, other alphabets, squares and emoji", () => {
    const width = (text: string) => textWidths(look(text, 100)).whole;
    expect(width("é")).toBe(width("e"));
    expect(width("e\u0301")).toBe(width("e"));
    expect(width("漢")).toBe(104);
    expect(width("д")).toBeGreaterThan(width("e"));
    expect(width("😀")).toBeGreaterThan(width("漢"));
  });
});
