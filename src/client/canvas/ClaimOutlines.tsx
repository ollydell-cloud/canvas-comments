import { memo } from "react";
import type { ItemClaim, WorldBox } from "../../shared/protocol.js";
import { textColorFor, useAvatarColor } from "../avatar.js";

/**
 * Items AI assistants are working on (`claims`), outlined in each one's colour, with its name on the
 * first of them. They follow the items' boxes. Only other assistants are held back, so nothing here
 * takes clicks, and it's decorative for screen readers, like the assistants' pointers.
 */
export function ClaimOutlines({ claims, boxes }: { claims: readonly ItemClaim[]; boxes: ReadonlyMap<string, WorldBox> }) {
  const named = new Set<string>();
  return (
    <div aria-hidden="true">
      {claims.map(({ itemId, by }) => {
        const box = boxes.get(itemId);
        if (!box) return null; // deleted meanwhile
        const first = !named.has(by);
        named.add(by);
        return <ClaimOutline key={itemId} by={by} named={first} x={box.x} y={box.y} w={box.w} h={box.h} />;
      })}
    </div>
  );
}

const ClaimOutline = memo(function ClaimOutline({ by, named, x, y, w, h }: WorldBox & { by: string; named: boolean }) {
  const color = useAvatarColor(by);
  return (
    <>
      <div
        className="pointer-events-none absolute top-0 left-0 z-30 rounded-xl"
        style={{
          translate: `${x - 6}px ${y - 6}px`,
          width: w + 12,
          height: h + 12,
          // A constant screen width, whatever the zoom.
          outline: `calc(2px / var(--zoom, 1)) dashed ${color}`,
        }}
      />
      {named && (
        <div
          className="pointer-events-none absolute top-0 left-0 z-30 size-0"
          style={{ translate: `${x - 6}px ${y - 6}px`, scale: "calc(1 / var(--zoom, 1))" }}
        >
          <span
            className="absolute bottom-1 left-0 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap shadow-sm"
            style={{ backgroundColor: color, color: textColorFor(color) }}
          >
            {by} is working on this
          </span>
        </div>
      )}
    </>
  );
});
