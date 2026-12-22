import { memo, use, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Checklist, LIMITS } from "../../shared/protocol.js";
import { CHECKLIST_LAYOUT, checklistHeight, taskLines } from "../../shared/checklist.js";
import type { ChecklistFields } from "../undo.js";
import type { CanvasItem } from "./items.js";
import type { Tool } from "./Notes.js";
import { WorldContext } from "./world.js";
import { useDragCursor } from "../dragCursor.js";

/** Checklists as items, for the map, the canvas's bounds, the thumbnail and pinning comments to them. */
export function checklistItems(checklists: readonly Checklist[]): CanvasItem[] {
  return checklists.map((c) => ({
    id: c.id,
    kind: "checklist",
    label: "Checklist",
    title: c.title,
    tasks: c.tasks.map((t) => ({ text: t.text, done: t.done })),
    x: c.x,
    y: c.y,
    w: c.w,
    h: checklistHeight(c),
  }));
}

/** "Launch: 2 of 5 done", for screen readers and History. */
export const checklistLabel = (c: Checklist) => `Checklist${c.title ? `: ${c.title}` : ""}, ${c.tasks.filter((t) => t.done).length} of ${c.tasks.length} done`;

/** A new task's id: unique within its checklist. */
export const newTaskId = () => (typeof crypto.randomUUID === "function" ? crypto.randomUUID().slice(0, 13) : Math.random().toString(36).slice(2, 14));

/** A press that moves less than this many screen pixels is a click, not a drag. */
const CLICK_SLOP = 4;
/** Typing is saved this long after the last key, and when the checklist is left. */
const SAVE_AFTER_MS = 700;
const CLAMP = ["line-clamp-1", "line-clamp-2", "line-clamp-3"] as const;

export interface ChecklistHandlers {
  /** Selects a checklist (null: none). */
  onSelect: (id: string | null) => void;
  onEdit: (id: string) => void;
  onStopEdit: (id: string) => void;
  /** Moves a checklist; resolves once the server has answered. */
  onMove: (id: string, x: number, y: number) => Promise<unknown> | null;
  /** Saves its title and tasks; `session` makes one editing session one undo step. */
  onWrite: (id: string, fields: Pick<ChecklistFields, "title" | "tasks">, session: string) => void;
  onTick: (id: string, taskId: string, done: boolean) => void;
  /** A click on a checklist with the comment tool: comment on it there. */
  onComment: (at: { x: number; y: number; zoom: number }) => void;
}

interface LayerProps extends ChecklistHandlers {
  checklists: readonly Checklist[];
  tool: Tool;
  selectedId: string | null;
  editing: { checklistId: string; session: string } | null;
  /** Locked by someone else, or not connected: checklists can't be changed. */
  readOnly: boolean;
  /** Items locked in the layers panel: not changed here, and clicks go through them. */
  lockedIds: ReadonlySet<string>;
  /** Each item's place in the stack (layerRanks()), its z-index. */
  layers: ReadonlyMap<string, number>;
}

/** The canvas's checklists, in world space, stacked with the notes, diagrams, widgets and models by `layers`. */
export function ChecklistsLayer({ checklists, selectedId, editing, layers, lockedIds, ...rest }: LayerProps) {
  return (
    <>
      {checklists.map((c) => (
        <ChecklistView
          key={c.id}
          checklist={c}
          selected={c.id === selectedId}
          session={editing?.checklistId === c.id ? editing.session : null}
          layer={layers.get(c.id) ?? 0}
          {...rest}
          readOnly={rest.readOnly || lockedIds.has(c.id)}
          locked={lockedIds.has(c.id)}
        />
      ))}
    </>
  );
}

interface ViewProps extends ChecklistHandlers {
  checklist: Checklist;
  layer: number;
  selected: boolean;
  /** Set while it's being edited. */
  session: string | null;
  tool: Tool;
  readOnly: boolean;
  locked: boolean;
}

