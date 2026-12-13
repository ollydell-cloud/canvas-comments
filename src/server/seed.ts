// Generates test content (users, threads, replies) into a local data folder, for trying the app
// with a lot of comments. Development only. See docs-site/docs/technical/local-development.md.
//
//   npm run seed -- --users 50 --threads 100 --max-replies 20
//   npm run seed -- --help
import { randomUUID } from "node:crypto";
import { mkdir, readdir, unlink } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { ITEM_PLACEMENTS, type ItemId } from "../shared/canvasItems.js";
import { AVATAR_COLORS, type Anchor, type Comment, DEFAULT_CANVAS_ID, LIMITS, type Thread } from "../shared/protocol.js";
import { AvatarStore } from "./avatars.js";
import { ThreadStore } from "./store.js";

export interface SeedOptions {
  users: number;
  threads: number;
  /** Each thread gets 0 to this many replies; most get a few, some get close to the maximum. */
  maxReplies: number;
  /** Timestamps are spread over this many days before now. */
  days: number;
  /** Share of threads that are resolved, 0–1. */
  resolved: number;
  /** Share of replies that answer another reply rather than the thread, 0–1. */
  nesting: number;
  /** Same seed, same content. */
  seed: number;
}

export const DEFAULTS: SeedOptions = { users: 50, threads: 100, maxReplies: 20, days: 14, resolved: 0.2, nesting: 0.4, seed: 1 };

/** Pins are kept this far inside an item's edges (share of its size), so they sit clearly on it. */
const INSET = 0.08;
/** Zooms a commenter might have been at, weighted towards 100%. */
const ZOOMS = [0.5, 0.75, 1, 1, 1, 1, 1.5, 2, 2, 4];

// ---------- Random helpers (seeded, so runs are repeatable) ----------

