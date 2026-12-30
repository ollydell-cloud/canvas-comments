import { byName, COLOUR_FIELDS, NAME_FIELD, sameName } from "./colours.js";
import { LIMITS, type NamedColour, type NewItemMessage } from "./protocol.js";

/**
 * The names a web page has for its own colours (**Add a web page**), from its style sheet's variables: `--color-primary` is "Primary".
 * The browser finds which of them its elements use (client/pageReader.ts); this chooses a name for each colour, and fits them in with the
 * canvas's. Pure. See DECISIONS.md (179).
 */

/** A colour with the name a page has for it. */
export interface PageColour {
  name: string;
  /** `#rrggbb`. */
  value: string;
}

/** A variable of a page that is a colour: its name as written, and how many places on the page get their colour from it, by a detour or not. */
export interface PageVariable {
  variable: string;
  value: string;
  uses: number;
}

/** Words that say nothing of what a colour is for. */
const NOISE = new Set("color colour colors colours clr theme preset global token tokens palette sys ref default value rgb hsl hex".split(" "));
const IN_FULL: Record<string, string> = { bg: "background", btn: "button", txt: "text", fg: "text" };
/** Words for how a colour looks, not what it's for: --white, --red-500. */
const LOOKS =
  /(^|[-_])(white|black|gr[ae]y|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|brown)([-_]|$)|\d/i;
/** What a page's main colours are often called: worth having though the page uses them by a detour that can't be followed. */
const MAIN = /^(brand|primary|secondary|accent)$/i;

const wordsOf = (variable: string) =>
  variable
    .replace(/^--/, "")
    .split(/[-_]+|(?<=[a-z\d])(?=[A-Z])/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());

/** The first words that most of a page's variables share, such as its framework's: "bs" of --bs-primary. */
function prefixOf(all: readonly string[][]): number {
  let n = 0;
  let list = all;
  while (n < 3) {
    const firsts = new Map<string, number>();
    for (const words of list) if (words.length > n + 1) firsts.set(words[n]!, (firsts.get(words[n]!) ?? 0) + 1);
    const [word, count] = [...firsts].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
    if (count < 3 || count < all.length * 0.6 || MAIN.test(word)) return n;
    list = list.filter((words) => words[n] === word);
    n++;
  }
  return n;
}

/** A variable's name in words: `--color`, which says nothing, is what a style sheet calls its text's. `prefix`: words that others begin with too, by which it's known (prefixOf()). */
function inWords(words: readonly string[], prefix: readonly string[]): string {
  const shared = prefix.every((w, i) => words[i] === w) && words.length > prefix.length;
  const rest = shared ? words.slice(prefix.length) : words;
  const telling = rest.filter((w) => !NOISE.has(w));
  const said = (telling.length > 0 ? telling : ["text"]).map((w) => IN_FULL[w] ?? w).join(" ");
  return (said[0]!.toUpperCase() + said.slice(1)).slice(0, LIMITS.colourNameMax - 3).trim();
}

/**
 * One name for each colour that the page mostly takes from a variable, the most used first. `uses`: in how many places each colour is.
 * One that's mostly written as itself gets none: a name such as "Header" would be wrong for every white there is.
 */
export function pageColours(uses: ReadonlyMap<string, number>, variables: readonly PageVariable[]): PageColour[] {
  const words = new Map(variables.map((v) => [v.variable, wordsOf(v.variable)]));
  const all = [...words.values()];
  const n = prefixOf(all);
  // The words most share: taken from one that has them.
  const heads = new Map<string, number>();
  for (const w of all) if (w.length > n) heads.set(w.slice(0, n).join(" "), (heads.get(w.slice(0, n).join(" ")) ?? 0) + 1);
  const prefix = n === 0 ? [] : [...heads].sort((a, b) => b[1] - a[1])[0]![0].split(" ");
  const nameFor = (v: PageVariable) => inWords(words.get(v.variable)!, prefix);

  const named: PageColour[] = [];
  for (const [value, places] of [...uses].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))) {
    const most = (v: PageVariable) => v.uses > 0 && v.uses * 2 >= places;
    // Of those that most places use, one that says what it's for comes before one that says how it looks.
    const looks = (v: PageVariable) => Number(!most(v)) * 2 + Number(LOOKS.test(v.variable));
    const these = variables
      .filter((v) => v.value === value)
      .sort((a, b) => looks(a) - looks(b) || b.uses - a.uses || a.variable.length - b.variable.length || (a.variable < b.variable ? -1 : 1));
    const best = these[0] && most(these[0]) ? these[0] : these.find((v) => MAIN.test(nameFor(v)));
    if (!best) continue;
    const name = nameFor(best);
    let free = name;
    for (let i = 2; named.some((c) => sameName(c.name, free)); i++) free = `${name} ${i}`;
    named.push({ name: free, value });
  }
  return named.slice(0, LIMITS.coloursMax);
}

/**
 * A page's items with its colours' names, and the names that are new to the canvas, to add with them. One the canvas has with the same
 * value is that one. One it has with another value gets the page's own value on the page's frame, the first item, so that adding a page
 * changes nothing else.
 */
export function withPageNames(
  items: readonly NewItemMessage[],
  page: readonly PageColour[],
  canvas: readonly NamedColour[],
  newId: () => string,
): { items: NewItemMessage[]; colours: NamedColour[] } {
  const used = new Set(items.flatMap((i) => (i.type === "shape.create" ? COLOUR_FIELDS.map((key) => i[key]) : [])));
  const wanted = page.filter((c) => used.has(c.value));
  const ids = new Map<string, string>();
  const own: Record<string, string> = {};
  const taken = new Set<string>();
  const added: NamedColour[] = [];
  for (const { name, value } of wanted) {
    const known = canvas.find((c) => sameName(c.name, name));
    if (!known) continue;
    ids.set(value, known.id);
    taken.add(known.id);
    if (known.value !== value) own[known.id] = value;
  }
  for (const { name, value } of wanted) {
    if (ids.has(value)) continue;
    const known = canvas.find((c) => c.value === value && !taken.has(c.id));
    if (known) {
      ids.set(value, known.id);
      taken.add(known.id);
    } else if (canvas.length + added.length < LIMITS.coloursMax) {
      const id = newId();
      ids.set(value, id);
      added.push({ id, name, value });
    }
  }
  if (ids.size === 0) return { items: [...items], colours: [] };
  return {
    items: items.map((item, i) => {
      if (item.type !== "shape.create") return item;
      const names = COLOUR_FIELDS.flatMap((key) => {
        const id = item[key] ? ids.get(item[key]) : undefined;
        return id ? [[NAME_FIELD[key], id] as const] : [];
      });
      return { ...item, ...Object.fromEntries(names), ...(i === 0 && Object.keys(own).length > 0 && { ownColours: own }) };
    }),
    colours: byName(added),
  };
}
