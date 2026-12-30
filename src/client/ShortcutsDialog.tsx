import { useEffect, useId, useRef } from "react";
import { MAC } from "./UndoButtons.js";
import { CloseButton } from "./CloseButton.js";

/** Every keyboard shortcut, by where it works. Keep in step with docs-site/docs/user-guide/shortcuts.md. */
const GROUPS: { title: string; note?: string; keys: [keys: string[], action: string][] }[] = [
  {
    title: "Canvas",
    note: "When you're not typing in a comment box.",
    keys: [
      [["+"], "Zoom in"],
      [["−"], "Zoom out"],
      [["0"], "Zoom to 100%"],
      [["1"], "Zoom to fit everything"],
      [["M"], "Show or hide the map"],
      [["P"], "Show or hide the layers"],
      [["C"], "Comment tool, and add a comment in the centre of the view"],
      [
        ["V"],
        "Select tool, the one a canvas opens with: select and move sticky notes, diagrams, widgets, 3D models, checklists, videos, pictures, shapes and highlights",
      ],
      [["N"], "Sticky note tool: click where a note goes (press again to add one in the centre)"],
      [["D"], "Diagram tool: click where a diagram goes (press again to add one in the centre)"],
      [["W"], "Widget tool: click where a live data widget goes (press again to add one in the centre)"],
      [["O"], "3D model tool: click where a model goes (press again to add one in the centre)"],
      [["L"], "Checklist tool: click where a checklist goes (press again to add one in the centre)"],
      [["Y"], "Video tool: click where a video goes, then paste its link (press again to add one in the centre)"],
      [["I"], "Image tool: click where a picture goes, then choose it (press again to choose one for the centre)"],
      [["A"], "Open or close the AI assistant"],
      [["B"], "Pen tool: click to add points (drag for a curve), then the first to close the shape, or the last (or Enter) to end the line"],
      [["H"], "Highlighter tool: press and drag to draw see-through lines, over anything"],
      [["E"], "Eraser tool: press and drag over a highlighter line to rub out that part of it"],
      [[MAC ? "⌘" : "Ctrl", "C"], "Copy what's selected: one item or several, with what's in a frame"],
      [[MAC ? "⌘" : "Ctrl", "V"], "Paste it, a step down and to the right, or beside it for a frame"],
      [[MAC ? "⌘" : "Ctrl", "Z"], "Undo your last change"],
      [MAC ? ["Shift", "⌘", "Z"] : ["Ctrl", "Y"], "Redo"],
      [["Esc"], "Stop moving a thread, close the new comment box, stop playback, close the thread, then roll up the list"],
      [["?"], "Show these shortcuts"],
    ],
  },
  {
    title: "Sticky notes",
    note: "With the sticky note tool, or a note selected.",
    keys: [
      [["1–6"], "Colour: yellow, orange, pink, purple, blue, green"],
      [["Enter"], "Write in the selected note (or double-click it)"],
      [[MAC ? "⌘" : "Ctrl", "C"], "Copy the selected note"],
      [[MAC ? "⌘" : "Ctrl", "V"], "Paste it, a step down and to the right (again for another)"],
      [["Delete"], "Delete the selected note"],
      [["Esc"], "Stop writing, deselect the note, then go back to the select tool"],
    ],
  },
  {
    title: "Diagrams",
    note: "With a diagram selected. Paste Mermaid text to add one in the centre.",
    keys: [
      [["Enter"], "Edit the selected diagram (or double-click it)"],
      [[MAC ? "⌘" : "Ctrl", "C"], "Copy the selected diagram (its Mermaid text, for other apps too)"],
      [[MAC ? "⌘" : "Ctrl", "V"], "Paste it, a step down and to the right (again for another)"],
      [["Delete"], "Delete the selected diagram"],
      [["Esc"], "Close the editor, deselect the diagram"],
    ],
  },
  {
    title: "Videos",
    note: "With a video selected. Paste a video's link to add one in the centre.",
    keys: [
      [["Enter"], "Change the selected video's link"],
      [[MAC ? "⌘" : "Ctrl", "C"], "Copy the selected video (its link, for other apps too)"],
      [[MAC ? "⌘" : "Ctrl", "V"], "Paste it, a step down and to the right (again for another)"],
      [["Delete"], "Delete the selected video"],
    ],
  },
  {
    title: "Pictures",
    note: "Paste a picture (a screenshot, or one copied from another app) to add it in the centre, or drop image files on the canvas. With a picture selected:",
    keys: [
      [[MAC ? "⌘" : "Ctrl", "C"], "Copy the selected picture"],
      [[MAC ? "⌘" : "Ctrl", "V"], "Paste it, a step down and to the right (again for another)"],
      [["Delete"], "Delete the selected picture"],
    ],
  },
  {
    title: "AI assistants",
    note: "In an assistant's question box.",
    keys: [
      [["Enter"], "Ask the question"],
      [["Shift", "Enter"], "Add a new line"],
      [["Delete"], "Delete the selected assistant (outside its question box)"],
    ],
  },
  {
    title: "Widgets",
    note: "With a widget selected. Change its view and feed at its top and in the toolbar.",
    keys: [
      [[MAC ? "⌘" : "Ctrl", "C"], "Copy the selected widget"],
      [[MAC ? "⌘" : "Ctrl", "V"], "Paste it, a step down and to the right (again for another)"],
      [["Delete"], "Delete the selected widget"],
      [["Esc"], "Deselect the widget"],
    ],
  },
  {
    title: "3D models",
    note: "With a model selected. Choose another from the library in the toolbar.",
    keys: [
      [["Enter"], "Edit the selected model: colour, finish and shape (or double-click it)"],
      [[MAC ? "⌘" : "Ctrl", "C"], "Copy the selected model"],
      [[MAC ? "⌘" : "Ctrl", "V"], "Paste it, a step down and to the right (again for another)"],
      [["Delete"], "Delete the selected model"],
      [["Esc"], "Close the editor, deselect the model"],
    ],
  },
  {
    title: "Checklists",
    note: "With a checklist selected, or while writing in one.",
    keys: [
      [["Enter"], "Write in the selected checklist (or double-click it)"],
      [["Enter"], "While writing: a new task after this one (from the title: the first task)"],
      [["Backspace"], "While writing, in an empty task: remove it"],
      [["↑", "↓"], "While writing: the task above or below"],
      [[MAC ? "⌘" : "Ctrl", "C"], "Copy the selected checklist (as a task list, for other apps too)"],
      [[MAC ? "⌘" : "Ctrl", "V"], "Paste it, a step down and to the right (again for another)"],
      [["Delete"], "Delete the selected checklist"],
      [["Esc"], "Stop writing, deselect the checklist"],
    ],
  },
  {
    title: "Highlighter",
    note: "With the Highlighter tool chosen, or a highlight selected.",
    keys: [
      [["1–6"], "Its colour: yellow, green, pink, blue, orange, purple (of the selected highlight, if one is)"],
      [["[", "]"], "Thinner or thicker: fine, medium, thick, extra thick"],
      [["Delete"], "Delete the selected highlight"],
      [["Esc"], "Deselect the highlight, then back to the Select tool"],
    ],
  },
  {
    title: "Eraser",
    note: "With the Eraser tool chosen.",
    keys: [
      [["[", "]"], "Smaller or larger: small, medium, large"],
      [["Esc"], "Back to the Select tool"],
    ],
  },
  {
    title: "Arrange",
    note: "With a note, diagram, widget, model, checklist, video, picture or highlight selected: which is on top where they overlap.",
    keys: [
      [[MAC ? "⌘" : "Ctrl", "]"], "Bring forward"],
      [[MAC ? "⌘" : "Ctrl", "["], "Send backward"],
      [MAC ? ["⌥", "⌘", "]"] : ["Ctrl", "Shift", "]"], "Bring to front"],
      [MAC ? ["⌥", "⌘", "["] : ["Ctrl", "Shift", "["], "Send to back"],
    ],
  },
  {
    title: "Playback",
    keys: [
      [["Space"], "Play or pause"],
      [["→"], "Next comment"],
      [["←"], "Previous comment"],
    ],
  },
  {
    title: "Writing a comment",
    keys: [
      [["Enter"], "Send, or save when editing"],
      [["Shift", "Enter"], "New line"],
      [[MAC ? "⌘" : "Ctrl", "I"], "Ask an AI assistant: puts its @name in front"],
      [["Esc"], "Cancel"],
    ],
  },
];

