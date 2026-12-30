import { NAME_FIELDS } from "../shared/colours.js";
import { cleanNamedColour, refuseColour } from "./colours.js";
import type { NamedColour } from "../shared/protocol.js";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import type { Writable } from "node:stream";
import {
  base64Length,
  canvasDocument,
  type CanvasDocument,
  canvasFileProblem,
  documentText,
  FILE_FIELDS,
  fileOf,
  type FileItem,
  type FileKind,
} from "../shared/canvasFile.js";
import { componentsOn, needsOf, ownFieldsOf, relinked } from "../shared/components.js";
import { LAYOUT_DEFAULTS } from "../shared/autoLayout.js";
import type { Framed } from "../shared/frames.js";
import { DEFAULT_ORIENTATION, DEFAULT_SHAPE } from "../shared/modelLibrary.js";
import {
  type AddedItem,
  type Canvas,
  type CanvasOptions,
  type CanvasTemplate,
  type CopyParts,
  isWallpaperFile,
  LIMITS,
  type NewItemMessage,
  type OwnField,
  type OwnSizes,
} from "../shared/protocol.js";
import { cleanCanvasName, cleanOptions, cleanTemplate } from "./canvases.js";
import { UserError } from "./threads.js";

/**
 * Canvases as files (shared/canvasFile.ts): writing one, and reading one that someone may have changed by hand, or made to
 * cause harm. Reading trusts nothing in it: each item is made as a new one is, by the same rules, and links between items
 * only to items in the file. All or nothing. See DECISIONS.md (167).
 */

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** Refuses fields the app doesn't know, so nothing in a file disappears without a word. */
function only(value: Record<string, unknown>, known: readonly string[], what: string): void {
  const other = Object.keys(value).find((key) => !known.includes(key));
  if (other !== undefined) throw new UserError(`${what} has something this app doesn't know: "${other.slice(0, 40)}".`);
}

// --- Writing

/** The uploads, as writing a file needs them. */
export interface FileSource {
  /** An upload's size in bytes, or null if it's gone. */
  sizeOf(name: string): Promise<number | null>;
  read(name: string): Promise<Buffer>;
}

export interface CanvasFileOut {
  /** The file's length in bytes. */
  length: number;
  /** Writes it, one picture or 3D model in memory at a time, and no faster than it's taken. */
  writeTo(out: Writable): Promise<void>;
}

/**
 * A canvas as a document, and the sizes of the files it needs, by name. An item whose picture or 3D model is gone from the
 * server is left out: it shows nothing here either.
 */
export async function wholeDocument(canvas: Canvas, items: readonly AddedItem[], uploads: Pick<FileSource, "sizeOf">) {
  const sizes = new Map<string, number>();
  for (const name of canvasDocument(canvas, items).files) {
    const size = await uploads.sizeOf(name);
    if (size !== null) sizes.set(name, size);
  }
  const wallpaper = isWallpaperFile(canvas.wallpaper) && !sizes.has(canvas.wallpaper) ? null : canvas.wallpaper;
  const shown = items.filter((f) => {
    const file = fileOf(f);
    return file === null || sizes.has(file);
  });
  return { ...canvasDocument({ ...canvas, wallpaper }, shown), sizes };
}

/** A canvas as a file to send. `items` are copies: they aren't read again, but writing takes a while. */
export async function writeCanvasFile(canvas: Canvas, items: readonly AddedItem[], uploads: FileSource): Promise<CanvasFileOut> {
  const { document, files, sizes } = await wholeDocument(canvas, items, uploads);
  const head = Buffer.from(`${documentText(document)},\n  "files": {`);
  if (head.length > LIMITS.canvasDocumentBytesMax) throw new UserError("This canvas has too much on it for a file.");
  const tail = files.length > 0 ? "\n  }\n}\n" : "}\n}\n";
  const before = (name: string, i: number) => `${i > 0 ? "," : ""}\n    ${JSON.stringify(name)}: "`;
  const length = head.length + tail.length + files.reduce((sum, name, i) => sum + before(name, i).length + base64Length(sizes.get(name)!) + 1, 0);
  if (length > LIMITS.canvasFileBytesMax)
    throw new UserError(
      `This canvas is too big for a file: it would be ${Math.ceil(length / 1024 / 1024)} MB with its pictures and 3D models, and a file can be at most ${LIMITS.canvasFileBytesMax / 1024 / 1024} MB.`,
    );
  return {
    length,
    async writeTo(out) {
      const send = async (chunk: string | Buffer) => {
        if (out.destroyed) throw new Error("The reader left");
        if (!out.write(chunk)) await Promise.race([once(out, "drain"), once(out, "close")]);
      };
      await send(head);
      for (const [i, name] of files.entries()) {
        await send(before(name, i));
        await send((await uploads.read(name)).toString("base64"));
        await send('"');
      }
      await send(tail);
    },
  };
}