const ChecklistView = memo(function ChecklistView({
  checklist,
  layer,
  selected,
  session,
  tool,
  readOnly,
  locked,
  onSelect,
  onEdit,
  onStopEdit,
  onMove,
  onWrite,
  onTick,
  onComment,
}: ViewProps) {
  const world = use(WorldContext);
  /** Where it's shown while it's dragged, and until the server has the move. */
  const [dragAt, setDragAt] = useState<{ x: number; y: number } | null>(null);
  const press = useRef<{ start: { x: number; y: number }; grab: { x: number; y: number }; at: { x: number; y: number } | null } | null>(null);
  /** Ticks shown before the server has them: only while the checklist is as it was when they were made. */
  const [ticks, setTicks] = useState<{ at: string; done: Record<string, boolean> }>({ at: "", done: {} });
  const editing = session !== null;
  const dragCursor = useDragCursor();
  const x = dragAt?.x ?? checklist.x;
  const y = dragAt?.y ?? checklist.y;
  const doneOf = (taskId: string, done: boolean) => (ticks.at === checklist.updatedAt ? (ticks.done[taskId] ?? done) : done);
  const tick = (taskId: string, done: boolean) => {
    setTicks((t) => ({ at: checklist.updatedAt, done: { ...(t.at === checklist.updatedAt ? t.done : {}), [taskId]: done } }));
    onTick(checklist.id, taskId, done);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (editing || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const grab = world.toWorld(e.clientX, e.clientY);
    press.current = { start: { x: e.clientX, y: e.clientY }, grab: { x: grab.x - checklist.x, y: grab.y - checklist.y }, at: null };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (!p || readOnly) return;
    if (!p.at && Math.hypot(e.clientX - p.start.x, e.clientY - p.start.y) <= CLICK_SLOP) return;
    if (!p.at) dragCursor("grabbing");
    const at = world.toWorld(e.clientX, e.clientY);
    p.at = world.place(at.x - p.grab.x, at.y - p.grab.y);
    setDragAt(p.at);
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    dragCursor(null);
    if (p.at) {
      const sent = onMove(checklist.id, p.at.x, p.at.y);
      if (!sent) return setDragAt(null);
      void sent.finally(() => setDragAt(null)); // by then it has its new place (or kept its old one)
      onSelect(checklist.id);
      return;
    }
    if (e.type !== "pointerup") return;
    if (tool === "comment") {
      const at = world.toWorld(e.clientX, e.clientY);
      onComment({ ...at, zoom: world.zoom() });
    } else {
      onSelect(checklist.id);
    }
  };

  const done = checklist.tasks.filter((t) => doneOf(t.id, t.done)).length;
  const total = checklist.tasks.length;
  const { padding, line } = CHECKLIST_LAYOUT;
  return (
    <div
      data-no-pan
      data-checklist={checklist.id}
      data-locked={locked || undefined}
      role="group"
      aria-label={checklistLabel(checklist)}
      tabIndex={editing ? -1 : 0}
      className={`absolute top-0 left-0 flex touch-none flex-col rounded-xl border border-line bg-card text-fg shadow-sm outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent ${
        selected || editing ? "ring-2 ring-accent" : ""
      } ${dragAt ? "shadow-xl" : ""} ${editing || readOnly ? "cursor-default" : tool === "comment" ? "cursor-crosshair" : "cursor-grab"}`}
      style={{
        width: checklist.w,
        ...(editing ? { minHeight: checklistHeight(checklist) } : { height: checklistHeight(checklist) }),
        padding: padding - 1, // inside the 1px border: CHECKLIST_LAYOUT's padding is from the outside
        transform: `translate(${x}px, ${y}px)`,
        zIndex: layer,
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={(e) => !readOnly && !(e.target as Element).closest("input") && onEdit(checklist.id)}
      // Keyboard: Tab selects a checklist (Enter then edits it, Delete deletes it).
      onFocus={(e) => e.target === e.currentTarget && e.currentTarget.matches(":focus-visible") && onSelect(checklist.id)}
    >
      {editing ? (
        <ChecklistEditor
          key={session}
          checklist={checklist}
          session={session}
          done={doneOf}
          onTick={tick}
          onWrite={onWrite}
          onStopEdit={onStopEdit}
          progress={<Progress title={checklist.title} done={done} total={total} />}
        />
      ) : (
        <>
          <div className="flex h-6 items-center justify-between gap-2">
            <h3 className={`truncate font-semibold ${checklist.title ? "" : "text-muted"}`}>{checklist.title || "Untitled"}</h3>
            <span className="shrink-0 text-xs text-muted tabular-nums" aria-hidden="true">
              {done}/{total}
            </span>
          </div>
          <Progress title={checklist.title} done={done} total={total} />
          <ul className="mt-3 flex flex-col gap-2 text-sm leading-5">
            {total === 0 && <li className="text-muted">{readOnly ? "No tasks" : "No tasks yet: double-click to add some"}</li>}
            {checklist.tasks.map((task) => {
              const lines = taskLines(task.text, checklist.w);
              const isDone = doneOf(task.id, task.done);
              return (
                <li key={task.id} className="flex gap-2" style={{ height: lines * line }}>
                  <input
                    type="checkbox"
                    aria-label={task.text || "Empty task"}
                    className={`mt-0.5 size-4 shrink-0 accent-accent ${tool === "comment" ? "pointer-events-none" : "cursor-pointer"}`}
                    checked={isDone}
                    disabled={readOnly}
                    // A press on a box ticks it: it doesn't start dragging or selecting the checklist.
                    onPointerDown={(e) => tool !== "comment" && e.stopPropagation()}
                    onChange={() => tick(task.id, !isDone)}
                  />
                  <span className={`min-w-0 break-words ${CLAMP[lines - 1]} ${isDone ? "text-muted line-through" : ""}`} title={task.text}>
                    {task.text || <span className="text-muted">Empty task</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
});

function Progress({ title, done, total }: { title: string; done: number; total: number }) {
  return (
    <div
      role="progressbar"
      aria-label={`${title || "Checklist"} progress`}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={done}
      aria-valuetext={`${done} of ${total} done`}
      className="mt-3 h-1.5 shrink-0 overflow-hidden rounded-full bg-line"
    >
      <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
    </div>
  );
}

interface Draft {
  title: string;
  tasks: { id: string; text: string }[];
}

/**
 * Editing a checklist in place: its title, then one line per task. Enter adds a task after the
 * one you're in (so writing five lines makes five tasks), Backspace in an empty task removes it,
 * pasting several lines adds a task for each, and the arrow keys move between them. Typing is
 * saved as you go; leaving it (Escape, or clicking elsewhere) saves and drops empty tasks.
 */
function ChecklistEditor({
  checklist,
  session,
  done,
  onTick,
  onWrite,
  onStopEdit,
  progress,
}: {
  checklist: Checklist;
  session: string;
  done: (taskId: string, done: boolean) => boolean;
  onTick: (taskId: string, done: boolean) => void;
  onWrite: ChecklistHandlers["onWrite"];
  onStopEdit: (id: string) => void;
  progress: React.ReactNode;
}) {
  const [draft, setDraft] = useState<Draft>(() => ({ title: checklist.title, tasks: checklist.tasks.map(({ id, text }) => ({ id, text })) }));
  const root = useRef<HTMLDivElement>(null);
  const inputs = useRef(new Map<string, HTMLInputElement>());
  /** Where the caret goes after the next render: an input ("title" or a task id) and a place in it. */
  const focusNext = useRef<{ id: string; at: number | "end" | "all" } | null>(
    checklist.tasks.length === 0 ? { id: "title", at: "all" } : { id: "title", at: "end" },
  );
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saved = useRef(JSON.stringify(draft));
  const latest = useRef({ draft, checklist });
  useEffect(() => {
    latest.current = { draft, checklist };
  });

  /** Sends the draft if it changed; `final` drops empty tasks (on leaving). */
  const flush = useRef((final: boolean) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const { draft: d, checklist: c } = latest.current;
    const kept = final ? { ...d, tasks: d.tasks.filter((t) => t.text.trim() !== "") } : d;
    const json = JSON.stringify(kept);
    if (json === saved.current) return;
    saved.current = json;
    const doneNow = new Map(c.tasks.map((t) => [t.id, t.done]));
    onWrite(c.id, { title: kept.title, tasks: kept.tasks.map((t) => ({ ...t, done: doneNow.get(t.id) ?? false })) }, session);
  });
  useEffect(() => {
    const save = flush.current;
    return () => save(true); // leaving with unsaved typing: save it
  }, []);

  useLayoutEffect(() => {
    const want = focusNext.current;
    if (!want) return;
    focusNext.current = null;
    const input = want.id === "title" ? inputs.current.get("title") : inputs.current.get(want.id);
    if (!input) return;
    input.focus({ preventScroll: true });
    if (want.at === "all") input.select();
    else {
      const at = want.at === "end" ? input.value.length : want.at;
      input.setSelectionRange(at, at);
    }
  });

  const change = (next: Draft) => {
    setDraft(next);
    latest.current = { ...latest.current, draft: next };
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => flush.current(false), SAVE_AFTER_MS);
  };
  const setTask = (i: number, text: string) => change({ ...draft, tasks: draft.tasks.map((t, j) => (j === i ? { ...t, text } : t)) });
  /** New tasks with these texts after task `i` (-1: at the top); the caret goes to the last, at `caret`. */
  const insertAfter = (i: number, texts: string[], caret: number | "end" = 0) => {
    const room = LIMITS.checklistTasksMax - draft.tasks.length;
    const added = texts.slice(0, room).map((text) => ({ id: newTaskId(), text: text.slice(0, LIMITS.checklistTaskMax) }));
    if (added.length === 0) return;
    change({ ...draft, tasks: [...draft.tasks.slice(0, i + 1), ...added, ...draft.tasks.slice(i + 1)] });
    focusNext.current = { id: added.at(-1)!.id, at: caret };
  };
  const remove = (i: number) => {
    change({ ...draft, tasks: draft.tasks.filter((_, j) => j !== i) });
    const before = draft.tasks[i - 1];
    focusNext.current = before ? { id: before.id, at: "end" } : { id: "title", at: "end" };
  };
  const move = (i: number, by: -1 | 1) => {
    const to = i + by;
    if (to < 0) focusNext.current = { id: "title", at: "end" };
    else if (to < draft.tasks.length) focusNext.current = { id: draft.tasks[to]!.id, at: "end" };
    setDraft({ ...draft }); // re-render, to move the caret
  };
  const finish = () => {
    flush.current(true);
    onStopEdit(checklist.id);
  };

  const onTaskKey = (e: React.KeyboardEvent<HTMLInputElement>, i: number) => {
    const input = e.currentTarget;
    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      // Splits the task at the caret: what's after it becomes the new task.
      const at = input.selectionStart ?? input.value.length;
      const rest = input.value.slice(at);
      const tasks = draft.tasks.map((t, j) => (j === i ? { ...t, text: input.value.slice(0, at) } : t));
      const room = LIMITS.checklistTasksMax - tasks.length;
      if (room <= 0) return;
      const added = { id: newTaskId(), text: rest };
      change({ ...draft, tasks: [...tasks.slice(0, i + 1), added, ...tasks.slice(i + 1)] });
      focusNext.current = { id: added.id, at: 0 };
    } else if (e.key === "Backspace" && input.value === "") {
      e.preventDefault();
      remove(i);
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      move(i, e.key === "ArrowUp" ? -1 : 1);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      finish();
    }
  };
  const onTaskPaste = (e: React.ClipboardEvent<HTMLInputElement>, i: number) => {
    const lines = e.clipboardData
      .getData("text/plain")
      .split(/\r?\n/)
      .map((l) => l.replace(/^\s*(?:[-*•]\s+|\[[ xX]?\]\s*|\d+[.)]\s+)/, "").trimEnd()) // list markers and [ ] boxes go
      .filter((l, k, all) => l !== "" || (k > 0 && k < all.length - 1));
    if (lines.length < 2) return; // one line: pasted as usual
    e.preventDefault();
    const input = e.currentTarget;
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    const after = input.value.slice(end);
    const first = input.value.slice(0, start) + lines[0];
    const tasks = draft.tasks.map((t, j) => (j === i ? { ...t, text: first.slice(0, LIMITS.checklistTaskMax) } : t));
    const rest = lines.slice(1);
    rest[rest.length - 1] += after;
    const room = LIMITS.checklistTasksMax - tasks.length;
    const added = rest.slice(0, room).map((text) => ({ id: newTaskId(), text: text.slice(0, LIMITS.checklistTaskMax) }));
    change({ ...draft, tasks: [...tasks.slice(0, i + 1), ...added, ...tasks.slice(i + 1)] });
    if (added.length) focusNext.current = { id: added.at(-1)!.id, at: added.at(-1)!.text.length - after.length };
  };

  const input = "min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted";
  return (
    <div
      ref={root}
      className="flex flex-col"
      onPointerDown={(e) => e.stopPropagation()}
      // Clicking or tabbing out of the checklist ends editing.
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && finish()}
    >
      <input
        ref={(el) => {
          if (el) inputs.current.set("title", el);
          else inputs.current.delete("title");
        }}
        aria-label="Checklist title"
        placeholder="Title"
        value={draft.title}
        maxLength={LIMITS.checklistTitleMax}
        className={`${input} h-6 font-semibold`}
        onChange={(e) => change({ ...draft, title: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            const first = draft.tasks[0];
            if (first) focusNext.current = { id: first.id, at: "end" };
            else return insertAfter(-1, [""]);
            setDraft({ ...draft });
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            move(-1, 1);
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            finish();
          }
        }}
      />
      {progress}
      <ul className="mt-3 flex flex-col gap-2 text-sm leading-5">
        {draft.tasks.map((task, i) => {
          const server = checklist.tasks.find((t) => t.id === task.id);
          const isDone = server ? done(task.id, server.done) : false;
          return (
            <li key={task.id} className="group/task flex h-5 items-center gap-2">
              <input
                type="checkbox"
                aria-label={`Done: ${task.text || "empty task"}`}
                className="size-4 shrink-0 cursor-pointer accent-accent disabled:cursor-default"
                checked={isDone}
                disabled={!server} // a task the server doesn't have yet can't be ticked
                onChange={() => onTick(task.id, !isDone)}
              />
              <input
                ref={(el) => {
                  if (el) inputs.current.set(task.id, el);
                  else inputs.current.delete(task.id);
                }}
                aria-label={`Task ${i + 1}`}
                placeholder="A task"
                value={task.text}
                maxLength={LIMITS.checklistTaskMax}
                className={`${input} ${isDone ? "text-muted line-through" : ""}`}
                onChange={(e) => setTask(i, e.target.value)}
                onKeyDown={(e) => onTaskKey(e, i)}
                onPaste={(e) => onTaskPaste(e, i)}
              />
              <button
                type="button"
                aria-label={`Remove task ${i + 1}`}
                className="grid size-5 shrink-0 cursor-pointer place-items-center rounded text-muted opacity-0 group-focus-within/task:opacity-100 group-hover/task:opacity-100 hover:bg-fg/10 hover:text-fg focus-visible:opacity-100"
                onClick={() => remove(i)}
              >
                ×
              </button>
            </li>
          );
        })}
      </ul>
      {draft.tasks.length < LIMITS.checklistTasksMax && (
        <button
          type="button"
          className="mt-2 flex h-5 cursor-pointer items-center gap-2 self-start text-sm text-muted hover:text-fg"
          onClick={() => insertAfter(draft.tasks.length - 1, [""], "end")}
        >
          <span className="grid size-4 place-items-center" aria-hidden="true">
            +
          </span>
          Add a task
        </button>
      )}
    </div>
  );
}
