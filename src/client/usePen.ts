import { useCallback, useMemo, useRef, useState } from "react";
import { snapPoint } from "./canvas/world.js";
import { fewestPoints, type PathFields } from "../shared/path.js";
import type { Shape } from "../shared/protocol.js";
import type { Tool } from "./canvas/Notes.js";
import type { DrawHandler } from "./canvas/InfiniteCanvas.js";
import type { PenPreviewHandle } from "./canvas/Pen.js";
import { type Drawn, NOTHING_DRAWN, penTarget, redrawn, withoutLast, withPoint } from "./canvas/pen.js";

/** How near the first or last point a press with the Pen tool ends the shape, in screen pixels: more for a finger. */
const PEN_REACH = 10;
const PEN_REACH_TOUCH = 22;
/** How far a press with the Pen is dragged, in screen pixels, before it curves the line: a click or tap often moves a little. */
const PEN_SLOP = 4;
const PEN_SLOP_TOUCH = 12;

interface Options {
  /** Points go on the grid. */
  snap: boolean;
  createShape: (fields: { shapeType: "path"; closed: boolean } & PathFields) => Promise<Shape> | null;
  chooseTool: (tool: Tool) => void;
  /** The shape or line drawn is on the canvas, and to be selected. */
  onAdded: (id: string) => void;
}

/** The Pen tool: what's drawn with it so far, a point at a time, and adding that as a shape or a line. The rules are in canvas/pen.ts. */
export function usePen({ snap, createShape, chooseTool, onAdded }: Options) {
  /** What's drawn so far. The ref is what the handlers read; the state draws it. */
  const [drawn, setDrawn] = useState<Drawn>(NOTHING_DRAWN);
  const path = useRef<Drawn>(NOTHING_DRAWN);
  const setPath = useCallback((next: Drawn) => {
    path.current = next;
    setDrawn(next);
  }, []);
  const preview = useRef<PenPreviewHandle>(null);
  /** Adds what's drawn as a shape, or a line if it isn't closed, and selects it if `select`. Kept if it can't be added. */
  const add = useCallback(
    (closed: boolean, select: boolean) => {
      const drawn = path.current;
      if (drawn.points.length / 2 < fewestPoints(closed)) return;
      const created = createShape({ shapeType: "path", ...redrawn({ closed, rotation: 0 }, drawn), closed });
      if (!created) return;
      setPath(NOTHING_DRAWN);
      if (select) chooseTool("select");
      created.then(
        (shape) => select && onAdded(shape.id),
        () => path.current.points.length === 0 && setPath(drawn),
      );
    },
    [createShape, chooseTool, setPath, onAdded],
  );
  /** Ends the line where it is, when another tool is chosen. */
  const leave = useCallback(() => {
    add(false, false);
    if (path.current.points.length === 2) setPath(NOTHING_DRAWN); // one point is nothing yet
  }, [add, setPath]);
  const handler = useMemo<DrawHandler>(() => {
    type At = { x: number; y: number };
    /** The press under way: where it is, what it does, how near counts, and how far it was dragged, to curve the line there. */
    let press: { at: At; does: ReturnType<typeof penTarget>; slop: number; pull: At | null } | null = null;
    const aim = (at: At | null, reach: number) => {
      const does = at ? penTarget(path.current.points, at, reach) : "add";
      preview.current?.aim(at && snapPoint(at.x, at.y, snap), does);
      return does;
    };
    return {
      start(at, zoom, touch) {
        // The press doesn't move the focus by itself: Enter is for the line, not the tool's button.
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        press = {
          at: snapPoint(at.x, at.y, snap),
          does: aim(at, (touch ? PEN_REACH_TOUCH : PEN_REACH) / zoom),
          slop: (touch ? PEN_SLOP_TOUCH : PEN_SLOP) / zoom,
          pull: null,
        };
      },
      move(at) {
        if (press?.does !== "add") return;
        const pull = { x: at.x - press.at.x, y: at.y - press.at.y };
        press.pull = Math.hypot(pull.x, pull.y) > press.slop ? pull : null;
        preview.current?.aim(press.at, "add", press.pull);
      },
      end(cancel) {
        const p = press;
        press = null;
        if (!p) return;
        preview.current?.aim(null, "add");
        if (cancel) return;
        if (p.does === "add") setPath(withPoint(path.current, p.at, p.pull));
        else add(p.does === "close", true);
      },
      hover: (at, zoom) => void aim(at, PEN_REACH / zoom),
    };
  }, [snap, add, setPath, preview]);

  return {
    drawn,
    /** How many points are drawn. */
    points: drawn.points.length / 2,
    handler,
    /** For PenPreview, which shows the line, and where the next point would go. */
    preview,
    /** Takes back the last point. */
    back: () => setPath(withoutLast(path.current)),
    clear: () => setPath(NOTHING_DRAWN),
    /** Ends the line, or closes it into a shape, and selects it. */
    finish: (closed: boolean) => add(closed, true),
    leave,
  };
}