// --- Reading

/** A canvas read from a file, ready to be made: its items have ids of their own, and nobody's name yet. */
export interface OpenedCanvas {
  name: string;
  template: CanvasTemplate;
  options: Partial<CanvasOptions>;
  /** From the lowest layer up. */
  items: AddedItem[];
  colours: NamedColour[];
  hidden: string[];
  locked: string[];
}

/** The rest of the server, as reading a file needs it. */
export interface FileReader {
  /** A new item, by the rules for one (makeItem()). */
  make(msg: NewItemMessage): Promise<AddedItem>;
  /** Items' boxes, with their links, for what's in each frame. */
  boxes(items: readonly AddedItem[]): Framed[];
  /** The most of a kind on a canvas, and its name in the plural. */
  most: Record<FileKind, { max: number; name: string }>;
  hasUpload(name: string): Promise<boolean>;
}

const ITEM_ID = /^[\w-]{1,64}$/;

/** Reads a document, its files uploaded already, or throws a UserError that says what's wrong and where. */
export async function readCanvasFile(value: unknown, server: FileReader): Promise<OpenedCanvas> {
  const problem = canvasFileProblem(value);
  if (problem) throw new UserError(problem);
  const file = value as Record<keyof CanvasDocument, unknown>;
  only(file, ["format", "version", "name", "canvas", "items"], "The file");
  if (!isObject(file.canvas)) throw new UserError("The file doesn't say what its canvas looks like.");
  only(file.canvas, ["template", "background", "wallpaper", "grid", "snap", "colours"], "The file's canvas");
  const options = cleanOptions(file.canvas);
  if (options.wallpaper && isWallpaperFile(options.wallpaper) && !(await server.hasUpload(options.wallpaper)))
    throw new UserError("The canvas's background picture is missing from the file.");
  const colours = coloursFrom(file.canvas.colours);
  if (!Array.isArray(file.items)) throw new UserError("The file has no list of items.");

  // Before any is made: how many there are of each kind, and that each can be pointed to.
  const given = file.items as unknown[];
  const counts = new Map<FileKind, number>();
  const names = new Set<string>();
  for (const [i, item] of given.entries()) {
    if (!isObject(item) || typeof item.kind !== "string" || !Object.hasOwn(FILE_FIELDS, item.kind))
      throw new UserError(`Item ${i + 1} in the file isn't of a kind this app knows.`);
    if (typeof item.id !== "string" || !ITEM_ID.test(item.id)) throw new UserError(`Item ${i + 1} in the file needs an id: letters, digits, - and _.`);
    if (names.has(item.id)) throw new UserError(`Item ${i + 1} in the file has the same id as another.`);
    names.add(item.id);
    const kind = item.kind as FileKind;
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  for (const [kind, count] of counts) {
    const { max, name } = server.most[kind];
    if (count > max) throw new UserError(`The file has ${count} ${name}, and a canvas can hold at most ${max}.`);
  }

  const items: AddedItem[] = [];
  /** The new ids, by the file's. */
  const ids = new Map<string, string>();
  for (const [i, item] of (given as FileItem[]).entries()) {
    const made = await about(i, item, () => makeFrom(item, server.make));
    ids.set(item.id, made.item.id);
    items.push(made);
  }
  const byFileId = new Map((given as FileItem[]).map((item, i) => [item.id, items[i]!]));
  const taken = new Set<string>();
  for (const [i, item] of (given as FileItem[]).entries()) await about(i, item, () => link(item, items[i]!, byFileId, taken, ids));
  checkComponents(items, server);
  for (const [i, { kind, item }] of items.entries())
    if (
      kind === "shape" &&
      [...NAME_FIELDS.map((field) => item[field]), ...Object.keys(item.ownColours ?? {})].some((id) => id !== null && !colours.some((c) => c.id === id))
    )
      throw new UserError(`Item ${i + 1} in the file (shape): it uses a named colour that isn't in the file.`);

  const marked = (mark: "hidden" | "locked") => (given as FileItem[]).flatMap((item) => (item[mark] === true ? [ids.get(item.id)!] : []));
  return {
    name: cleanCanvasName(file.name),
    template: cleanTemplate(file.canvas.template),
    options,
    items,
    colours,
    hidden: marked("hidden"),
    locked: marked("locked"),
  };
}

/** The file's named colours: none in one made before there were any. */
function coloursFrom(value: unknown): NamedColour[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new UserError("The file's canvas has colours that aren't a list.");
  const colours: NamedColour[] = [];
  for (const given of value as unknown[]) {
    if (isObject(given)) only(given, ["id", "name", "value"], "A named colour");
    const colour = cleanNamedColour(given);
    refuseColour(colour, colours);
    if (colours.some((c) => c.id === colour.id)) throw new UserError(`Two named colours in the file have the id ${colour.id}.`);
    colours.push(colour);
  }
  return colours;
}

/** Says which item is wrong. */
async function about<T>(i: number, item: FileItem, run: () => T | Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (!(err instanceof UserError)) throw err;
    throw new UserError(`Item ${i + 1} in the file (${item.kind}): ${err.message}`);
  }
}

