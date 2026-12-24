/**
 * About how much room text takes in a text box, for the server, which can't draw it: an assistant's new text box is made to
 * fit its words (fitTexts() in src/server/index.ts). People see it in their own system's font, so this goes by a wide one
 * (Inter) and a little over: some room to spare is better than words cut off. Pure.
 */

export interface TextLook {
  text: string;
  fontSize: number;
  fontWeight: number;
}

/** How a text box is drawn (Shapes.tsx): each line this many times its font size. */
const LINE_HEIGHT = 1.25;
/** Room to spare for a wider font. */
const SPARE = 1.04;

/** The widths of " " to "~", in hundredths of the font size. */
const REGULAR = [
  28, 29, 47, 63, 64, 98, 64, 30, 36, 36, 50, 66, 29, 46, 29, 36, 63, 41, 61, 62, 65, 61, 62, 57, 62, 62, 29, 30, 66, 66, 66, 51, 97, 69, 65, 73, 72, 60, 59,
  75, 74, 27, 57, 67, 57, 90, 75, 76, 64, 76, 64, 64, 65, 74, 69, 99, 68, 68, 63, 36, 36, 36, 47, 46, 32, 56, 61, 57, 61, 58, 37, 61, 59, 24, 24, 55, 24, 88,
  59, 60, 61, 61, 38, 53, 33, 59, 56, 82, 55, 56, 55, 43, 33, 43, 66,
];
const BOLD = [
  24, 34, 55, 65, 65, 102, 67, 34, 38, 38, 56, 68, 33, 47, 33, 39, 67, 43, 63, 65, 68, 64, 65, 58, 65, 65, 33, 34, 68, 68, 68, 56, 102, 75, 66, 74, 72, 61, 59,
  75, 75, 28, 58, 72, 57, 93, 76, 77, 65, 78, 66, 65, 67, 73, 75, 104, 74, 73, 66, 38, 39, 38, 49, 48, 37, 58, 63, 59, 63, 60, 40, 63, 62, 27, 27, 58, 27, 91,
  62, 61, 63, 63, 41, 56, 37, 62, 60, 85, 58, 60, 57, 47, 37, 47, 68,
];
/** Letters of other alphabets, and those that fill a square: Chinese, Japanese and Korean, and emoji. */
const OTHER = [70, 78] as const;
const SQUARE = /[\u1100-\u11ff\u2e80-\ud7ff\uf900-\ufaff\uff00-\uffef]/u;
const NO_WIDTH = /^(?:\p{M}|[\u{200b}-\u{200d}])$/u;

/** A character's width, in hundredths of the font size. */
function charWidth(char: string, bold: boolean): number {
  // An accent takes no room of its own: é is as wide as e.
  const code = char.normalize("NFD").codePointAt(0)!;
  const known = (bold ? BOLD : REGULAR)[code - 32];
  if (known !== undefined) return known;
  if (code > 0xffff) return 130;
  if (NO_WIDTH.test(char)) return 0;
  return SQUARE.test(char) ? 100 : OTHER[bold ? 1 : 0];
}

const widthOf = (text: string, { fontSize, fontWeight }: TextLook): number => {
  let sum = 0;
  for (const char of text) sum += charWidth(char, fontWeight >= 600);
  return (sum / 100) * fontSize * SPARE;
};

/** How wide the text is with no line broken, and its longest word: narrower than that, the word itself is broken. */
export function textWidths(look: TextLook): { whole: number; word: number } {
  const widest = (parts: string[]) => Math.ceil(Math.max(0, ...parts.map((p) => widthOf(p, look))));
  return { whole: widest(look.text.split("\n")), word: widest(look.text.split(/\s+|(?<=-)/)) };
}

/** How high the text is in a box this wide: its lines are broken between words, after hyphens, and inside a word that's too long for a line. */
export function textHeight(look: TextLook, width: number): number {
  let lines = 0;
  for (const paragraph of look.text.split("\n")) {
    lines++;
    let used = 0;
    // Each word with the spaces before it, which take no room at the start of a line.
    for (const part of paragraph.match(/\s*[^\s-]*(?:-+|(?=\s|$))/gu) ?? []) {
      const word = part.trimStart();
      if (!word) continue;
      if (used > 0 && used + widthOf(part, look) <= width) {
        used += widthOf(part, look);
        continue;
      }
      if (used > 0) lines++;
      used = widthOf(word, look);
      if (used <= width) continue;
      used = 0;
      for (const char of word) {
        const more = widthOf(char, look);
        if (used > 0 && used + more > width) {
          lines++;
          used = 0;
        }
        used += more;
      }
    }
  }
  return Math.ceil(lines * look.fontSize * LINE_HEIGHT);
}
