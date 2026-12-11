import { lazy, memo, Suspense, useState } from "react";
import { ITEM_PLACEMENTS as at } from "../../shared/canvasItems.js";
import type { Rect } from "./camera.js";
import landscapeUrl from "./assets/landscape.svg";

const Model3D = lazy(() => import("./Model3D.js"));

export type CanvasItem = Rect & { id: string; label: string } & (
    | { kind: "model"; model: "knot" | "crystal"; color: string }
    | { kind: "note"; text: string }
    | { kind: "image"; src: string; alt: string }
    | { kind: "checklist" }
  );

/** Placeholder content. Positions and sizes are in src/shared/canvasItems.ts. */
export const ITEMS: CanvasItem[] = [
  { ...at.knot, kind: "model", model: "knot", color: "#5b7cfa", label: "3D model · Torus knot" },
  {
    ...at.note,
    kind: "note",
    label: "Sticky note",
    text: "Welcome to the canvas.\n\nClick anywhere to comment. Drag to pan. Pinch, or hold ⌘/Ctrl and scroll, to zoom.",
  },
  { ...at.image, kind: "image", label: "Image", src: landscapeUrl, alt: "Illustrated mountains at sunset" },
  { ...at.checklist, kind: "checklist", label: "Component · Checklist" },
  { ...at.crystal, kind: "model", model: "crystal", color: "#f0708a", label: "3D model · Crystal" },
];

/** The item at a world point, if any; the topmost one wins. */
export function itemAt(x: number, y: number): CanvasItem | undefined {
  return [...ITEMS].reverse().find((i) => x >= i.x && x <= i.x + i.w && y >= i.y && y <= i.y + i.h);
}

/** All items, positioned in world space. Re-renders only when the settled zoom changes. */
export const ItemsLayer = memo(function ItemsLayer({ zoom }: { zoom: number }) {
  return (
    <>
      {ITEMS.map((item) => (
        <div
          key={item.id}
          className="absolute"
          style={{ left: item.x, top: item.y, width: item.w, height: item.h }}
        >
          <div className="absolute -top-6 left-0 truncate text-xs font-medium whitespace-nowrap text-muted">
            {item.label}
          </div>
          <ItemBody item={item} zoom={zoom} />
        </div>
      ))}
    </>
  );
});

const frame = "size-full overflow-hidden rounded-xl border border-line shadow-sm";

function ItemBody({ item, zoom }: { item: CanvasItem; zoom: number }) {
  switch (item.kind) {
    case "model":
      return (
        <div className={`${frame} bg-card`}>
          <Suspense fallback={<div data-loading className="grid size-full place-items-center text-sm text-muted">Loading 3D…</div>}>
            <Model3D kind={item.model} color={item.color} size={item.w} zoom={zoom} />
          </Suspense>
        </div>
      );
    case "note":
      return (
        <div className="size-full -rotate-1 rounded-md bg-[#ffe58a] p-5 text-[15px] leading-snug whitespace-pre-line text-[#4a3b00] shadow-md">
          {item.text}
        </div>
      );
    case "image":
      return <img className={`${frame} object-cover`} src={item.src} alt={item.alt} draggable={false} />;
    case "checklist":
      return <Checklist />;
  }
}

const TASKS = ["Pan and zoom", "Placeholder items", "Zoom indicator", "Pin comments to items"];

function Checklist() {
  const [done, setDone] = useState<boolean[]>([true, true, true, false]);
  const count = done.filter(Boolean).length;

  return (
    <div className={`${frame} flex flex-col gap-3 bg-card p-4`}>
      <div className="flex items-baseline justify-between">
        <h3 className="font-semibold">Canvas milestone</h3>
        <span className="text-xs text-muted" aria-hidden="true">
          {count}/{TASKS.length}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label="Canvas milestone progress"
        aria-valuemin={0}
        aria-valuemax={TASKS.length}
        aria-valuenow={count}
        aria-valuetext={`${count} of ${TASKS.length} done`}
        className="h-1.5 overflow-hidden rounded-full bg-line"
      >
        <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${(count / TASKS.length) * 100}%` }} />
      </div>
      <ul className="flex flex-col gap-2 text-sm">
        {TASKS.map((task, i) => (
          <li key={task}>
            <label className="flex cursor-pointer items-center gap-2" data-no-pan>
              <input
                type="checkbox"
                className="size-4 accent-accent"
                checked={done[i]}
                onChange={() => setDone((d) => d.map((v, j) => (j === i ? !v : v)))}
              />
              <span className={done[i] ? "text-muted line-through" : ""}>{task}</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