/** Where a stroke's corner is: up to half its thickness outside where its points can be. */
function strokePlace(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > LIMITS.noteRange + LIMITS.strokeWidthMax)
    throw new UserError("That's not a place on the canvas.");
  return value;
}
const hundredths = (n: number) => Math.round(n * 100) / 100;

/** One item, as a new one: its links to others come after. */
async function makeFrom(item: FileItem, make: FileReader["make"]): Promise<AddedItem> {
  only(item, ["id", "kind", "hidden", "locked", ...FILE_FIELDS[item.kind]], "It");
  for (const mark of ["hidden", "locked"] as const)
    if (item[mark] !== undefined && typeof item[mark] !== "boolean") throw new UserError(`Whether it's ${mark} is true or false.`);
  const { id: _id, kind, hidden: _hidden, locked: _locked, ...fields } = item;
  const nested = (key: string, known: readonly string[]) => isObject(fields[key]) && only(fields[key], known, `Its ${key}`);
  switch (kind) {
    case "shape": {
      const { type, ownSizes: _sizes, component: _component, copyOf: _copyOf, parts: _parts, ...look } = fields;
      nested("layout", ["direction", ...Object.keys(LAYOUT_DEFAULTS)]);
      return make({ ...look, type: "shape.create", shapeType: type } as unknown as NewItemMessage);
    }
    case "checklist": {
      const tasks = fields.tasks === undefined ? [] : fields.tasks;
      if (Array.isArray(tasks)) for (const task of tasks) if (isObject(task)) only(task, ["text", "done"], "A task");
      return make({ ...fields, tasks, type: "checklist.create" } as unknown as NewItemMessage);
    }
    case "stroke": {
      // Its points are from its corner, as they're kept; a new one's are from the canvas's middle.
      const { x, y, ...line } = fields;
      const made = await make({ ...line, type: "stroke.create" } as unknown as NewItemMessage);
      if (made.kind !== "stroke") return made;
      const { item: stroke } = made;
      if (Math.abs(stroke.x) < 0.02 && Math.abs(stroke.y) < 0.02) {
        // As the app wrote it: kept to the last digit, rather than rounded again each time it's opened.
        Object.assign(stroke, { x: 0, y: 0, points: (line.points as number[]).map(hundredths) });
      }
      stroke.x = hundredths(stroke.x + strokePlace(x));
      stroke.y = hundredths(stroke.y + strokePlace(y));
      return made;
    }
    case "model":
      nested("shape", Object.keys(DEFAULT_SHAPE));
      nested("orientation", Object.keys(DEFAULT_ORIENTATION));
      return make({ ...fields, type: "model.create" } as unknown as NewItemMessage);
    default:
      return make({ ...fields, type: `${kind}.create` } as unknown as NewItemMessage);
  }
}

/** Gives a shape its links to others: the sizes of what its layout stretches, and what it's a component or linked copy of. */
function link(given: FileItem, made: AddedItem, items: ReadonlyMap<string, AddedItem>, taken: Set<string>, ids: ReadonlyMap<string, string>): void {
  if (given.kind !== "shape" || made.kind !== "shape") return;
  const { ownSizes, component, copyOf, parts } = given;
  const shape = made.item;
  if (shape.type !== "frame") {
    if (ownSizes ?? component ?? copyOf ?? parts) throw new UserError("Only a frame can be a component or a linked copy, or have a layout.");
    return;
  }
  if (ownSizes != null) shape.ownSizes = sizesFrom(ownSizes, ids);
  if (component !== undefined && typeof component !== "boolean") throw new UserError("Whether it's a component is true or false.");
  shape.component = component === true;
  if (copyOf == null) {
    if (parts != null) throw new UserError("It has parts, but not what it's a linked copy of.");
    return;
  }
  if (shape.component) throw new UserError("It can't be both a component and a linked copy.");
  const original = typeof copyOf === "string" ? items.get(copyOf) : undefined;
  if (original?.kind !== "shape" || original.item.type !== "frame") throw new UserError("What it's a linked copy of isn't in the file.");
  shape.copyOf = copyOf as string;
  shape.parts = partsFrom(parts, given.id, copyOf as string, items, taken);
  Object.assign(shape, relinked(shape, ids));
}

