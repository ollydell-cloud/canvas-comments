/**
 * The landing page's canvas: who's "on" it, the scripted comment threads that talk about the
 * app, and the tour's stops. Nothing here is live: the threads are written for the website, by
 * the same pretend team as the README's pictures, with Oliver answering.
 */

/** People in the threads and pointers, with avatar colours from the app's palette. */
export const PEOPLE = {
  Oliver: "#0b7285",
  Maya: "#3a5bd9",
  Jonas: "#e8590c",
  Priya: "#237032",
  Leo: "#7048e8",
} as const;
export type Person = keyof typeof PEOPLE;

export type Comment = { by: Person; text: string; likes?: Person[]; replies?: Comment[] };
export type Thread = {
  id: string;
  comments: Comment[];
  /** Someone shown typing a reply, as the app shows it. */
  typing?: Person;
};

/** The threads, by id. Each is pinned to an item in index.astro. */
export const THREADS: Record<string, Thread> = {
  welcome: {
    id: "welcome",
    comments: [
      {
        by: "Leo",
        text: "Wait, is this the app?",
        replies: [
          {
            by: "Oliver",
            text: "It's the website, made as a canvas, like the app. Drag to move around; pinch, or hold ⌘/Ctrl and scroll, to zoom. Every pin is a thread like this one.",
            likes: ["Leo", "Maya"],
            replies: [{ by: "Priya", text: "Or select **Take the tour** at the bottom and it shows you round." }],
          },
        ],
      },
    ],
  },
  assistant: {
    id: "assistant",
    comments: [
      {
        by: "Maya",
        text: "What if I don't like what Claude did?",
        replies: [
          {
            by: "Oliver",
            text: "Select **Undo changes** in its reply. It takes back what Claude changed, and leaves alone what anyone has changed since.",
            likes: ["Maya"],
            replies: [{ by: "Jonas", text: "And while it works, the items have its name on them, so nobody has to guess who's doing what." }],
          },
        ],
      },
    ],
  },
  live: {
    id: "live",
    comments: [
      {
        by: "Maya",
        text: "In the real app, everything you see here happens live: replies, likes, pointers and typing reach everyone on the canvas at once.",
        replies: [
          {
            by: "Jonas",
            text: "And the server decides. Browsers only ask; it checks each change, saves it, and sends the whole thread back to everyone, so nobody drifts out of sync.",
            likes: ["Oliver"],
          },
        ],
      },
    ],
  },
  pins: {
    id: "pins",
    comments: [
      {
        by: "Priya",
        text: "Does a pin stay put when I zoom?",
        replies: [
          {
            by: "Oliver",
            text: "It remembers the item under it and the zoom you were at, and **Show on canvas** takes you back to exactly that view.",
            replies: [
              {
                by: "Leo",
                text: "It stays sharp at 6,400% too: pins are placed with a transform, which browsers don't round to whole pixels.",
                likes: ["Priya"],
              },
            ],
          },
        ],
      },
    ],
  },
  presence: {
    id: "presence",
    typing: "Jonas",
    comments: [
      {
        by: "Maya",
        text: "How do pointers land in the right place when we're all zoomed differently?",
        replies: [
          {
            by: "Oliver",
            text: "They're sent in canvas coordinates, up to 20 times a second, and never stored. Each browser draws them at its own pan and zoom.",
            likes: ["Maya"],
          },
        ],
      },
    ],
  },
  mermaid: {
    id: "mermaid",
    comments: [
      {
        by: "Leo",
        text: "Can I write a flowchart as text?",
        replies: [
          {
            by: "Priya",
            text: "Yes: in Mermaid, with the drawing updating as you type. Paste the text, drop a `.mmd` file, or start from a sample.",
            likes: ["Leo", "Jonas"],
          },
        ],
      },
    ],
  },
  undo: {
    id: "undo",
    comments: [
      {
        by: "Maya",
        text: "What happens if I undo after Jonas has changed the same thing?",
        replies: [
          {
            by: "Oliver",
            text: "You only undo your own changes, applied to the canvas as it is now, the way Figma does it. Deleted comments wait on the server for a day, and only whoever deleted one can bring it back.",
            replies: [{ by: "Jonas", text: "So nobody can “restore” a comment into someone else's name.", likes: ["Maya", "Oliver"] }],
          },
        ],
      },
    ],
  },
  database: {
    id: "database",
    comments: [
      {
        by: "Jonas",
        text: "Where's the database?",
        replies: [
          {
            by: "Oliver",
            text: "There isn't one. One Node process keeps everything in memory and saves each thread as a JSON file: written to a temporary file, then renamed, so a crash can't leave half a file.",
            likes: ["Jonas"],
            replies: [{ by: "Leo", text: "The catch is one server only. The decision says when that should change." }],
          },
        ],
      },
    ],
  },
  decisions: {
    id: "decisions",
    comments: [
      {
        by: "Priya",
        text: "Why write every decision down?",
        replies: [
          {
            by: "Oliver",
            text: "Each one says why, what it costs, and what would make me change it. When something needs another look, the reasons are still there.",
            likes: ["Priya", "Maya"],
          },
        ],
      },
    ],
  },
  robots: {
    id: "robots",
    comments: [
      {
        by: "Maya",
        text: "Who's 🤖 Ada?",
        replies: [
          {
            by: "Oliver",
            text: "A robot user: the app can add up to 50 pretend people to a canvas, who move, type and reply. The server runs them, and only while someone's watching.",
          },
        ],
      },
    ],
  },
  try: {
    id: "try",
    comments: [{ by: "Leo", text: "Best with two: open a canvas in two windows, or send the link to a friend, and comment together.", likes: ["Priya"] }],
  },
};

/** Counts a thread's comments, replies included. */
export function countComments(comments: Comment[]): number {
  return comments.reduce((n, c) => n + 1 + countComments(c.replies ?? []), 0);
}

/** Everyone who wrote in a thread, in order of first comment. */
export function authorsOf(comments: Comment[], into: Person[] = []): Person[] {
  for (const c of comments) {
    if (!into.includes(c.by)) into.push(c.by);
    authorsOf(c.replies ?? [], into);
  }
  return into;
}

/** The tour's stops, in order: the items to fit on screen, and a thread to open. */
export const TOUR: { title: string; items: string[]; thread?: string }[] = [
  { title: "Welcome", items: ["hero"], thread: "welcome" },
  { title: "See it live", items: ["demo"], thread: "live" },
  { title: "In numbers", items: ["figures"], thread: "robots" },
  { title: "Ask an assistant", items: ["feature-assistants"], thread: "assistant" },
  { title: "Comments pinned in place", items: ["feature-threads"], thread: "pins" },
  { title: "Together, live", items: ["feature-conversations"], thread: "presence" },
  { title: "Diagrams", items: ["feature-diagrams"], thread: "mermaid" },
  { title: "History and undo", items: ["feature-history"], thread: "undo" },
  { title: "How it's built", items: ["architecture"], thread: "database" },
  { title: "Decisions", items: ["decisions"], thread: "decisions" },
  { title: "Try it", items: ["try"], thread: "try" },
];