/** mulberry32: a small, fast seeded generator returning [0, 1). */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rand = () => number;
const int = (rand: Rand, min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
const pick = <T>(rand: Rand, list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;

// ---------- Names and text ----------

const FIRST = [
  "Ada",
  "Ben",
  "Chloé",
  "Dev",
  "Elena",
  "Femi",
  "Grace",
  "Hiro",
  "Ines",
  "Jonas",
  "Kai",
  "Lena",
  "Mateo",
  "Nina",
  "Omar",
  "Priya",
  "Quinn",
  "Rosa",
  "Sam",
  "Tariq",
  "Uma",
  "Viktor",
  "Wen",
  "Yara",
  "Zoe",
  "Aiden",
  "Bea",
  "Carlos",
  "Dana",
  "Emil",
  "Freya",
  "Gus",
  "Hana",
  "Ivan",
  "Julia",
  "Kofi",
  "Leo",
  "Mia",
  "Noah",
  "Olga",
];
const LAST = [
  "Andersson",
  "Baker",
  "Chen",
  "Diallo",
  "Evans",
  "Fischer",
  "García",
  "Hansen",
  "Ito",
  "Jensen",
  "Kowalski",
  "Lindqvist",
  "Martin",
  "Nakamura",
  "O'Brien",
  "Patel",
  "Quintero",
  "Rossi",
  "Silva",
  "Tanaka",
  "Ueda",
  "Varga",
  "Weber",
  "Xu",
  "Yilmaz",
  "Zhang",
  "Berg",
  "Costa",
  "Dubois",
  "Ek",
];

/** Things to comment on: some for any item, some for the kind of item the pin is on. */
const SUBJECTS = [
  "the spacing here",
  "this colour",
  "the contrast",
  "this shadow",
  "the alignment",
  "the corner radius",
  "the visual hierarchy",
  "the margins",
  "this edge",
];
const ITEM_SUBJECTS: Record<ItemId, string[]> = {
  knot: ["the lighting on the model", "the rotation speed", "the blue of the knot", "the reflections", "the model's size"],
  crystal: ["the faceting", "the pink of the crystal", "the flat shading", "the rotation speed", "the model's size"],
  note: ["the wording", "the font size", "the sticky note's tilt", "the yellow", "the line spacing", "the instructions"],
  image: ["the image crop", "the sunset colours", "the mountains", "the alt text", "the image ratio"],
  checklist: ["the progress bar", "the checkbox size", "the strikethrough", "the item order", "the list title", "the counter"],
};
const OBSERVATIONS = [
  "feels a bit off",
  "works really well",
  "is hard to read on small screens",
  "doesn't match the style guide",
  "could be more consistent",
  "draws the eye too much",
  "looks great",
  "is slightly too tight",
  "needs more breathing room",
  "is confusing for new users",
  "is much better than the last version",
  "might not pass accessibility checks",
];
const SUGGESTIONS = [
  "Could we try a lighter shade?",
  "Maybe increase it by 4 px?",
  "What if we align it to the grid?",
  "Let's test it with a few users.",
  "Can we check this in dark mode too?",
  "I'd reduce it a little.",
  "Should we follow the pattern from the settings page?",
  "Worth a quick A/B test.",
  "Let's discuss in the next review.",
];
const REPLIES = [
  "Agreed.",
  "Good catch!",
  "I'm not sure about this one.",
  "Done, updated in the latest version.",
  "+1",
  "Can you share a screenshot?",
  "I think it's fine as it is.",
  "Let's keep it for now and revisit next sprint.",
  "Updated, have a look.",
  "Same issue on mobile.",
  "That's intentional, see the brief.",
  "Nice, much clearer now.",
  "I'll pick this up.",
  "Could we get a second opinion?",
  "Not convinced, it was clearer before.",
  "Fixed.",
];

/** `count` distinct names; about 1 in 6 is a single name. */
function makeNames(rand: Rand, count: number): string[] {
  const names = new Set<string>();
  let attempts = 0;
  while (names.size < count) {
    const first = pick(rand, FIRST);
    let name = rand() < 0.17 ? first : `${first} ${pick(rand, LAST)}`;
    // Draw again on a repeat; only number names once the lists run out (about 1,200 users).
    if (names.has(name) && ++attempts < 200) continue;
    if (names.has(name)) name = `${name} ${names.size}`;
    attempts = 0;
    names.add(name.slice(0, LIMITS.authorMax));
  }
  return [...names];
}

function startText(rand: Rand, item: ItemId): string {
  const subjects = [...ITEM_SUBJECTS[item], ...ITEM_SUBJECTS[item], ...SUBJECTS]; // mostly about the item
  const subject = pick(rand, subjects);
  let text = `${subject[0]!.toUpperCase()}${subject.slice(1)} ${pick(rand, OBSERVATIONS)}.`;
  if (rand() < 0.6) text += ` ${pick(rand, SUGGESTIONS)}`;
  if (rand() < 0.15) text += `\n\nAlso, ${pick(rand, subjects)} ${pick(rand, OBSERVATIONS)}.`;
  return text;
}

function replyText(rand: Rand, to: string): string {
  const text = rand() < 0.3 ? `${pick(rand, REPLIES)} ${pick(rand, SUGGESTIONS)}` : pick(rand, REPLIES);
  return rand() < 0.2 ? `@${to} ${text}` : text;
}

// ---------- Generation ----------

export interface Generated {
  threads: Thread[];
  /** Username → avatar colour. */
  avatars: Record<string, string>;
}

/** Builds the content in memory. Pure apart from `now`, so it can be tested. */
export function generate(options: SeedOptions, now = Date.now()): Generated {
  const rand = seeded(options.seed);
  const users = makeNames(rand, options.users);
  const avatars = Object.fromEntries(users.map((u) => [u, pick(rand, AVATAR_COLORS).value]));

  // Some people comment far more than others: weight users like a long tail (Zipf).
  const weights = users.map((_, i) => 1 / (i + 1) ** 0.6);
  const total = weights.reduce((a, b) => a + b, 0);
  const someone = (not?: string): string => {
    for (let attempt = 0; attempt < 5; attempt++) {
      let r = rand() * total;
      const i = weights.findIndex((w) => (r -= w) < 0);
      const user = users[i < 0 ? users.length - 1 : i]!;
      if (user !== not || users.length === 1) return user;
    }
    return users[0]!;
  };

  const span = options.days * 86_400_000;
  const iso = (t: number) => new Date(Math.min(t, now)).toISOString();
  const threads: Thread[] = [];

  // Every pin is on one of the canvas items, at a random spot inside it, with its objectId.
  // Bigger items get more pins, in proportion to their area.
  const items = Object.values(ITEM_PLACEMENTS);
  const areas = items.map((i) => i.w * i.h);
  const totalArea = areas.reduce((a, b) => a + b, 0);
  const someItem = () => {
    let r = rand() * totalArea;
    return items[areas.findIndex((a) => (r -= a) < 0)] ?? items[0]!;
  };

  for (let t = 0; t < options.threads; t++) {
    const start = now - span + rand() * span * 0.9; // leave room for replies
    const item = someItem();
    const anchor: Anchor = {
      objectId: item.id,
      x: Math.round(item.x + item.w * (INSET + rand() * (1 - 2 * INSET))),
      y: Math.round(item.y + item.h * (INSET + rand() * (1 - 2 * INSET))),
      zoom: pick(rand, ZOOMS),
    };
    const comment = (author: string, body: string, parentId: string | null, at: number): Comment => ({
      id: randomUUID(),
      parentId,
      author,
      body,
      createdAt: iso(at),
      editedAt: rand() < 0.05 ? iso(at + rand() * 3_600_000) : null,
      likes: rand() < 0.3 ? [...new Set(Array.from({ length: int(rand, 1, 5) }, () => someone()))] : [],
      deleted: false,
    });

    const first = comment(someone(), startText(rand, item.id), null, start);
    const comments = [first];
    // Most threads get a few replies, some get close to the maximum.
    const replies = Math.round(options.maxReplies * rand() ** 2);
    let at = start;
    for (let r = 0; r < replies; r++) {
      at += rand() * ((now - start) / (replies + 1)); // stays before now
      const parent = rand() < options.nesting ? pick(rand, comments) : first;
      const author = someone(parent.author);
      comments.push(comment(author, replyText(rand, parent.author), parent === first ? null : parent.id, at));
    }

    const last = Math.min(at, now);
    const resolved = rand() < options.resolved;
    const resolvedAt = resolved ? Math.min(now, last + rand() * 86_400_000) : null;
    const resolvedBy = resolved ? someone() : null;
    threads.push({
      id: randomUUID(),
      canvasId: DEFAULT_CANVAS_ID,
      createdAt: iso(start),
      updatedAt: iso(resolvedAt ?? last),
      anchor,
      resolved,
      resolvedBy,
      resolvedAt: resolvedAt === null ? null : iso(resolvedAt),
      comments,
      events: resolvedBy && resolvedAt !== null ? [{ type: "resolved", by: resolvedBy, at: iso(resolvedAt) }] : [],
    });
  }
  return { threads, avatars };
}

// ---------- Command line ----------

const HELP = `Generate test content into a local data folder (development only).

  npm run seed -- [options]

  --users <n>        People commenting (default ${DEFAULTS.users})
  --threads <n>      Threads, each started by one comment (default ${DEFAULTS.threads})
  --max-replies <n>  Most replies in one thread (default ${DEFAULTS.maxReplies})
  --days <n>         Spread timestamps over this many days (default ${DEFAULTS.days})
  --resolved <0-1>   Share of threads resolved (default ${DEFAULTS.resolved})
  --nesting <0-1>    Share of replies that answer another reply (default ${DEFAULTS.nesting})
  --seed <n>         Same seed, same content (default ${DEFAULTS.seed})
  --clear            Delete the existing threads first
  --data-dir <path>  Data folder (default: DATA_DIR, else ./data)

Restart the server afterwards: it reads the data folder when it starts.`;

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      users: { type: "string" },
      threads: { type: "string" },
      "max-replies": { type: "string" },
      days: { type: "string" },
      resolved: { type: "string" },
      nesting: { type: "string" },
      seed: { type: "string" },
      clear: { type: "boolean", default: false },
      "data-dir": { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (values.help) return console.log(HELP);

  // Never on the hosted app: this writes straight into the data folder.
  if (process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_VOLUME_MOUNT_PATH || process.env.NODE_ENV === "production") {
    throw new Error("The seed command is for local development only.");
  }

  const number = (name: string, value: string | undefined, fallback: number, min: number, max: number, whole = true) => {
    if (value === undefined) return fallback;
    const n = Number(value);
    if (!Number.isFinite(n) || n < min || n > max || (whole && !Number.isInteger(n))) {
      throw new Error(`--${name} must be ${whole ? "a whole number" : "a number"} from ${min} to ${max}.`);
    }
    return n;
  };
  const options: SeedOptions = {
    users: number("users", values.users, DEFAULTS.users, 1, 1000),
    threads: number("threads", values.threads, DEFAULTS.threads, 1, 5000),
    maxReplies: number("max-replies", values["max-replies"], DEFAULTS.maxReplies, 0, 200),
    days: number("days", values.days, DEFAULTS.days, 1, 365),
    resolved: number("resolved", values.resolved, DEFAULTS.resolved, 0, 1, false),
    nesting: number("nesting", values.nesting, DEFAULTS.nesting, 0, 1, false),
    seed: number("seed", values.seed, DEFAULTS.seed, 0, 2 ** 32 - 1),
  };

  const dataDir = path.resolve(values["data-dir"] ?? process.env.DATA_DIR ?? "data");
  const threadsDir = path.join(dataDir, "threads");
  await mkdir(threadsDir, { recursive: true });
  if (values.clear) {
    const files = (await readdir(threadsDir)).filter((f) => f.endsWith(".json"));
    await Promise.all(files.map((f) => unlink(path.join(threadsDir, f))));
    console.log(`Deleted ${files.length} existing threads from ${threadsDir}.`);
  }
  const store = new ThreadStore(threadsDir); // only used to write files the same way the server does

  const { threads, avatars } = generate(options);
  await Promise.all(threads.map((t) => store.save(t)));
  await store.flush();
  const avatarStore = new AvatarStore(path.join(dataDir, "avatars.json"));
  await avatarStore.load();
  for (const [name, color] of Object.entries(avatars)) avatarStore.set(name, color);
  await avatarStore.flush();

  const comments = threads.reduce((n, t) => n + t.comments.length, 0);
  const perUser = new Map<string, number>();
  for (const c of threads.flatMap((t) => t.comments)) perUser.set(c.author, (perUser.get(c.author) ?? 0) + 1);
  const top = [...perUser]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([u, n]) => `${u} (${n})`);
  const most = Math.max(...threads.map((t) => t.comments.length - 1));
  console.log(
    `Added ${threads.length} threads, ${comments} comments (${comments - threads.length} replies, up to ${most} in one thread) ` +
      `from ${perUser.size} of ${options.users} users to ${threadsDir}.`,
  );
  console.log(`Most active: ${top.join(", ")}.`);
  console.log("Restart the server to load them (stop npm run dev and start it again).");
}

// Run only when called directly (npm run seed), not when imported.
if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("seed.ts")) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
