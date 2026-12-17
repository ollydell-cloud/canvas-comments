// Checklists: how tall one is (its height follows its tasks), and the checklists each kind of
// canvas starts with. Shared: the client draws and fingerprints them, the server adds the
// starting ones to new canvases (seedChecklists() in src/server/checklists.ts).

import { ITEM_PLACEMENTS, TEMPLATE_PLACEMENTS, WORKSHOP_ACTIONS, WORKSHOP_THEMES } from "./canvasItems.js";
import type { CanvasTemplate } from "./protocol.js";

/**
 * A checklist's layout, in world units. Checklists.tsx draws to these numbers, so a checklist's
 * height is known without measuring it: for the map, "fit", the thumbnail and comment pins.
 */
export const CHECKLIST_LAYOUT = {
  /** Inside the border, all round. */
  padding: 16,
  /** The title's line. */
  title: 24,
  /** Between the title, the progress bar and the tasks. */
  gap: 12,
  progress: 6,
  /** One line of a task's text; a task shows up to `maxLines`. */
  line: 20,
  maxLines: 3,
  /** Between tasks. */
  taskGap: 8,
  /** The checkbox and the space after it, before the text. */
  box: 24,
  /** Roughly how wide a character of a task's text is: to tell how many lines it takes. */
  charWidth: 7.2,
} as const;

/** How many lines a task's text takes in a checklist `w` wide: 1 to CHECKLIST_LAYOUT.maxLines (more is cut short). */
export function taskLines(text: string, w: number): number {
  const { padding, box, charWidth, maxLines } = CHECKLIST_LAYOUT;
  const perLine = Math.max(8, Math.floor((w - padding * 2 - box) / charWidth));
  return Math.min(maxLines, Math.max(1, Math.ceil(text.length / perLine)));
}

/** A checklist's height: its title, progress bar and tasks (one line saying there are none, for an empty one). */
export function checklistHeight(checklist: { w: number; tasks: readonly { text: string }[] }): number {
  const { padding, title, gap, progress, line, taskGap } = CHECKLIST_LAYOUT;
  const tasks = checklist.tasks.length
    ? checklist.tasks.reduce((sum, t) => sum + taskLines(t.text, checklist.w) * line, 0) + (checklist.tasks.length - 1) * taskGap
    : line;
  return padding + title + gap + progress + gap + tasks + padding;
}

/** A checklist a kind of canvas starts with. `id` is its placement's, so comments pinned to the old fixed checklist stay on it. */
export interface StartingChecklist {
  id: string;
  x: number;
  y: number;
  w: number;
  title: string;
  tasks: { text: string; done: boolean }[];
}

const at = (place: { id: string; x: number; y: number; w: number }, title: string, tasks: [string, boolean][]): StartingChecklist => ({
  id: place.id,
  x: place.x,
  y: place.y,
  w: place.w,
  title,
  tasks: tasks.map(([text, done]) => ({ text, done })),
});

const workshop = (): StartingChecklist[] =>
  WORKSHOP_THEMES.map((theme, t) =>
    at(
      TEMPLATE_PLACEMENTS.workshop[`theme-${t + 1}-picks`]!,
      `${theme.name}: top picks`,
      [0, 7, 14, 21].map((i, k) => [`${WORKSHOP_ACTIONS[i % WORKSHOP_ACTIONS.length]} ${theme.subjects[Math.floor(i / WORKSHOP_ACTIONS.length)]}`, k < t % 4]),
    ),
  );

/** The checklists each kind of canvas starts with, as editable checklists. */
export const STARTING_CHECKLISTS: Record<CanvasTemplate, StartingChecklist[]> = {
  blank: [],
  demo: [
    at(ITEM_PLACEMENTS.checklist, "Canvas milestone", [
      ["Pan and zoom", true],
      ["Placeholder items", true],
      ["Zoom indicator", true],
      ["Pin comments to items", false],
    ]),
  ],
  shapes: [],
  planets: [
    at(TEMPLATE_PLACEMENTS.planets.facts, "Facts to check", [
      ["Distances from the Sun", true],
      ["Number of moons", false],
      ["Length of a day", false],
      ["What the rings are made of", false],
    ]),
  ],
  ceramics: [
    at(TEMPLATE_PLACEMENTS.ceramics["sign-off"], "Before sign-off", [
      ["Proportions", true],
      ["Glaze colours", false],
      ["Stands steady", false],
      ["Fits the packaging", false],
    ]),
  ],
  workshop: workshop(),
};