function sizesFrom(value: unknown, ids: ReadonlyMap<string, string>): OwnSizes {
  if (!isObject(value)) throw new UserError("Its ownSizes give a size for each item.");
  return Object.fromEntries(
    Object.entries(value).map(([id, size]) => {
      const mine = ids.get(id);
      if (!mine) throw new UserError("Its ownSizes name an item that isn't in the file.");
      if (!isObject(size)) throw new UserError("Its ownSizes give a size for each item.");
      only(size, ["w", "h"], "A size");
      for (const side of Object.values(size))
        if (typeof side !== "number" || !Number.isFinite(side) || side < 0 || side > LIMITS.shapeSizeMax)
          throw new UserError(`A size is from 0 to ${LIMITS.shapeSizeMax}.`);
      return [mine, { ...size }];
    }),
  );
}

/** A linked copy's parts, with the file's ids: each stands for one item of the component, is of its kind, and is in no other copy. */
function partsFrom(value: unknown, copyId: string, componentId: string, items: ReadonlyMap<string, AddedItem>, taken: Set<string>): CopyParts {
  if (!isObject(value) || !Object.hasOwn(value, componentId)) throw new UserError("A linked copy needs its parts, its frame first of all.");
  return Object.fromEntries(
    Object.entries(value).map(([of, part]) => {
      if (!isObject(part) || typeof part.id !== "string") throw new UserError("Its parts name an item each.");
      only(part, ["id", "own", "w"], "A part");
      const { id, own, w } = part;
      const [mine, original] = [items.get(id), items.get(of)];
      if (!mine || !original) throw new UserError("Its parts name an item that isn't in the file.");
      const isFrame = of === componentId;
      if ((id === copyId) !== isFrame || mine.kind !== original.kind) throw new UserError("One of its parts stands for something else than it is.");
      if (taken.has(id)) throw new UserError("One of its parts is in two linked copies.");
      taken.add(id);
      const known = ownFieldsOf(mine.kind, isFrame);
      if (!Array.isArray(own) || !own.every((key) => known.includes(key as OwnField))) throw new UserError("One of its parts can't have that of its own.");
      if (own.includes("w") !== (w !== undefined) || (w !== undefined && (typeof w !== "number" || !Number.isFinite(w) || w <= 0 || w > LIMITS.shapeSizeMax)))
        throw new UserError("A linked copy with a width of its own says what it is.");
      return [of, { id, own: [...new Set(own as OwnField[])], ...(w !== undefined && { w: w as number }) }];
    }),
  );
}

/** The limits on components, which one item doesn't show. */
function checkComponents(items: readonly AddedItem[], { boxes, most }: FileReader): void {
  const byId = new Map(items.map((f) => [f.item.id, f]));
  const copies = new Map<string, number>();
  for (const f of items) {
    if (f.kind !== "shape" || f.item.copyOf === null) continue;
    const original = byId.get(f.item.copyOf)!;
    if (original.kind !== "shape" || !original.item.component) throw new UserError("The file has a linked copy of something that isn't a component.");
    copies.set(f.item.copyOf, (copies.get(f.item.copyOf) ?? 0) + 1);
  }
  if (Math.max(0, ...copies.values()) > LIMITS.componentCopiesMax)
    throw new UserError(`A component can have at most ${LIMITS.componentCopiesMax} linked copies.`);
  const { contents, loops } = componentsOn(boxes(items), byId);
  if (loops) throw new UserError("The file has a component with a linked copy of itself in it.");
  const { more, sizes } = needsOf(contents, byId);
  if (Math.max(0, ...sizes.values()) > LIMITS.componentItemsMax)
    throw new UserError(`A component can have at most ${LIMITS.componentItemsMax} items, with its frame.`);
  for (const [kind, extra] of more) {
    const here = items.filter((f) => f.kind === kind).length;
    if (extra > 0 && here + extra > most[kind].max)
      throw new UserError(`The file's linked copies need more ${most[kind].name} than a canvas can hold, ${most[kind].max}.`);
  }
}

