import type { CanvasTemplate } from "../shared/protocol.js";

/**
 * What robot users say when they reply to a thread: a few lines that fit each kind of canvas,
 * and some that fit anywhere. Short, like real replies, and never claiming to have done anything.
 */
const ANYWHERE = [
  "Agreed, this makes sense to me.",
  "Good point. Can we pick this up in the next review?",
  "I had the same thought when I first looked at it.",
  "Could you say a bit more about what you mean here?",
  "+1 from me.",
  "Not sure about this one yet. Let me look again later.",
  "Nice catch!",
  "I think we're close. One more pass and it's done.",
  "Is anyone else seeing this too?",
  "That works for me, as long as it doesn't hold anything else up.",
] as const;

const BY_TEMPLATE: Record<CanvasTemplate, readonly string[]> = {
  blank: ["Shall we add something to the canvas to anchor this?", "Maybe sketch this out first, then comment on it?"],
  demo: [
    "The torus knot looks great at this zoom.",
    "Should the sticky note mention keyboard shortcuts too?",
    "The sunset image could be a little brighter.",
    "Let's tick off the last checklist item once pins work.",
    "The crystal's pink stands out nicely against the grid.",
  ],
  shapes: [
    "The glossy finish works better on the sphere than on the cube.",
    "I prefer the matte cone. It reads more clearly.",
    "The torus green is my favourite of the set.",
    "Could we try the octahedron in blue as well?",
    "The cylinder looks a bit dark from here.",
  ],
  planets: [
    "Saturn's rings look great.",
    "Mars should be a bit redder, I think.",
    "Earth's size next to Mars feels about right.",
    "Should we add the Moon next to Earth?",
    "The sun's glow is a lovely touch.",
  ],
  ceramics: [
    "The tall vase in this glaze is my pick.",
    "The round vase might need a wider base to stand steady.",
    "The blue-grey bowl would sell well.",
    "Do the proportions still work at a smaller size?",
    "Let's check these all fit the packaging before sign-off.",
  ],
  workshop: [
    "This one gets my vote.",
    "Could we merge this with the idea next to it?",
    "Worth doing, but probably not this quarter.",
    "Do we have any data on how often this comes up?",
    "I'd put this in the top picks.",
    "This feels like a quick win.",
  ],
};

/** The lines robots may use on a kind of canvas: its own, then the general ones. */
export function robotLines(template: CanvasTemplate): readonly string[] {
  return [...BY_TEMPLATE[template], ...ANYWHERE];
}