interface Props {
  open: boolean;
  onClose: () => void;
}

/** The keyboard shortcuts, in a modal on the native <dialog> (focus trap, Escape, backdrop). */
export function ShortcutsDialog({ open, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const close = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
      // showModal() focuses the first control (the docs link); start on Close instead.
      close.current?.focus();
    } else if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(30rem,calc(100vw-2rem))] rounded-xl border border-line bg-card p-5 text-fg shadow-2xl backdrop:bg-black/40"
      // Keep keys inside the dialog from reaching the canvas and playback listeners.
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      {open && (
        <>
          <div className="flex items-center justify-between gap-3">
            <h2 id={titleId} className="text-base font-semibold">
              Keyboard shortcuts
            </h2>
            <CloseButton label="Close shortcuts" onClick={onClose} ref={close} className="-mr-2" />
          </div>
          {GROUPS.map((group) => (
            <section key={group.title} className="mt-4">
              <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">{group.title}</h3>
              {group.note && <p className="mt-0.5 text-xs text-muted">{group.note}</p>}
              <table className="mt-2 w-full text-sm">
                <tbody>
                  {group.keys.map(([keys, action]) => (
                    <tr key={keys.join("+") + action} className="border-t border-line first:border-t-0">
                      <th scope="row" className="w-28 py-1.5 pr-3 text-left align-top font-normal whitespace-nowrap">
                        {keys.map((k, i) => (
                          <span key={k}>
                            {i > 0 && <span className="mx-1 text-muted">+</span>}
                            <kbd className="inline-block min-w-6 rounded border border-line bg-bg px-1.5 py-0.5 text-center font-sans text-xs shadow-[0_1px_0_var(--border)]">
                              {k}
                            </kbd>
                          </span>
                        ))}
                      </th>
                      <td className="py-1.5 align-top">{action}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}
          <p className="mt-5">
            <a className="text-sm text-muted hover:text-accent" href="/docs/user-guide/shortcuts/" target="_blank" rel="noopener">
              Mouse, trackpad and touch<span className="sr-only"> (opens in a new tab)</span>
            </a>
          </p>
        </>
      )}
    </dialog>
  );
}