// --- Between reading a file and making its canvas

/** How long a file that has been read waits for its canvas to be made, and how much waits at once: the oldest goes first. */
const WAIT_MS = 5 * 60_000;
const WAITING_MAX = 20;
const WAITING_BYTES_MAX = 3 * LIMITS.canvasDocumentBytesMax;

/**
 * Files that have been read, until the person's own connection, which knows who they are, asks for the canvas
 * (canvas.open). Whoever has the id can: it's only told to who sent the file.
 */
export class ReadFiles {
  private readonly waiting = new Map<string, { opened: OpenedCanvas; bytes: number; until: number }>();
  constructor(private readonly now: () => number = Date.now) {}

  /** Keeps it, and gives its id. `bytes`: how long the document was. */
  add(opened: OpenedCanvas, bytes: number): string {
    this.forgetOld();
    const held = () => [...this.waiting.values()].reduce((sum, w) => sum + w.bytes, 0);
    while (this.waiting.size > 0 && (this.waiting.size >= WAITING_MAX || held() + bytes > WAITING_BYTES_MAX))
      this.waiting.delete(this.waiting.keys().next().value!);
    const id = randomUUID();
    this.waiting.set(id, { opened, bytes, until: this.now() + WAIT_MS });
    return id;
  }

  /** The uploads that the waiting ones show, so they aren't cleared away as unused. */
  uploads(): string[] {
    return [...this.waiting.values()].flatMap(({ opened }) => [...opened.items.map(fileOf), opened.options.wallpaper ?? null]).filter((name) => name !== null);
  }

  /** The file with this id, once. */
  take(id: unknown): OpenedCanvas {
    this.forgetOld();
    const found = typeof id === "string" ? this.waiting.get(id) : undefined;
    if (!found) throw new UserError("That file isn't here any more. Open it again.");
    this.waiting.delete(id as string);
    return found.opened;
  }

  private forgetOld(): void {
    for (const [id, { until }] of this.waiting) if (until <= this.now()) this.waiting.delete(id);
  }
}

/** Who an address is for: a person's assistant, by its access token. */
export interface AddressOwner {
  accountId: string;
  tokenId: string;
}
const ADDRESS_MS = 10 * 60_000;
const ADDRESSES_EACH = 5;

/**
 * Addresses that a person's assistant can send one canvas file to (POST /api/canvas-files/<id>), so that a file, with its
 * pictures, needn't pass through the assistant itself. Knowing one is enough to use it. It works until a canvas has been
 * made with it, for 10 minutes at most: a file that's refused can be put right and sent again.
 */
export class FileAddresses {
  private readonly open = new Map<string, { owner: AddressOwner; until: number; busy: boolean }>();
  constructor(private readonly now: () => number = Date.now) {}

  /** A new one. A person has a few at a time: their oldest stops working. */
  add(owner: AddressOwner): { id: string; seconds: number } {
    for (const [id, { until }] of this.open) if (until <= this.now()) this.open.delete(id);
    const theirs = [...this.open].filter(([, a]) => a.owner.accountId === owner.accountId);
    for (const [id] of theirs.slice(0, Math.max(0, theirs.length - ADDRESSES_EACH + 1))) this.open.delete(id);
    const id = randomBytes(24).toString("base64url");
    this.open.set(id, { owner, until: this.now() + ADDRESS_MS, busy: false });
    return { id, seconds: ADDRESS_MS / 1000 };
  }

  /** Whose it is, or null if it doesn't work (any more). `run` is given only one file at a time, and says whether it was opened. */
  async use<T>(id: string, run: (owner: AddressOwner) => Promise<{ opened: boolean; answer: T }>): Promise<T | null> {
    const found = this.open.get(id);
    if (!found || found.busy || found.until <= this.now()) return null;
    found.busy = true;
    try {
      const { opened, answer } = await run(found.owner);
      if (opened) this.open.delete(id);
      return answer;
    } finally {
      found.busy = false;
    }
  }
}

/** The items as `author`'s on their new canvas, made now, in their layers. */
export function itemsFor({ items }: OpenedCanvas, canvasId: string, author: string, now = new Date()): AddedItem[] {
  const at = now.toISOString();
  return items.map(
    ({ kind, item }, i) =>
      ({
        kind,
        item: { ...item, canvasId, z: now.getTime() - items.length + i, createdBy: author, createdAt: at, updatedBy: author, updatedAt: at },
      }) as AddedItem,
  );
}
