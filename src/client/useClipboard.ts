import { useEffect, useEffectEvent } from "react";
import { type AddedItem, type CanvasImage, type CanvasModel, type Checklist, type Diagram, LIMITS, type Note } from "../shared/protocol.js";
import type { NamedColour, Shape, Stroke, Video, Widget } from "../shared/protocol.js";
import { parseVideoLink } from "../shared/video.js";
import type { Rect } from "./canvas/camera.js";
import { CLIPBOARD_TYPE, type Copied, copyOf, copyToPaste, keepCopy, PASTE_OFFSET } from "./canvas/clipboard.js";
import { looksLikeMermaid } from "./canvas/mermaid.js";
import { isImageFile } from "./imageUpload.js";
import { isModelFile } from "./modelUpload.js";
import { asSvgFile, looksLikeSvg } from "./svgReader.js";
import { isPageFile, looksLikePage } from "./webPage.js";

type Point = { x: number; y: number };

interface Options {
  /** The items shown on the canvas, by kind. */
  items: {
    notes: Note[];
    checklists: Checklist[];
    diagrams: Diagram[];
    shapes: Shape[];
    images: CanvasImage[];
    videos: Video[];
    widgets: Widget[];
    models: CanvasModel[];
    strokes: Stroke[];
  };
  /** What's selected, and so what's copied. */
  selectedIds: readonly string[];
  /** What each frame holds, which is copied with it. */
  contents: ReadonlyMap<string, readonly string[]>;
  boxes: ReadonlyMap<string, Rect & { label: string }>;
  /** The canvas's named colours. */
  colours: readonly NamedColour[];
  /** Whether no item lies in a box: a frame's copy goes where that's so. */
  isFree: (box: Rect) => boolean;
  /** The middle of the view and its zoom; null when nothing can be added now. */
  centre: () => (Point & { zoom: number }) | null;
  /** The point on the canvas under the pointer; null when it isn't over the canvas, or nothing can be added now. */
  under: (clientX: number, clientY: number) => Point | null;
  /** Pastes a copy. */
  onPaste: (copy: Copied) => void;
  /** Adds what comes from other apps, or files dropped on the canvas. `pasted`: pictures with no name of their own. */
  onImages: (files: File[], at: Point, pasted: boolean) => void;
  onModels: (files: File[], at: Point) => void;
  onVideo: (url: string, at: Point) => void;
  onDiagram: (source: string, at: Point) => void;
  /** A web page's code. */
  onPage: (code: string, at: Point) => void;
  onError: (message: string) => void;
}

/** Not while typing, in a dialog, or with text selected on the page: then copy and paste are the browser's. */
const isOurs = (e: ClipboardEvent) =>
  !(e.target as Element).closest?.("input, textarea, select, [contenteditable], dialog") && !window.getSelection()?.toString();

/**
 * Copying and pasting on a canvas with ⌘/Ctrl + C and V, and files dropped on it. A copy is kept in this tab
 * (clipboard.ts), and other apps get its text. Only listens and decides what it is: the canvas page adds it.
 */
export function useClipboard({ items, selectedIds, contents, boxes, colours, isFree, centre, under, onError, ...add }: Options): void {
  const onCopy = useEffectEvent((e: ClipboardEvent) => {
    if (!isOurs(e) || !e.clipboardData) return;
    const all: AddedItem[] = [
      ...items.notes.map((item) => ({ kind: "note" as const, item })),
      ...items.checklists.map((item) => ({ kind: "checklist" as const, item })),
      ...items.diagrams.map((item) => ({ kind: "diagram" as const, item })),
      ...items.shapes.map((item) => ({ kind: "shape" as const, item })),
      ...items.images.map((item) => ({ kind: "image" as const, item })),
      ...items.videos.map((item) => ({ kind: "video" as const, item })),
      ...items.widgets.map((item) => ({ kind: "widget" as const, item })),
      ...items.models.map((item) => ({ kind: "model" as const, item })),
      ...items.strokes.map((item) => ({ kind: "stroke" as const, item })),
    ];
    const copy = copyOf(selectedIds, all, contents, boxes, colours);
    if (!copy) return;
    const count = copy.items.length;
    if (count > LIMITS.batchMax || JSON.stringify(copy.items).length > LIMITS.messageBytesMax * 0.9)
      return onError(`That's too much to copy at once: choose fewer than ${count} items (at most ${LIMITS.batchMax}).`);
    e.preventDefault();
    e.clipboardData.setData("text/plain", copy.text);
    e.clipboardData.setData(CLIPBOARD_TYPE, keepCopy(copy));
  });

  // This app's own copy; pictures (a screenshot, an image copied in another app); a link to a video; an SVG drawing's code; a web page's; or Mermaid text.
  const onPaste = useEffectEvent((e: ClipboardEvent) => {
    if (!isOurs(e)) return;
    const at = centre();
    if (!at) return;
    const text = e.clipboardData?.getData("text/plain") ?? "";
    const copy = copyToPaste(e.clipboardData?.getData(CLIPBOARD_TYPE) ?? "", text, PASTE_OFFSET / at.zoom, isFree);
    const pictures = [...(e.clipboardData?.files ?? [])].filter(isImageFile);
    const video = parseVideoLink(text, LIMITS.videoUrlMax);
    if (copy) add.onPaste(copy);
    else if (pictures.length > 0) add.onImages(pictures, at, true);
    else if (video) add.onVideo(video.url, at);
    else if (looksLikeSvg(text)) add.onImages([asSvgFile(text)], at, false);
    else if (looksLikePage(text)) add.onPage(text, at);
    else if (looksLikeMermaid(text)) add.onDiagram(text, at);
    else return;
    e.preventDefault();
  });

  // Pictures, 3D models, .mmd files and web pages.
  const onDrop = useEffectEvent((e: DragEvent) => {
    const files = [...(e.dataTransfer?.files ?? [])];
    const diagram = files.find((f) => /\.(mmd|mermaid)$/i.test(f.name));
    const pictures = files.filter(isImageFile);
    const solids = files.filter(isModelFile);
    const page = files.find(isPageFile);
    if (!diagram && !page && pictures.length === 0 && solids.length === 0) return;
    e.preventDefault();
    const at = under(e.clientX, e.clientY);
    if (!at) return;
    if (diagram) return void diagram.text().then((text) => add.onDiagram(text, at));
    if (page) return void page.text().then((code) => add.onPage(code, at));
    if (pictures.length > 0) add.onImages(pictures, at, false);
    if (solids.length > 0) add.onModels(solids, at);
  });

  useEffect(() => {
    const copy = (e: ClipboardEvent) => onCopy(e);
    const paste = (e: ClipboardEvent) => onPaste(e);
    const drop = (e: DragEvent) => onDrop(e);
    // Without this, the browser opens a dropped file instead of letting the page have it.
    const over = (e: DragEvent) => e.dataTransfer?.types.includes("Files") && e.preventDefault();
    window.addEventListener("copy", copy);
    window.addEventListener("paste", paste);
    window.addEventListener("drop", drop);
    window.addEventListener("dragover", over);
    return () => {
      window.removeEventListener("copy", copy);
      window.removeEventListener("paste", paste);
      window.removeEventListener("drop", drop);
      window.removeEventListener("dragover", over);
    };
  }, []);
}
