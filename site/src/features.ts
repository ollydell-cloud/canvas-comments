/**
 * What the app does, for the Features page and the landing canvas: the main features, each with a
 * screenshot (scripts/site-images.mjs) and its user guide page, and the smaller ones in a line or
 * two. Plain words, with the app's own labels in bold (as the user guide writes them).
 */
import { decision } from "./facts";
import { DOCS } from "./links";

export type Feature = {
  id: string;
  title: string;
  /** One or two sentences. */
  summary: string;
  /** What you can do, one line each; **bold** marks the app's labels. */
  points: string[];
  /** The screenshot's name in src/assets/shots/, and what it shows. */
  shot: string;
  alt: string;
  guide: string;
};

const guide = (page: string) => `${DOCS}user-guide/${page}`;

export const FEATURES: Feature[] = [
  {
    id: "assistants",
    title: "Ask an assistant in a comment",
    summary:
      "Pin a comment to something, mention **@Claude** and say what you want. It changes the canvas while everyone watches, then replies with what it did.",
    points: [
      "**@ChatGPT**, **@Gemini** and **@OpenRouter** too: sign in, and add your own API key",
      "**@Ollama**, for a model the server runs itself, without a key",
      "It knows what the comment is about, and everyone sees what it's working on",
      "**Undo changes** in its reply takes back what it did",
      "It works for a named person, within the same locks and limits as they have",
    ],
    shot: "assistant",
    alt: "A poster that Claude has just made dark blue and yellow, beside the comment that asked for it and Claude's reply",
    guide: `${guide("ai-assistant-widget/")}#ask-in-a-comment`,
  },
  {
    id: "canvas",
    title: "An infinite canvas",
    summary: "Pan and zoom over notes, checklists, videos, images and live 3D models from a library of 42, from 10% to 6,400%.",
    points: [
      "Drag or scroll to move around; pinch, or hold ⌘/Ctrl and scroll, to zoom at the pointer",
      "Mouse, trackpad, touch screen or keyboard, with Safari's own pinch",
      "A **Map** at the bottom left for large canvases, and **Fit** to see everything",
    ],
    shot: "canvas",
    alt: "The canvas zoomed in on two 3D vases, with Jonas's and Leo's pointers",
    guide: guide("canvas/"),
  },
  {
    id: "threads",
    title: "Comments pinned in place",
    summary: "Click any spot to start a conversation. The pin remembers the item under it and how far you'd zoomed in.",
    points: [
      "Read threads in the **Panel**, or **Pinned** beside their pin",
      "**Show on canvas** goes back to where and how the comment was made",
      "Whoever started a thread, or owns the canvas, can drag its pin somewhere else",
    ],
    shot: "threads",
    alt: "A conversation open beside its pin on a bowl, with replies from Maya, Jonas and Priya",
    guide: guide("adding-comments/"),
  },
  {
    id: "conversations",
    title: "Conversations, live",
    summary: "Replies, likes, edits and deletes reach everyone on the canvas as they happen, with who's typing.",
    points: [
      "Reply to any comment; replies nest without limit",
      "**Resolve** a thread, **Reopen** it, or **Resolve all** at once",
      "Everyone's pointer, name and colour, and who's online on each canvas",
    ],
    shot: "together",
    alt: "The comments panel with Jonas typing a reply, and his pointer by the bowl",
    guide: guide("conversations/"),
  },
  {
    id: "design",
    title: "Draw and lay out",
    summary: "Shapes, text, frames and a pen, for a poster, a screen or a quick sketch, next to the comments about it.",
    points: [
      "Frames can keep what's in them in rows and columns",
      "**Components**: change the original, and its linked copies follow",
      "**Named colours**: change one, and everything that uses it changes",
      "Add a web page by its address, or an SVG file, as items you can edit",
      "Download a frame as a picture or a web page",
    ],
    shot: "design",
    alt: "The poster's title selected, with its colour and options below, and the Layers panel listing what's in the poster",
    guide: guide("shapes-and-text/"),
  },
  {
    id: "notes",
    title: "Sticky notes",
    summary: "Add a note in one of six colours and type straight away. Everyone sees it change as you write.",
    points: [
      "Drag notes around; comments pinned to a note move with it",
      "Copy and paste notes, and choose which is on top",
      "Press **N** for the note tool",
      "**Checklists** too (**L**): each line you write is a box to tick, and everyone sees the ticks",
      "**Videos** (**Y**): paste a YouTube, Vimeo, Loom or Google Drive link, or a video file's, and watch it on the canvas",
      "**Pictures** (**I**): choose image files, paste a screenshot or drop files on the canvas; and a background picture behind it all, from eight landscapes and skies or one of your own",
      "And a **highlighter** (**H**): see-through lines in six colours and four sizes, drawn over anything, and an **eraser** (**E**) to rub out part of a line",
    ],
    shot: "notes-diagrams",
    alt: "Two sticky notes beside a flowchart on the canvas",
    guide: guide("sticky-notes/"),
  },
  {
    id: "diagrams",
    title: "Diagrams in Mermaid",
    summary: "Flowcharts, sequence diagrams, mind maps and more, written as text with a live preview.",
    points: [
      "Paste Mermaid text or drop a `.mmd` file to bring a diagram in, or **Download .mmd**",
      "**Start from a sample** for every kind of diagram",
      "Drawn to match light and dark",
    ],
    shot: "diagram-editor",
    alt: "The diagram editor: Mermaid text on the left, the flowchart it draws on the right",
    guide: guide("diagrams/"),
  },
  {
    id: "history",
    title: "History and people",
    summary: "Every change to a canvas, newest first, and everything one person has done, with links back to the thread.",
    points: [
      "**History** lists threads, replies, edits, moves and resolves, notes and diagrams, renames and locks",
      "Select a person to see what they did: on this canvas, or on every canvas from the dashboard",
    ],
    shot: "history",
    alt: "The History panel: who added notes, diagrams, threads and replies, newest first",
    guide: `${guide("canvases/")}#see-a-canvass-history`,
  },
  {
    id: "playback",
    title: "Playback",
    summary: "Step through the comments in the order they were written, with the canvas moving to each one.",
    points: ["**Play comments** shows one comment every 3 seconds", "Pause, or go back and forward one comment at a time"],
    shot: "playback",
    alt: "Playback: a reply highlighted in the panel, and the playback controls showing 2 of 8",
    guide: guide("playback/"),
  },
  {
    id: "canvases",
    title: "Many canvases",
    summary: "A dashboard of every canvas, with thumbnails, who's online and when it was last active.",
    points: [
      "Start from a canvas type, or a blank canvas",
      "Rename or copy any canvas; owners can lock or delete theirs",
      "**Download as a file**, and **Open a file…** to make a canvas from one",
      "Links preview in Slack and elsewhere, and any site can embed a canvas",
    ],
    shot: "dashboard",
    alt: "The dashboard: canvas types to start from, and five canvases with thumbnails and owners",
    guide: guide("canvases/"),
  },
  {
    id: "keyboard",
    title: "Keyboard and screen readers",
    summary: "Every action works without a mouse. Press **?** for the shortcuts.",
    points: [
      "**C** adds a comment at the centre of the view; **V**, **N** and **D** pick the tools",
      "Focus moves into a thread when it opens, and back when it closes",
      "Light and dark themes, and less motion for people who ask for it",
    ],
    shot: "shortcuts",
    alt: "The Keyboard shortcuts dialog",
    guide: guide("shortcuts/"),
  },
];

