import { useCallback, useEffect, useMemo, useRef } from "react";
import { componentsOn, linkedParts, widthRefusal } from "../shared/components.js";
import type { Framed, Shift } from "../shared/frames.js";
import type { AddedItem, Shape } from "../shared/protocol.js";
import type { ComponentOptions } from "./ComponentButtons.js";
import type { Undo } from "./useUndo.js";

/** Moving a linked copy by an item in it: stable, so the items in one aren't drawn again when others change. */
export interface CopyMoves {
  /** The frame's items, which move with it. */
  holds: (copyId: string) => readonly string[];
  move: (copyId: string, x: number, y: number) => Promise<unknown> | null;
}

/** A component in the layers panel's list. */
export interface ComponentEntry {
  id: string;
  name: string;
  /** How many linked copies it has. */
  copies: number;
}

/** What's linked to what on a canvas. */
export interface Links {
  /** The linked copies that follow a component here, by the ids of their items; their frames too. */
  parts: ReadonlyMap<string, Shape>;
  /** The components on the canvas, by id, with how many linked copies each has. */
  copies: ReadonlyMap<string, number>;
  /** The linked copies that can have a width of their own. */
  widths: ReadonlySet<string>;
  /** Moves with the items in linked copies replaced by the copies: they move as a whole. */
  whole: (shifts: ReadonlyMap<string, Shift>) => ReadonlyMap<string, Shift>;
}

interface Props {
  links: Links;
  shapes: readonly Shape[];
  /** What each frame holds. */
  contents: ReadonlyMap<string, readonly string[]>;
  framed: readonly Framed[];
  /** The selected item, and that as a shape if it's one. */
  selectedId: string | null;
  selected: Shape | null;
  /** Every item, by id. */
  items: () => ReadonlyMap<string, AddedItem>;
  changes: Undo;
  moveFrame: CopyMoves["move"];
  /** A free place beside a box, of the same size. */
  beside: (box: Shape) => { x: number; y: number };
  /** A free place in the middle of the view for something this size, or to the right of there. */
  inView: (box: Shape) => { x: number; y: number };
  /** Selects an item and shows it. */
  onShow: (id: string) => void;
}

const NONE: readonly string[] = [];
const quiet = (sent: Promise<unknown> | null) => void sent?.catch(() => {}); // a refusal is already shown as an error

/** Which linked copies follow which components here, for everything that moves or shows them. */
export function useLinks(shapes: readonly Shape[]): Links {
  const { copies, parts, widths } = useMemo(() => {
    const byId = new Map(shapes.map((s) => [s.id, s]));
    const following = shapes.filter((s) => s.copyOf !== null && byId.get(s.copyOf)?.component);
    const counted = new Map(shapes.flatMap((s) => (s.component ? [[s.id, 0] as [string, number]] : [])));
    for (const s of following) counted.set(s.copyOf!, counted.get(s.copyOf!)! + 1);
    const widths = new Set(following.flatMap((s) => (widthRefusal(byId.get(s.copyOf!)!) === null ? [s.id] : [])));
    return { copies: counted, parts: linkedParts(following), widths };
  }, [shapes]);

  const whole = useCallback(
    (shifts: ReadonlyMap<string, Shift>) => {
      const all = new Map(shifts);
      for (const [id, by] of shifts) {
        const copy = parts.get(id);
        if (!copy || copy.id === id) continue;
        all.delete(id);
        if (!all.has(copy.id)) all.set(copy.id, by);
      }
      return all;
    },
    [parts],
  );
  return { parts, copies, widths, whole };
}

/** Components and linked copies on the canvas page: moving a copy by what's in it, and what the options bar does with the selected one. */
export function useComponents({ links, shapes, contents, framed, selectedId, selected, items, changes, moveFrame, beside, inView, onShow }: Props): {
  moves: CopyMoves;
  /** What the selected shape's options offer; null for none. */
  options: ComponentOptions | null;
  /** The components, for the layers panel, by name. */
  list: ComponentEntry[];
  /** Adds a linked copy where the view is, or in the next free place to the right. */
  addHere: (id: string) => void;
} {
  const { parts, copies } = links;

  const latest = useRef({ contents, moveFrame });
  useEffect(() => {
    latest.current = { contents, moveFrame };
  }, [contents, moveFrame]);
  const moves = useMemo(
    (): CopyMoves => ({
      holds: (copyId) => latest.current.contents.get(copyId) ?? NONE,
      move: (copyId, x, y) => latest.current.moveFrame(copyId, x, y),
    }),
    [],
  );

  const options = ((): ComponentOptions | null => {
    if (selectedId === null) return null;
    const id = selectedId;
    const copy = parts.get(id);
    if (selected?.component)
      return {
        is: "component",
        copies: copies.get(id) ?? 0,
        onAddCopy: () => quiet(changes.addLinkedCopies([{ shapeId: id, ...beside(selected) }])?.then((added) => added[0] && onShow(added[0].item.id)) ?? null),
      };
    if (copy) {
      const own = Object.values(copy.parts!).filter((p) => p.own.length > 0 && (copy.id === id || p.id === id));
      return {
        is: copy.id === id ? "copy" : "part",
        hasOwn: own.length > 0,
        onReset: () => quiet(changes.resetCopy(copy.id, own.map((p) => ({ id: p.id, follow: p.own })))), // prettier-ignore
        onGoTo: () => {
          const of = Object.entries(copy.parts!).find(([, p]) => p.id === id)?.[0];
          onShow(of ?? copy.copyOf!);
        },
        onDetach: () => quiet(changes.detachCopy(copy.id)),
      };
    }
    if (selected?.type !== "frame") return null;
    if (selected.copyOf !== null) return { is: "left", onDetach: () => quiet(changes.detachCopy(id)) };
    return {
      is: "frame",
      onMake: () => {
        const all = new Map(items()).set(id, { kind: "shape", item: { ...selected, component: true } });
        const others = componentsOn(framed, all).contents.get(id)?.others ?? 0; // no component can be in it, so 3D models
        quiet(
          changes.makeComponent(id)?.then(() => {
            if (others > 0)
              changes.tell(`Copies get the ${others === 1 ? "3D model" : `${others} 3D models`} in it once ${others === 1 ? "it's" : "they're"} made.`);
          }) ?? null,
        );
      },
    };
  })();

  const list = useMemo(
    () =>
      shapes
        .filter((s) => s.component)
        .map((s) => ({ id: s.id, name: s.text.trim() || "Frame", copies: copies.get(s.id) ?? 0 }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [shapes, copies],
  );
  const addHere = (id: string) => {
    const component = shapes.find((s) => s.id === id);
    if (component) quiet(changes.addLinkedCopies([{ shapeId: id, ...inView(component) }])?.then((added) => added[0] && onShow(added[0].item.id)) ?? null);
  };

  return { moves, options, list, addHere };
}

/** What following changed, for the one whose change it was: "Added to 3 linked copies too." */
export function followedText({ copies, added, removed }: { copies: number; added: boolean; removed: boolean }): string {
  const them = copies === 1 ? "its linked copy" : `its ${copies} linked copies`;
  if (added && removed) return `Changed what's in ${them} too.`;
  return added ? `Added to ${them} too.` : `Taken out of ${them} too.`;
}