/** Smaller features: a title and a line or two each. */
export const MORE: { title: string; text: string; href?: string }[] = [
  {
    title: "Undo and redo",
    text: "Undo your own changes, even deletes, without touching anyone else's, after Figma's multiplayer model.",
    href: decision(49).href,
  },
  { title: "Robot users", text: "Up to 50 pretend people per canvas, who move, type and reply: handy for demos.", href: guide("canvases/#robot-users") },
  { title: "Sign in, or just type a name", text: "Continue with Google or GitHub to keep your name yours, or type one and start." },
  { title: "Stays connected", text: "After sleep, a background tab or lost network, the page reconnects and catches up by itself." },
  { title: "Always current", text: "When a new version is deployed, open pages offer to reload, without losing what you're typing." },
  {
    title: "A documented API",
    text: "The realtime API is described in AsyncAPI 3.0, and can be browsed in AsyncAPI Studio.",
    href: `${DOCS}technical/asyncapi/`,
  },
  {
    title: "Connect your own assistant",
    text: "Claude Code, Cursor or another assistant can read a canvas over MCP and, with your access token, comment on it and change it. You can also mention it in a comment.",
    href: guide("ai-assistants/"),
  },
];

/** Turns **bold** into <strong> and `code` into <code>, escaping everything else. */
export function inline(text: string): string {
  const escaped = text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return escaped
    .replace(/\*\*(.+?)\*\*/g, '<strong class="font-medium text-fg">$1</strong>')
    .replace(/`(.+?)`/g, '<code class="rounded bg-bg px-0.5 text-[0.9em]">$1</code>');
}
