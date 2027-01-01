---
title: Canvas internals
sidebar_label: Canvas internals
---

# Canvas internals

The canvas is in `src/client/canvas/`. It uses no canvas library: items are ordinary DOM elements inside one "world" element that is moved and scaled with a single CSS transform.

## The camera

A camera is `{ x, y, zoom }` (`camera.ts`). A world point `(wx, wy)` appears on screen, relative to the canvas viewport's top-left corner, at:

```text
screenX = wx * zoom + x
screenY = wy * zoom + y
```

and the reverse:

```text
wx = (screenX - x) / zoom
```

Helpers in `camera.ts`:

| Function | Purpose |
|---|---|
| `zoomAt(cam, factor, sx, sy)` | Zoom by `factor`, keeping the world point under screen point `(sx, sy)` fixed. Used for wheel, pinch and button zoom |
| `fitBounds(rect, w, h)` | Camera that fits a world rectangle in the viewport, at no more than 100% |
| `interpolate(from, to, t)` | Smooth animation between cameras: zoom changes at a constant rate in log space, about the one screen point both cameras agree on, so it looks like a single zoom |
| `clampZoom` | Limits zoom to `LIMITS.zoomMin`–`LIMITS.zoomMax` (10%–6400%) |

## Rendering

The canvas is three layers inside the viewport, each moved with one CSS transform:

| Layer | Contents | Transform |
|---|---|---|
| Picture (optional) | The canvas's background picture (`wallpaper`), a `pointer-events: none` element filling the viewport, under the grid, with `background-size: cover` | None: it stays put, like a desktop background |
| Grid | The dot or line pattern, a screen-sized element (plus a margin) with a repeating background; hidden when the canvas's grid is `"none"` | `translate3d(…) scale(…)`, set from the camera |
| World | All items, and an overlay holding the comment pins | `translate3d(x, y, 0) scale(zoom)` |
| Overlay (inside the world) | Comment pins and the new comment box | None; it carries the CSS variable `--zoom` |

The canvas's `background`, `grid` and `snap` (see [Data model](data-model.md#canvas)) are props of `InfiniteCanvas`. The background colour is set on the viewport (none for `"default"`, which keeps the theme's `bg-bg`), with `--on-canvas`, the colour of the captions drawn straight on the canvas (an item's label), dark on light colours and light on dark ones. `gridStyle()` draws the tile: a dot at its corner or a line along its top and left, grey from the theme on the default background, or faint black or white to suit a fixed colour. Changing them re-renders `InfiniteCanvas` once; moving still writes only transforms.

**Background picture:** with `wallpaper` set (an id in `CANVAS_WALLPAPERS`, or an uploaded file's name, `isWallpaperFile()`), `InfiniteCanvas` adds an element filling the viewport, behind the grid and the world, with the picture at `wallpaperUrl()` (in `src/client/canvas/wallpaper.ts`: `/wallpapers/<id>.svg`, or `/api/images/<file>`) as a `cover` background, keyed by it. It's fixed to the view, never moved by `render()`, so panning and zooming repaint nothing more than before. It sits over the background colour, which shows while it loads. The grid and `--on-canvas` then suit the picture instead of the colour (`surfaceOf()`, with `useWallpaperDark()`: the picture's `dark` flag, as if the colour were black or white; for an uploaded picture, measured once in the browser by drawing it at 16 × 16 px and taking its mean luminance, dark under 0.45, light until measured), so on **Aurora**, **Cosmos** or a dark photo they're light in either theme. The viewport carries `data-wallpaper`. The pictures are SVG drawings made by `npm run wallpapers` (`scripts/wallpapers.mjs`, from fixed seeds, so the files don't change between runs) into `public/wallpapers/`, a few kilobytes each; nothing to license. **Background and grid…** (`CanvasOptions.tsx`) shows them as a **Picture** radio group, **None** first, then **Your own picture** when the canvas has one (or one was chosen while the dialog is open). **Use your own picture…** (**Choose another picture…** once there's one) opens a file chooser and sends the file through `prepareImage()` and `uploadImage()` (`imageUpload.ts`), as for pictures on the canvas, then `canvas.options` with its name; a failure shows under the button.

**Snap to grid:** items dragged on the canvas place their top left with `World.place(x, y)` (`src/client/canvas/world.ts`), which puts it on the nearest multiple of `GRID_SIZE` (24 world pixels) when the canvas snaps, and otherwise rounds to a tenth of a pixel as before. It reads `snap` from a ref, so the world object stays the same and memoised items don't re-render. New items added from the toolbar snap the same way (`place()` in `App.tsx`). Resizing a widget or a 3D model goes through `World.size(value, min, max)`: with snapping, the nearest multiple of `GRID_SIZE` within the item's limits (`snapSize()`), so a snapped item's bottom right corner is on the grid too; otherwise whole pixels, as before. Pictures are moved with `World.place()` too, but resized by their own rule (`keepShape()`), which keeps their shape and doesn't snap. Comment pins and highlighter strokes don't snap.

Each layer has `will-change: transform`, so the browser keeps it on the GPU as a separate layer, and moving it is compositing only, with no repaint.

### One write per frame

`apply(camera, now?)` in `InfiniteCanvas.tsx` is the only place the view changes. It stores the camera in a ref and schedules a single `requestAnimationFrame` that calls `render()`. Several input events in one frame (pointer moves, wheel ticks) result in one write. Animations call `apply(camera, true)`, which renders straight away because they already run inside a frame.

`render()`:

1. Sets the world transform.
2. Moves the grid. The grid element is drawn once with dots `GRID_TILE` (24) pixels apart and is never resized while moving. Its scale keeps the spacing between 24 and 48 screen pixels, by halving or doubling the world grid step, and its offset is the camera position modulo that spacing, so the dots line up with the world.
3. Returns early if the zoom hasn't changed, so a pan writes only two transforms.
4. When the zoom changes, it sets `--zoom` on the overlay (not the world, so only the pins recalculate styles), and updates the zoom indicator directly: its text, and `--zoom-fill`, which sets how far its background fills. `zoomFill()` gives 0 at 100% or below and 1 at `MAX_ZOOM`, on a log scale, so each doubling fills the same amount (1/6 of the width).

None of this goes through React state, so moving never re-renders React. React re-renders only when a zoom limit is reached (to disable **+** or **−**), and once when the zoom settles (below). Dragging isn't React state either: the pointer handlers set the grabbing cursor on the page directly (`useDragCursor()`, see [Mouse cursors](client.md#mouse-cursors)). `npm run profile:renders` confirms it: a 60-step drag renders no components (see [Re-rendering](client.md#re-rendering)).

Viewport size and position are measured once and kept up to date by a `ResizeObserver` (`viewRect`). Input handlers read them from there instead of calling `getBoundingClientRect()`, which can force a layout in the middle of a frame.

### Sharp text after zooming

A layer with `will-change: transform` is drawn at one resolution and then scaled, so text would go soft after zooming in. 150 ms after the zoom stops changing (`SETTLE_MS`), `render()`:

1. Removes `will-change` from the world for two frames, so the browser redraws it at the new scale, then puts it back. It does the same for the pins and other people's pointers, which are layers of their own inside it: their `will-change` is `var(--layer-hint, …)`, and `render()` sets `--layer-hint: auto` on the overlay for those two frames. Without it, pointer names could stay blurred after a big zoom on canvases with many items and people (reported on a GPU; headless Chrome draws them sharply either way, so this fix isn't confirmed by a test).
2. Sets `settledZoom`, which re-renders the items once. The 3D models then resize their drawing buffers to match.

Panning never triggers this, because the zoom is unchanged.

### Animated navigation

Animations (zoom buttons, keys, **Fit**, opening a thread at its saved zoom) use `interpolate()` from `camera.ts`. It hasn't changed: the zoom moves at a constant rate in log space, about the one screen point both cameras agree on. What changed is the cost of each animation frame: one call to `render()`, writing two or three transforms, with no React render, no style recalculation for the items and no repaint.

### Content beside a pin (`anchored`)

`InfiniteCanvas` takes `anchor` (a world point) and `anchored` (React content). The content is rendered in a screen-space layer that is a sibling of the viewport, not inside the world:

- **It isn't scaled**, so text stays sharp at every zoom without the settle redraw.
- **Pointer and wheel events on it don't reach the canvas**, so dragging over the card selects text and the wheel scrolls it. ⌘/Ctrl + wheel over it is prevented, so it doesn't zoom the page.
- **`render()` moves it** to the anchor's screen position (`anchor × zoom + camera`) with one more transform per frame, only while something is anchored.

When the anchor changes, a layout effect:

1. Chooses a side: right of the pin, or left if `ANCHORED_WIDTH` (340) doesn't fit on the right and does on the left. It's stored as `data-side` on the layer, which the content styles with `group-data-[side=left]/anchored:`. The side is fixed while the card stays open.
2. Measures the content and works out where it will be when the camera arrives: the target of a running animation (for example `focus()` from the list), or the current camera.
3. Pans just enough to keep it inside the viewport, with margins (`REVEAL_MARGIN`; the top one clears the rolled-up comments panel, the bottom one the zoom controls and playback bar, the left one the tools). If an animation is running, its target is adjusted instead, so there's one movement.

The app uses this for [pinned threads](../user-guide/thread-views.md) (`ThreadPopover`).

### Pins

Each pin's wrapper is scaled by `calc(1 / var(--zoom))` and has `will-change: transform` (through `--layer-hint`, see [Sharp text after zooming](#sharp-text-after-zooming)), so it's its own small layer. When the zoom changes, the browser recalculates the pins' styles but doesn't repaint them.

**Pin previews** (`usePreview()` and `PinPreview` in `CommentPins.tsx`): after the mouse rests on a pin for 250 ms (`PREVIEW_DELAY`), or at once when it gets keyboard focus, the pin grows into a card (`pin-preview` keyframes in `styles.css`, from its tip, none with reduced motion): the starter's avatar, name and time, the first comment clamped to three lines, the reply count and who's typing. The card is drawn in the pin's own 1/zoom-scaled wrapper, from the same bottom-left corner, so it keeps its screen size and its tip stays on the anchor; that wrapper's `z-index` goes up so it covers its neighbours. It's `pointer-events: none`: the pointer stays on the pin underneath, a click still opens the thread, and leaving the pin closes it. It's `aria-hidden` (the pin's `aria-label` says the same), and doesn't open on touch, while the thread is open, or while the pin is pressed or dragged. The state is `PinAt`'s, so hovering re-renders only that pin. Pins have no `title`.

**Dragging a pin** (`useDrag()` in `CommentPins.tsx`): pins the person may move (`canMoveThread()`: the thread's starter or the canvas's owner, not on a canvas locked by someone else) take pointer events themselves, with pointer capture, and `touch-action: none`. The canvas ignores presses on buttons, so it doesn't pan. A press becomes a drag after 4 px (`DRAG_THRESHOLD`); a shorter one is a click and opens the thread. During the drag the pin gets a CSS `translate` in screen pixels: inside the 1/zoom-scaled wrapper, local pixels are screen pixels, so the camera isn't involved and nothing re-renders but the pin. On release, the drop point is the anchor plus the offset divided by `--zoom`; `Board` adds the item there and the current zoom and sends `thread.move`. The pin keeps its offset until the thread arrives with its new anchor, cleared during render so it never shows both, or until the move is refused.

### Other people's cursors

`RemoteCursors` (`src/client/canvas/RemoteCursors.tsx`) is a child of `InfiniteCanvas`, after the pins, in the overlay that carries `--zoom`. Each cursor is placed like a pin, at its world point and scaled by `1 / var(--zoom)`, so the arrow and name keep their screen size. It uses the separate `translate` and `scale` properties rather than `transform`, so its 100 ms linear transition animates only the movement, smoothing the 20-a-second updates (none with reduced motion). The layer is `aria-hidden`: who's here is in the header.

### Minimap

The map at the bottom left (`MAP_W` × `MAP_H`, 176 × 112 CSS px) is a `<canvas>` with the items and pins, and a separate element for the view's rectangle. The maths and drawing are in `minimap.ts`; `drawMap()` in `InfiniteCanvas.tsx` is called by `render()`, so it follows the camera without React.

- **What it frames** (`nextFrame()`): the content (`contentBounds()`: the items' bounds and every pin in `markers`, which `App` passes as the pins it shows, in the starters' avatar colours) and the view (`viewInWorld()`), fitted into the box keeping their shape (`layoutFor()`). The previous frame is kept, as the same object, while the content and view still fit in it and fill at least half of each side; a new one gets a 15% margin, so panning outwards doesn't change it every frame.
- **Drawing only on change:** `drawContent()` draws the items and pins only when the layout, the pins, the colours or the canvas element change (`mapDrawn`). Each frame only moves the view's rectangle (`viewBox()`, at least 6 × 6 px) with a `transform`, and sets its size only when it changes (zooming), so panning repaints nothing. Colours come from the CSS variables, read once and again when the colour scheme changes.
- **Input:** a press on the map animates the camera to centre that point (`centredOn()`, same zoom), and dragging moves it directly. The layout is frozen for the press (`mapDrag`), so the map doesn't rescale under the pointer, and the map's position is measured once per press, not per move. The map is outside the viewport, so presses on it don't pan or add comments.
- **Shown or hidden:** the **Map** button in the zoom controls (`aria-pressed`) or the M key; kept in `localStorage` (`canvas-comments:minimap`). Without a saved choice it's shown on screens at least 640 px wide and 501 px high, so not on phones either way up.

## Input

All input handling is in `InfiniteCanvas.tsx`.

| Input | Handling |
|---|---|
| Pointer drag (mouse, pen, one finger) | Pans. Pointer capture keeps the drag going outside the element |
| Two pointers | Pinch: zoom by the change in distance about the old midpoint, then pan by how far the midpoint moved |
| Middle mouse button | Pans, even over interactive elements |
| Wheel | Pans; Shift + wheel pans sideways |
| ⌘/Ctrl + wheel | Zooms at the pointer. Trackpad pinches arrive as wheel events with `ctrlKey` set. The step is `exp(-deltaY × 0.01)`, with `deltaY` clamped to ±30 |
| Safari `gesture*` events | Zoom for Safari trackpad pinches. Ignored while touch pointers are down, because touch pinches are already handled as pointers |
| Keys `+` `-` `0` `1` | Zoom in/out by 1.25×, reset to 100%, fit. Ignored while typing |
| Mouse or pen moving over the viewport (no button needed) | Kept in `pointerAt` (client coordinates); `emitCursor()` calls `onCursor` with the world point. `render()` calls it again when the camera moves under a still pointer. `pointerleave` and a hidden page report `null`. See [Cursors](realtime-protocol.md#cursors) |
| Shift + press, Select tool (mouse or pen) | `pressToSelect()`, in the capture phase before items see it: on an item (found by its `data-note`, `data-shape`… attribute, or under the [selection's](#several-selected-items) box with `elementsFromPoint()`), `select.toggle(id)`; elsewhere a selection rectangle, drawn in the viewport (`showMarquee()`), whose world rectangle goes to `select.marquee()` when it ends |
| Key `m`, the **Map** button | Shows or hides the [minimap](#minimap) |
| Key `c` | `commentAtCentre()`: calls `onCanvasClick` with the world point at the centre of the view, so the keyboard can start a comment. Ignored while typing |
| Something dragged from the toolbar and dropped | `pointAt(clientX, clientY)` (on the handle) turns the drop point into a world point; `Board` adds a note or opens the new comment box there |

The wheel and gesture listeners are registered with `passive: false`, so `preventDefault()` stops the browser from scrolling or zooming the page.

**Elements that keep their own behaviour:** a press that starts on `button, input, textarea, select, a, label` or `[data-no-pan]` is ignored by the canvas, so checkboxes, pins and the new comment box work normally.

**On a phone** (`itemsPan`), a finger on an item or a pin pans the canvas once it moves, or pinches with a second one. Until then the press is the item's, so a tap still selects it or comments on it. `pansFrom()` leaves out text boxes, players and maps that pan themselves (`data-pans`).

**Click versus drag:** a press counts as a click when the pointer moves no more than 4 screen pixels (`CLICK_SLOP`), only one pointer was involved, and it was the primary button. A click calls `onCanvasClick({ x, y, zoom })` with world coordinates, which the app uses to open a new comment box.

**Animations** (buttons, keys, Fit, navigating to a pin) last 220 ms with ease-out, and are skipped when the user prefers reduced motion. Any user input cancels a running animation.

**Screen readers:** the viewport is `role="region"` with `aria-label="Canvas"`, described by a visually hidden paragraph listing the keys. It is not `role="application"`, which would stop screen readers from browsing the pins and items inside it. The zoom controls are a labelled `group`.

**Browser scrolling:** the viewport is `overflow: hidden`, but browsers can still scroll it, for example to reveal a focused text box. That would offset everything and break click positions. Text boxes are focused with `preventScroll: true`, and an `onScroll` handler resets any scroll to 0.

## Imperative API

The component exposes `CanvasHandle` through `ref`:

| Method | Used for |
|---|---|
| `pointAt(clientX, clientY)` | The world point and zoom under a client point; null outside the view. For drops from the toolbar |
| `centre()` | The world point at the centre of the view, and the zoom |
| `focus(x, y, zoom?)` | Centre a world point, at `zoom` if given. Used when opening a thread from the list, at the commenter's saved zoom |
| `revealRect(rect)` | Pan just enough to bring a screen rectangle fully into view, within `REVEAL_MARGIN`; no movement if it's already in view. Used for the new comment box |
| `endReveal(back)` | That box has closed. With `back` (it was cancelled), the canvas goes back to where it was, unless someone has moved it since |
| `reveal(bounds)` | Bring a world rectangle fully into view (`revealBounds()`): no movement if it's already in view, a pan if it fits at this zoom, else zoom out to fit it; never zooms in. Used for models just taken apart |
| `captureFrame(frame, elements)` | A frame and the elements of what's in it, as a PNG `Blob`; rejects with what to tell the person. Used for **Download as image** |
| `captureItems()` | A picture of the items, without comments, as a data URL; null on a blank canvas or if it fails. Used for thumbnails |

## Items

`items.tsx` defines `TEMPLATE_ITEMS`: the items each kind of canvas starts with (`blank` has none; `demo`, `shapes`, `planets`, `ceramics` and `workshop` have a set each). Each item has an `id`, a world rectangle (`x`, `y`, `w`, `h`), a label, and a kind: `model` (a 3D `ModelKind`, a colour and an optional `finish`), `note` (with an optional `color`; yellow without one), `image`, or `checklist`: a placement only, drawn by `ChecklistsLayer` from the stored checklist with the same id (see below). The `demo` set's ids and rectangles come from `ITEM_PLACEMENTS` in `src/shared/canvasItems.ts`, so the test content generator can place pins on them. `Board` passes the canvas's set to `InfiniteCanvas` as `items`; `ItemsLayer` renders it and is memoised, so it re-renders only when the settled zoom changes. `itemAt(items, x, y)` returns the topmost item at a world point; it's used to record `anchor.objectId`.

**The workshop** (`workshop`) is the large set, for trying big canvases: 311 items over about 5,200 × 3,200 world pixels. Its placements are generated by `workshopPlacements()` in `canvasItems.ts` from `WORKSHOP` (8 themes, each a header, 3 × 12 sticky notes and a checklist's place; an intro, an image and 6 prototypes along the top), and `items.tsx` fills them from `WORKSHOP_THEMES` and `WORKSHOP_ACTIONS` in `canvasItems.ts` (each idea is an action and a subject, so the texts are fixed). It's nearly all 2D on purpose: each 3D model has its own WebGL context, and Chrome keeps only about 16 (see [3D models](#3d-models)).

The sets are fixed arrays, so they're stable props, and the canvas works out each set's bounds once (`boundsFor()`). To add a kind of canvas, add its name to `CANVAS_TEMPLATES` in `protocol.ts`, its items to `TEMPLATE_ITEMS`, its label to `TEMPLATES` in `CanvasIndex.tsx`, its own lines to `robotLines.ts`, and its type to `TYPES` in `scripts/template-previews.mjs`; then make its preview picture with `npm run build && npm run template-previews`. A test in `items.test.ts` fails until every type with items has a picture in `public/templates/` that matches its items. To add an item kind, extend the `CanvasItem` union and render it in `ItemBody`. The initial "fit" view uses the bounds of the canvas's items.

**Sticky notes** aren't template items: they're stored on the server (see [Data model](data-model.md#sticky-note)) and drawn by `NotesLayer` (`Notes.tsx`), passed to `InfiniteCanvas` as `notes`, inside the items container, so they're above the template's items, below the pins, and in the thumbnail. `Board` also passes them as items (`noteItems()`, kind `note` with their colour), which `InfiniteCanvas` adds to the template's for "fit", the map and the thumbnail's frame, and which `itemAt()` uses so a comment can be pinned to a note. A note is placed with `transform: translate(x, y)`, not `left`/`top`, so dragging at high zoom moves it smoothly instead of in whole world pixels. The camera fits the content once, when the canvas opens (`fitAtStart`), not again when notes change.

**Diagrams** are stored on the server too (see [Data model](data-model.md#diagram)) and drawn by `DiagramsLayer` (`Diagrams.tsx`) in the same slot as the notes. `Board` passes them as items as well (`diagramItems()`, kind `diagram`, labelled by their title), for "fit", the map, the thumbnail and pinning comments to them. `ItemBody` draws nothing for that kind: the layer does.

- **Drawing:** `drawDiagram()` in `mermaid.ts` loads Mermaid with a dynamic `import()` the first time a diagram is drawn, so canvases without diagrams never fetch it (about 170 kB gzipped, in its own chunks). Mermaid's settings are global, so drawings go through one queue, and `initialize()` runs again only when the theme changes. Results are cached by theme and text (up to 200), so panning, re-rendering and the editor's preview don't redraw the same diagram.
- **Safety:** everyone on a canvas sees what anyone writes, so Mermaid runs with `securityLevel: "strict"` (it sanitises the SVG: no scripts, event handlers or `javascript:` links) and draws labels as SVG text, not HTML (Mermaid 13 draws HTML labels only with its `html-labels` plugin, which the app doesn't register). The SVG is then set with `dangerouslySetInnerHTML`.
- **Errors:** text Mermaid can't parse gives `{ error }` (the first two lines of its message), shown in the frame. `suppressErrorRendering` stops Mermaid adding its own error drawing to the page.
- **Theme:** drawn with Mermaid's `default` theme in light mode and `dark` in dark mode (`useTheme()` in `theme.tsx`); each viewer sees their own.
- **Size:** the SVG fills the frame (`w` × `h`, 16 padding) with its aspect ratio kept. The editor sets the frame from the drawing's `viewBox` (`frameSize()`).
- **Import:** `useClipboard()` adds pasted text as a diagram when `looksLikeMermaid()` finds a diagram type on its first real line, and not while typing in a box or a dialog. A `drop` listener adds dropped `.mmd` or `.mermaid` files at the drop point, on the canvas only (`overCanvas()`); a `dragover` listener stops the browser opening the file.
- **Copy and paste:** `useClipboard()` (`src/client/useClipboard.ts`) listens for `copy`, `paste` and `drop`, unless typing, in a dialog, or with text selected on the page, and tells `Board` what to add. Every kind of item is copied the same way, one or several: see [Several selected items](#several-selected-items).

**Widgets** (live data) are stored on the server too (see [Data model](data-model.md#widget)) and drawn by `WidgetsLayer` (`Widgets.tsx`) in the same slot, before the diagrams. `Board` passes them as items (`widgetItems()`, kind `widget`, labelled by their feed and view) for "fit", the map, the thumbnail's frame and pinning comments. Their data isn't an item: it arrives from the server's feeds into a `FeedStore` (see [Live data](live-data.md)). Map and chart views draw on a `<canvas>` sized to the widget at 1.5 times the device's pixel ratio (at most 3), not at the zoom, at most once per animation frame, so moving the camera never redraws them and a feed never re-renders the canvas.

**3D models from the library** are stored on the server too (see [Data model](data-model.md#3d-model)) and drawn by `ModelsLayer` (`Models.tsx`) in the same slot, first. `Board` passes them as items (`modelItems()`, kind `asset`, labelled `3D model · <name>`), for "fit", the map (in their colour), the thumbnail and pinning comments. A model has no frame or background: its name shows above it on hover or when selected. See [3D models](#3d-models) for how they're drawn.

**Checklists** are stored on the server too (see [Data model](data-model.md#checklist)) and drawn by `ChecklistsLayer` (`Checklists.tsx`) in the same slot, after the 3D models and before the notes. `Board` passes them as items (`checklistItems()`, kind `checklist`, labelled by their title), for "fit", the map, the thumbnail and pinning comments to them; `ItemBody` draws nothing for that kind.

- **Height:** a checklist has a width but no stored height. `checklistHeight()` in `src/shared/checklist.ts` works it out from the tasks (each up to three lines at an estimated 7.2 px a character), so the server, the map and the frame agree without measuring. The view clamps each task to three lines (`line-clamp-3`), so the box never grows past it.
- **Ticking:** a checkbox is a native `<input>`, which stops `pointerdown` from reaching the canvas, except with the comment tool, where a click comments. A tick shows at once (kept until a newer `updatedAt` arrives) and goes as `checklist.tick`, so two people ticking different tasks never undo each other's.
- **Writing:** `ChecklistEditor` keeps the title and tasks in its own state and sends the whole list with `checklist.update` 0.7 s after the last key and when it closes, with the editing session as the undo `merge` key. Enter splits a task at the caret, Backspace in an empty task removes it, ↑ and ↓ move between tasks, and pasting several lines makes a task of each (list markers such as `- [ ]` dropped). New tasks get their ids in the browser (`newTaskId()`), so the inputs keep focus across the server's answers. Empty tasks are dropped when it closes.
- **Starting checklists:** a template's checklists are `STARTING_CHECKLISTS` in `checklist.ts`. The server stores them for each canvas of that type, under the placement's id, once (`seedCanvasChecklists()` in `index.ts`, at start-up and on `canvas.create`); the store marks the canvas `seeded`, so deleting them all doesn't bring them back.

**Highlighter strokes** are stored on the server too (see [Data model](data-model.md#highlighter-stroke)) and drawn by `StrokesLayer` (`Strokes.tsx`) in the same slot. `Board` passes them as items (`strokeItems()`, kind `stroke`, with their points and thickness) for "fit", the map (drawn as their lines, not boxes) and the thumbnail; `itemAt()` skips them, so comments aren't pinned to them, and `ItemBody` draws nothing for that kind.

- **Drawing:** with the **Highlighter** tool, `Board` passes `InfiniteCanvas` a `draw` handler (`DrawHandler`). The viewport's `onPointerDownCapture` takes the press before any item sees it (stopping it there), captures the pointer and calls `draw.start()` with the world point and zoom; moves call `draw.move()` with every coalesced position (`getCoalescedEvents()`), and the release `draw.end()`. A second finger cancels the line and becomes a pinch, since the first pointer is already in `pointers`. The wheel still zooms. `data-drawing` on the viewport gives everything in it the crosshair (`styles.css`).
- **The line being drawn:** `StrokePreview` is one `<svg>` above every item (`z-index` 1,000,000, still under the pins), to which `start()` adds a `<path>` and `add()` extends its `d` straight in the page, with no React state, so drawing never re-renders the canvas. On release, the line is simplified (`simplifyStroke()`, Ramer–Douglas–Peucker at half a screen pixel, doubled until it has at most 1,000 points) and sent as `stroke.create`; its path stays until the server's answer (or an error), so it never flickers.
- **Erasing:** with the **Eraser** tool, `Board` passes the same `draw` slot an erase handler (from `useEraser()` in `src/client/useEraser.ts`), with a `cursor`: a circle the eraser's size (`eraserCursor()`, an SVG data URL; `ERASER_SIZES`: 16, 32, 64 screen pixels), which the viewport sets as its `cursor`. The handler keeps the eraser's path in world coordinates and, once an animation frame, finds the strokes whose box (plus the radius and half their thickness) the path's new part reaches, then cuts each stroke touched with the whole path, `eraseStroke()` in `src/shared/stroke.ts`, the same code the server runs. What's left of each is passed to `StrokesLayer` as `erasing` (its pieces, by stroke id), and `StrokeView` draws those instead of its line, so the line disappears under the eraser as it moves. On release only the eraser's path is sent (`stroke.erase`, simplified like a line, with its radius); the server cuts the strokes and answers `strokes.change`, and the pieces shown stay until then. A rub that touched nothing sends nothing.
- **Cutting a stroke** (`eraseStroke()`): the stroke's line is split into points no further apart than a quarter of the eraser's reach (radius plus half the stroke's thickness), each point within reach of the eraser's path (a segment's distance) is dropped, and the runs of points left become the pieces; a run of one point is dropped too, so no stray dots are left. Pieces are simplified again (to a twentieth of the thickness) and rounded to 0.01. A dot touched is gone. A stroke the path doesn't reach gives `null`, and isn't changed.
- **Thickness:** the sizes are screen pixels (`HIGHLIGHTER_SIZES`: 6, 12, 24, 40), saved in world units as size ÷ zoom, so a line is as thick as it looked while drawing.
- **Looks:** each stroke is an `<svg>` the size of its box with one `<path>` (round caps and joins; one point is a zero-length path, a dot). `.highlight` in `styles.css` makes it see-through: 0.65 opacity on the dark theme; on the light theme 0.6 with `mix-blend-mode: multiply`, so text under it stays dark, like ink. One path per stroke means where a line crosses itself isn't darker.
- **Hit-testing:** a second, transparent `<svg>` on top holds a `<g>` with `pointer-events: stroke` and two copies of the path: one as thick as the line, one 14 screen pixels wide (`vector-effect: non-scaling-stroke`), so a thin line can still be clicked and the empty inside of a circle can't. A click selects it (a dashed box, its widths divided by the settled zoom), a drag moves it like a note.

**Videos** are stored on the server too, as links (see [Data model](data-model.md#video)), and drawn by `VideosLayer` (`Videos.tsx`) in the same slot, after the widgets. `Board` passes them as items (`videoItems()`, kind `video`, labelled by `videoName()`) for "fit", the map, the thumbnail and pinning comments; `ItemBody` draws nothing for that kind. See [Videos](#videos).

**Pictures** are stored on the server (see [Data model](data-model.md#picture)), each showing an uploaded file, and drawn by `ImagesLayer` (`Images.tsx`) in the same slot, after the videos. `Board` passes them as items (`imageItems()`, kind `picture`, labelled by their name) for "fit", the map, the thumbnail and pinning comments; `ItemBody` draws nothing for that kind. See [Pictures](#pictures).

**The AI assistant** isn't an item: `AssistantPanel` (`src/client/AssistantPanel.tsx`) is a panel in `<main>`, outside `InfiniteCanvas`, so it doesn't pan, zoom, take part in "fit", the map or the thumbnail, or take pins. See [AI assistant and API keys](ai-assistant.md#the-panel).

**Layer order:** notes, diagrams, widgets, 3D models, checklists, videos, pictures and highlighter strokes share one stacking order by their `z` (see [Data model](data-model.md#sticky-note)). `Board` turns it into ranks 1..n each render (`layerRanks()` in `src/shared/layers.ts`, memoised on the lists) and passes them to both layers as `layers`; each note and diagram sets `z-index` to its rank. The items container has `isolate`, so those z-indexes stay inside it, under the pins and cursors. With an item selected, the toolbar's **Arrange** menu (`ArrangeMenu` in `CanvasToolbar.tsx`, items enabled by `arrangeOptions()`) and ⌘/Ctrl + `]` or `[` (with ⌥ or Shift: all the way; `onArrangeKey` in `App.tsx`, matched by `e.code` because ⌥ changes the character, and stopping ⌘[ going Back) send `note.update`, `diagram.update`, `widget.update`, `model.update`, `checklist.update`, `video.update`, `image.update` or `stroke.update` with the new `z` from `arrangedZ()`, through `useUndo()`, so it's undoable ("Undo layer order").

**Blank canvases:** with no items, `InfiniteCanvas` renders no `ItemsLayer`, and "fit" (on opening, **Fit** and the `1` key) uses `BLANK_BOUNDS`, 400 × 300 around the origin. The server drops `anchor.objectId` there too. `items` is fixed for the component's life: `Board` mounts the canvas only once the server has sent the canvas, and is keyed by its id.

## Several selected items

What's selected is one value, a `Selection` (`src/client/selection.ts`): one item, or several ids whatever their kinds, and whether the selected shape is being written in or the selected model's editor is open. So choosing one item always lets go of what was selected before, of any kind, and closes what was open on it. `useSelection()` (`useSelection.ts`) keeps it for `Board` and finds the items themselves (`selectedNote`, `selectedShape`…, and `group` for several), as they are now: one that's deleted or hidden is no longer selected. `selectOne()` chooses one, `selectIds()` turns any list into the right selection, and `setAside()` lets go of it while the canvas's thumbnail is captured, then puts it back.

- **Choosing:** the canvas's `select` handler (`SelectHandler`, set only with the Select tool) gets Shift + click (`toggle`) and Shift + drag (`marquee`, adding every item whose box `touches()` the rectangle, from `shared/arrange.ts`). ⌘/Ctrl + A selects every live item. At most `LIMITS.batchMax` (500). Touch has no Shift, so phones select one at a time.
- **Showing:** `SelectionGroup` (`src/client/canvas/Selection.tsx`), in the overlay above the items and below the pins: an outline round each item's box (`noteItems`, so a line or stroke uses its real box) and a dashed box round them all (`data-selection`, `data-no-pan`). It's only shown to its owner.
- **Moving:** dragging the box moves the items' own elements with the CSS `translate` property, on top of their `transform`, and the outlines with them, by the box's corner snapped with `World.place()`. Letting go sends one `items.update`; once it's answered, `flushSync()` draws the new places before the `translate` is taken off, so nothing jumps back. A click in the box without moving selects the item under it.
- **Lining up:** `alignBoxes()` and `distributeBoxes()` in `src/shared/arrange.ts` answer how far each box moves; `shiftItems()` adds that to each item's stored `x` and `y` (not its box's corner: a line drawn upwards moves the same way) and sends one `items.update`. **Bring to front** and **Send to back** use `groupZ()`, keeping their order. **Delete** sends one `items.delete`.
- **Copying:** `copyOf()` in `canvas/clipboard.ts` turns what's selected, one item or several, and what's shown in the frames among them into create messages, the lowest first (`createMessageFor()`). Other apps get the words in them as `text/plain`, or a widget's or 3D model's name. The copy itself stays in a module-level variable (`keepCopy()`), so it survives moving to another canvas in the tab, with a token on the clipboard as `application/x-canvas-comments+json`.
- **Pasting:** `copyToPaste()` matches the token, or the text where a browser drops custom types (never an empty one). Each paste goes `PASTE_OFFSET` (24) screen pixels right and down from the last, in world units at the current zoom. With a frame among the items it goes to the right of the last instead, in the next place where nothing lies (`isFree`): a frame holds whatever lies on it, and one with a layout would move it. Pasting sends one `items.create`, even for one item, and selects the copies of what was selected. Anything else on the clipboard is a picture, a link to a video or Mermaid text, tried in that order.
- **Undo:** a paste is undone with `itemsDelete`. `items`, `itemsDelete` and `itemsRestore` steps in `undo.ts` (`itemIn()` finds an item of any kind), so each is one step, undone with one `items.update` or `items.restore`.
- **The server** does each item as its kind's own message (`items.ts`, `ITEM_STORES` in `index.ts`), so pinned comments, history and limits are the same as moving it alone. See [Realtime protocol](realtime-protocol.md).

## Videos

A video is a link (`src/shared/video.ts`): YouTube, Vimeo, Loom, Google Drive, or an https link to a video file. Nothing is uploaded or proxied: each browser loads the video from its site. See `DECISIONS.md` (109) for why.

- **Adding:** the **Video** tool (`Y`) opens `VideoLinkDialog` where it's clicked or dropped; it reads the link as it's typed (`parseVideoLink()`) and sends `video.create` with the canonical link. A `paste` on the canvas (`useClipboard()`) whose text `parseVideoLink()` accepts adds a video in the centre, before the Mermaid check. Copying a video puts its link on the clipboard as its text.
- **Before it plays** (`Poster`): a still picture where the site gives one without a key (`videoPoster()`: YouTube's `i.ytimg.com`; Drive's thumbnail, which fails for files that aren't shared and leaves the dark background), and a native play button. Nothing else is loaded from the site, so a canvas of videos stays light, and the thumbnail capture copies the picture (a cross-origin player can't be copied). Vimeo, Loom and files show the dark background with their name.
- **Playing** (`Player`): the play button swaps the picture for the site's player, an `<iframe>` at `videoEmbed()` with `autoplay` (YouTube from `youtube-nocookie.com`), or a `<video controls>` for a file. It's state in `VideoFrame` alone: never sent, so each person plays on their own, and a new link stops it. **Stop** in the title bar goes back to the picture. The iframe's `sandbox` allows scripts, same-origin storage, presentation and pop-ups (the players' links), nothing else; `allow` gives autoplay, encrypted media, full screen and picture-in-picture.
- **Pointer:** an iframe takes every pointer event over it, so a playing video is dragged by its title bar (32 world units, `VIDEO_HEADER`), which is part of the frame. The player has `pointer-events: none` unless the **Select** tool is chosen and the frame isn't being dragged or resized, so with the **Comment** tool a click comments on it and a drag that passes over it keeps going. With the **Comment** tool the play button doesn't take the click either.
- **Size:** the frame is `w` × `h` (160–4,000), resized from the corner handle like a widget; the picture keeps its aspect ratio inside it (`object-cover`), the players letterbox themselves. A new video is 480 × 302: a 16:9 picture under the title bar.
- **Zoom:** the player is scaled with the world's transform like any item, so its controls get small when zoomed out; zoom in to use them.

## Pictures

A picture is an image file someone uploaded, shown at its place on the canvas. The file is kept once by its content on the server (see [Data model](data-model.md#picture)); the item only names it.

- **Adding:** three ways, all ending in `addImages()` in `App.tsx`, which takes the files that look like pictures (`isImageFile()`), chooses the **Select** tool, prepares and uploads each in parallel, then sends one `image.create` per picture through `useUndo()`, side by side in a row 24 units apart centred on the point, and selects the last. The **Image** tool (`I`) opens a hidden `<input type="file" accept="image/*" multiple>` (`pickImages()`) for the point clicked, or dropped on from the toolbar; a second `I` opens it for the centre of the view. A `paste` (`useClipboard()`) with image files on the clipboard adds them in the centre, named "Pasted picture" when the browser calls them "image", before the video and Mermaid checks. A `drop` (`onDropDiagram`) adds dropped pictures at the drop point.
- **Preparing** (`prepareImage()` in `src/client/imageUpload.ts`): the file is opened with an `<img>` (which, unlike `createImageBitmap()`, opens SVG). A PNG, JPEG or WebP of at most `LIMITS.imageBytesMax` (8 MB) and `LIMITS.imageEdgeMax` (2,560 px) on its longest side, or a GIF of at most 8 MB, is sent as it is, so GIFs keep their animation. Anything else the browser can open (bigger, AVIF, HEIC in Safari, an SVG that can't be [shapes](#svg-files)…) is drawn on a `<canvas>` at most 2,560 px on its longest side and sent as WebP at 0.85, or JPEG where the browser can't write WebP and its PNG is too big. Still over 8 MB is an error.
- **Uploading** (`uploadImage()`): `POST /api/images` with the bytes as the body; the answer's `file` goes into `image.create`. While any are on their way, `uploading` shows "Adding a picture…" (or "Adding N pictures…") at the top of the canvas. A failure is shown with `showError()`, naming the file; the others carry on.
- **SVG files** become shapes first, if they can: [below](#svg-files).
- **By assistants:** from a link, which the server fetches. See [MCP, Pictures](mcp.md#pictures).
- **Size:** `initialSize()` in `src/shared/pictures.ts` makes a new picture its size in pixels, scaled down to at most `IMAGE_DEFAULT_EDGE` (480 world units) on its longest side and up to at least 24 on its shortest. The corner handle resizes with `keepShape()`: the larger of the two changes wins, the shape is kept, and both sides stay within 8–8,000: a small picture on a [web page](#web-pages) keeps its size.
- **Frame** (`ImageFrame`): an `<img>` filling `w` × `h` (`alt=""`; the frame has `role="img"` and the name as its label), with `pointer-events: none`, so the frame takes the pointer: a drag moves it (`World.place()`), a click selects it, or with the **Comment** tool adds a comment there. A file that fails to load shows "This picture couldn't be loaded." Tab focuses and selects a picture.
- **Toolbar:** with one selected, **Open full size** links to `/api/images/<file>` in a new tab, beside **Arrange** and **Delete picture**. Copying keeps the same `file` (`createMessageFor()` in `clipboard.ts`), so pasting uploads nothing; other apps get its name as text.
- **Undo:** `image.create`, `image.update` and `image.delete` are `Step`s in `src/client/undo.ts`; undoing an add deletes it, undoing a delete sends `image.restore`.

## Shapes

Shapes and text boxes (`src/client/canvas/Shapes.tsx`; the data in [Data model](data-model.md#shape)) are drawn like the other items: one absolutely placed element per shape in the world layer, at `translate(x, y) rotate(rotation)`, stacked by `layers`.

- **Drawing:** a rectangle, ellipse or text box is a `div` with its fill, outline (`border`) and corner radius (an ellipse's is 50%), and its text centred vertically, aligned by `align`, in the text colour or the theme's (`var(--color-fg)`). A line is an inline SVG `<line>` from (x, y) to (x + w, y + h) in the box it covers (`shapeBox()`), over a wide transparent line so a thin one is easy to grab.
- **Adding:** the **Shape** tool (`S`) adds a 200 × 120 rectangle, and the **Text** tool (`T`) a 240 × 48 text box, centred where you click or drop it, or in the centre of the view on a second key press (`addShape()` in `App.tsx`). A new text box opens for writing.
- **Moving:** a drag moves it (`World.place()`, so it snaps with the grid), a click selects it, or with the **Comment** tool adds a comment there.
- **Resizing:** a selected box has eight handles, corners and sides; Shift on a corner keeps its shape. A line has a handle at each end. The maths is `resizeTurned()` (`resizeBox()` in the shape's own frame, then moved so the opposite side or corner stays put on the canvas) and `moveLineEnd()` in `shapeGeometry.ts`; `handleCursor()` turns the cursors with the shape. While dragging, the shape shows its new place and size until the server answers.
- **Turning:** the round handle above a box's top side turns it about its middle (`turnedTo()`: whole degrees, or steps of `TURN_STEP`, 15, with Shift). A line has none: its ends are dragged.
- **Writing:** double-click, Enter, or **Edit text** opens a text box over the shape's text (`ShapeText`): saved about a second after typing stops and when it closes (Escape, or a click away), all one undo step (`useUndo()`'s `merge`).
- **Options:** with one selected, `ContextToolbar` shows `ShapeOptions`: its type (rectangle, ellipse, line or text, changed in place, below), fill swatches (`SHAPE_FILLS`; a line's colour from `SHAPE_LINE_COLORS`), and for a box its text size, bold and alignment, then **Edit shape**, beside **Arrange** and **Delete**.
- **Editor:** **Edit shape** opens `ShapeEditor.tsx` where the model editor goes: fill, outline, thickness, corners, text colour and angle (a line's colour and thickness), each colour with a picker for any other. It works like `ModelEditor`: a change shows at once (`shapePreview` in `App.tsx`, the layer's `preview`), is sent once it rests for 300 ms, and a run of changes to the same field is one undo step. `shapeLookId` is the shape it's open for, so selecting something else closes it. For a frame it's **Edit frame**, with fill, outline, thickness and corners.
- **Replacing its type:** `retypedFields()` in `src/shared/shapeLook.ts` gives what else must change so the result can be seen: a line's box becomes at least `RETYPED_MIN_SIZE` (40) each way, a box with neither fill nor outline takes the type's own, a turned box's turn goes into a line's ends. The client sends these with `shapeType`, so undo puts them all back; the item tools apply them on the server (`applyItemChanges()`).
- **Resizing a frame with what's in it** (`scales`, on for drawings from SVG files): the frame has only corner handles and keeps its shape. `scaledFrame()` in `src/shared/scaleFrame.ts` works out each item's place and measures (size, line, corners, words, a layout's gap and padding), always from how they are now, and `scaleLimits()` how far it can go. On the way, `scaleElements()` in `Selection.tsx` shows it with CSS `scale`, without React. Letting go sends one `frame.scale`; the server tries every item on a copy first, so it's all or none, and writes one line in the history. Undo sends the same message with the measures from before, so they're exact. Why: `DECISIONS.md`, 185.
- **Undo:** `shape.create`, `shape.update` and `shape.delete` are `Step`s in `src/client/undo.ts`; a step's fields use `shape.update`'s names, so a shape's `type` is `shapeType` (`shapeView()`).
- **See-through** (`fillOpacity`): `seeThrough()` writes it into the colour (`#rrggbbaa`), so only the fill is see-through, not the words or the outline. Lines and freeform shapes have it as `stroke-opacity` or `fill-opacity`. In HTML it's `rgb(… / 40%)`, or `color-mix()` for a named colour's variable. A frame's can be 0, and then it has no thin line round it. A colour chosen for one that's 0 makes it solid (`shownFill()`), or nothing would show. Why: `DECISIONS.md`, 183 and 184.
- **Fading fills** (`fade` and the fields after it, `src/shared/fade.ts`): from the fill to another colour in a straight line. The angle and the places in percent are CSS's, so a box is a `linear-gradient()` (`fadeCss()`, over its outline's edge too). A freeform shape is SVG, which wants two points (`fadeLine()`), and mixes colours in another way when one is more see-through: more stops make it look as in CSS (`fadeStops()`). On the map it's the colour in its middle. `FILL_PARTS` lists all that goes with a fill, in linked copies and for undo. Why: `DECISIONS.md`, 186.
- **Freeform shapes** (`path`): `PathDrawing` draws an SVG path through `drawnOutline()` (`src/shared/path.ts`: the points and curves stretched to the box, as `L` and `C` commands from `pathData()`), over a wide transparent one to grab a thin line by. The box around it takes no clicks (`pointer-events: none`), only what's drawn does, since a route's box can cover a whole map; `itemAt()` tells what a comment is pinned to the same way (`onPath()`, turned with the shape). The map at the bottom left draws the outline too. Both take curves as short straight pieces (`flatLines()`, 12 a side). A closed one can have several outlines (`starts`: `ringsOf()` takes them apart, `joined()` puts them together), and one inside another is a hole when it goes round the other way: SVG's nonzero rule, in `onPath()` too. A path has the box's handles and turning, fill swatches when closed or a line's colours when open, and no text, type buttons or writing. 
- **Pen tool** (`B`, `usePen()` in `src/client/usePen.ts`): a `DrawHandler`, like the highlighter's, so a press never reaches the items, and a second finger cancels only the point being placed. A press adds a point; dragged more than `PEN_SLOP` (4) screen pixels, or 12 for a finger, it curves the line through that point, with a handle that way and one back (`withPoint()`). `penTarget()` in `canvas/pen.ts` says when it closes the shape (on the first point) or ends the line (on the last), within `PEN_REACH` (10) screen pixels, or 22 for a finger. What's drawn so far is `penPath` (state, to draw it) and `penDrawn` (a ref, for the handlers). `PenPreview` in `canvas/Pen.tsx` draws them in the overlay, and moves the line to the pointer without React (`aim()`, from the handler's `hover`). `finishPen()` sends one `shape.create`. Choosing another tool ends the line through `leavePen`, so nothing drawn is lost. The points aren't sent before then, so others see the shape when it's done.
- **Changing points:** `PointEditor`, also in `canvas/Pen.tsx`, over the items: a handle on each point, and one in the middle of each side at least `SIDE_MIN` (44) screen pixels long. The points are where they're seen (`seenOutline()`, turned with the shape); `throughPoints()` works out the box and points again, moving the middle the shape turns about so that no other point moves. While dragged, the shape shows it through `shapePreview`; letting go sends one `shape.update` with the points and box, one undo step. The server records that as `shape.edited` only, and leaves pinned comments where they are. `pointEdit` in `App.tsx` is the shape and the point picked. **Close shape** and **Open shape** send `closedFields()`, with `closedOutline()`: opening a curved shape takes away the closing side's curve, and what it added to the box.
- **Curves:** the picked point's two handles are shown when it has them; `withHandle()` turns the other one along while they're in line, unless Alt is held. A point added on a curve cuts it in two exactly (`withMiddle()`), and deleting one stretches its neighbours' handles across the gap (`withoutPoint()`). Each works within the outline that the point is in (`ringAt()`); a hole goes with any of its last three points. **Make smooth** and **Curved point** (`curved()` in `canvas/pen.ts`) work the handles out with `smoothHandles()`: along the circle through the point and its two neighbours, as long as that circle's arc needs. They're worked out once and stored: moving a point later takes its own handles along and leaves its neighbours' as they are.
- **Frames:** below.
- **Not yet:** curves, and drawing a shape by dragging out its size. See the Canvas Comment project's `spec-design-primitives.md`, step A.

### Frames

A frame is a shape (`type: "frame"`) that holds the items inside it. `src/shared/frames.ts` works that out from the items' boxes, the same for the app and the item tools. Only where frames overlap is anything stored.

- **What's in one** (`framesOf()`): an item whose middle is inside, and that's no bigger than the frame either way. A frame that cuts off what sticks out, without a layout, also holds something larger, but not another frame. With several, the smallest frame has it, so frames can be in frames; only in larger ones, so never in each other. `frameContents()` lists everything in each, inner frames' items included.
- **Where frames overlap** (`DECISIONS.md`, 180), an item stays in the one it was in until it's moved itself. A frame inside its own can take it, as one that's drawn round some items does. `layOnce()` in `autoLayout.ts` settles it after each change, and a frame keeps an entry without a size in `ownSizes` for each item that places alone would give to another. One with an entry for itself lies in a larger frame but isn't in it. An entry counts only while the item is inside the frame.
- **Layers:** `byLayer()` in `src/shared/layers.ts` puts frames under all other items, larger ones first, whatever their `z`. So what's inside always shows, and what you see in a frame is what it holds. A frame has no **Arrange**, and `arrangedZ()` and `groupZ()` pass frames over.
- **Moving** one (`moveFrame()` in `App.tsx`): `carried()` adds a move for everything in it, and `shiftItems()` sends them as one `items.update`, so it's one undo step that puts back exactly what moved. While dragging, the items' elements are moved with `shiftElements()`, as for several selected items. A selection with a frame in it carries that frame's items too. Resizing moves nothing else.
- **Drawing:** a `div` with its fill, or the theme's card colour, and its name above, in letters that grow with its width (`frameNameSize()`). Dragging the name works too, for a full frame. With any tool but **Select** and **Comment**, a frame lets the pointer through, so the tools work inside it as on the canvas.
- **Adding:** the **Frame** tool (`F`), 800 × 600 (`FRAME_DEFAULT_SIZE`), or **Frame them** with several items selected (`frameGroup()`), two grid squares larger all round.
- **Selecting:** a Shift + drag that starts in a frame draws the rectangle there, and takes a frame only if it encloses it (`encloses()`), so what's in it can be chosen. Shift + click still adds the frame.
- **Cutting off what sticks out** (`clips`, off unless it's set; `DECISIONS.md`, 187): `cutsOf()` in `canvas/cuts.ts` gives each item the part of the canvas it shows in (`Region`: a box with round corners, inside the frame's outline), from every such frame round it. `Cuts.tsx` turns those into a style sheet with a `clip-path` for each item's element, turned back if the item is turned, so no kind of item knows of it, and what's cut off takes no clicks. Items well inside get none.
  - **Shown whole:** what's selected or pressed. What's in a selected frame is still cut off by that frame, not by those round it. For the thumbnail nothing is selected.
  - **While a frame is resized,** `showResizing()` tells `Cuts` its size without going through `Board`.
  - **Elsewhere:** items get the region as `within`, for the map, the canvas's bounds and thumbnail (`shownBox()`), and what a comment is pinned to (`itemAt()`). A hidden frame cuts nothing off.
- **Deleting** one with something in it asks whether to delete that too.
- **Download** in the bar (`DownloadFrameMenu`) opens a menu: **Download as image**, **Download as HTML** and **Copy HTML**, all `downloadFrame()` in `App.tsx`.
- **Download as image**: `captureFrame()` in `thumbnail.ts` copies the frame's element and those of `contents` with `modern-screenshot`, as thumbnails are (`copyLayer()`), cut to the frame's box. Everything else in the items layer is filtered out (the items lie in wrappers of `CopyDrag`, so a wrapper is kept for what's in it), and so are names (`[data-frame-name]`), the selection's ring and handles, and widgets' search boxes (`[data-control]`). The theme's hairline round a frame without an outline is made transparent in the copy. `imageScale()` in `frameImage.ts` gives 2 pixels to a world unit, or less so it stays within 4096² pixels (iPhones' limit) and 8192 a side. 3D models and widgets' canvases draw themselves at that scale for it, whatever the zoom: `registerSnapshot()`'s function takes the `scale`. `saveFile()` opens the share sheet on touch devices that can share files, else downloads.
- **Download as HTML** and **Copy HTML**: `frameHtml()` in `src/shared/frameHtml.ts` writes the page, with nothing from the browser, so the server can use it too.
  - **What's in what** comes from `framesOf()`, and the order in a layout from `inOrder()`, as for the layouts themselves. What's shown in a hidden frame goes in the frame round that.
  - **A layout becomes a flexbox:** the same direction, gap, padding, wrapping and places. An item's width in a row is its `flex-basis`, so rows get narrower with the window; up to 640 pixels they go on in a new line. Heights are least heights, so text that needs more room gets it. The size an item had before it was stretched (`ownSizes`) is its least height in a row.
  - **In a frame without a layout,** each item is `position: absolute`, and the frame gets no narrower than what shows in it.
  - **A frame that cuts off what sticks out** has `overflow: hidden`, and its outline as a `border`, which that stays inside.
  - **Another frame's outline** is an inset `box-shadow`, which takes no room, as on the canvas. The theme's hairline round a frame without one is left out, for frames in it too: it shows where a frame is on the canvas, and isn't part of the design.
  - **Lines and freeform shapes** are SVG, stretched with their box while the line keeps its thickness.
  - **Safe:** text and names are escaped, and colours are checked again, as they're written into the style sheet.
  - **Pictures** are fetched and put in the file as `data:` addresses (`dataUrl()`). `leftOut()` says in the menu what isn't in the page.
  - **Copy HTML** gives the clipboard a promise in the press itself, which Safari needs.
- **Tests:** `frames.test.ts`, `layers.test.ts`, `cuts.test.ts`, `frameImage.test.ts`, `frameHtml.test.ts`, `clips.test.ts` on the running server, and `browser-tests/frames.test.ts` and `clips.test.ts`.

### SVG files

An SVG file that's chosen, dropped, or pasted as code (`looksLikeSvg()`) goes to `addImages()` like a picture, which asks `readDrawing()` in `src/client/svgReader.ts` for shapes first. The file is never kept or shown to anyone, only the shapes read from it. Why: `DECISIONS.md`, 184.

1. **Laying it out:** as with [web pages](#web-pages), in a hidden frame without scripts (`inHiddenFrame()`), where a policy lets it load nothing at all. So its style sheets, classes, transforms and nested drawings count without any code for them here. It's laid out at the size it gets, so `getScreenCTM()` says where each part goes. What each `<use>` shows is copied into its place first, as a browser draws it where it can't be read.
2. **Reading it** (`Reader`): every path, rectangle, circle, ellipse, line and polygon that's seen. `readPath()` in `src/shared/svgPath.ts` reads all of a path's commands into the points and handles of a freeform shape; arcs become curves of at most a quarter turn. The even-odd rule is turned into the nonzero one by the way round each outline goes (`asNonzero()`).
   - **A rectangle or ellipse stays one** if its sizes are whole numbers, as those of plain shapes are. Others are freeform.
   - **A straight gradient** between two colours becomes a fade (`gradient()`): its line is put through all transforms and found again over the shape's box (`wayThrough()`). Stops that lie on the way between the two don't matter.
   - **Fill and outline are one shape** when both can be: a see-through outline, or one that isn't closed, is a line of its own.
3. **Adding it:** one shape by itself, or a frame with nothing behind it (`fillOpacity: 0`) that holds them, and resizes them with it (`scales`). When a part sticks out of the drawing by more than a hair, the frame cuts it off (`clips`), as the file does. One message, so one step for Undo.

**When it can't be shown as it is,** `readDrawing()` says what the file has (`Unreadable`), and it's added as a picture with a notice: a round gradient, one of several colours, a pattern, text, a mask, a clip that cuts something off, an effect, dashes, arrowheads, parts that are see-through together and overlap, parts cut off at the edges whose middle is outside (they wouldn't be in the frame), a line over 40 wide, more than 1,000 points in one part or 200 parts. A clip round everything, as design apps write, cuts nothing off and doesn't count.

**Known limits:** lines have round ends and corners here, whatever the file says. Black, which is also what a file without colours gets, stays black on a dark canvas.

**Tests:** `fade.test.ts`, `svgPath.test.ts`, `path.test.ts` and `pen.test.ts` (several outlines), `holes.test.ts` on the running server, and `browser-tests/drawings.test.ts`. When it was made, 6,325 free icons, logos, flags and tail fins were read, and the pictures of their shapes compared with the files': 9 stayed pictures, and the ones that differed most, looked at by eye, differed only by a hairline or by their line ends.

### Web pages

**Add a web page** (`WebPageDialog`, from the Frame tool's bar: an address, a file or code), a dropped `.html` file and a pasted page's code (`looksLikePage()`) all end in `addPage()` in `App.tsx`. The page is read in the person's own browser, and the server only fetches what a browser may not read from another website: the code of a page at an address, and pictures (`DECISIONS.md`, 172 and 173).

**From an address:** `pageAt()` in `webPage.ts` asks the server (`POST /api/pages/fetch`, `fetchPage()` in `pictureFetch.ts`), while the dialog is still open, so a wrong address can be corrected there.

1. **Laying it out** (`readPage()` in `pageReader.ts`): the code goes in a hidden `<iframe>`, as wide as a computer's window or a phone's (`PAGE_WIDTHS`). A page whose one part has a larger `max-width`, as a frame's page has, is read that wide.
   - **Nothing on it can run:** the frame's `sandbox` allows no scripts, and a Content Security Policy put first in it allows only styles and pictures. Either would do. Scripts, frames and `<meta http-equiv>` are taken out as well. The frame has this site's origin, which is what lets the app read it, so a page that could run a script could act as the person: never add `allow-scripts`.
   - **Short addresses,** such as `/logo.png`, start from the page's address, or else from the one it gives as its own (`<link rel="canonical">`), along with its `<base>`. With neither they go to `nowhere.invalid`, not to this app.
   - **Animations** are at their end, so what fades in is seen.
2. **Reading it** (`Reader`): goes through the elements and lists the boxes, texts, pictures and drawings that are seen (`PageNode`), with colours mixed with what's behind them. A box whose own background is see-through keeps that beside the mixed one (`clear`), which is still needed to tell whether anyone sees it; one that's see-through as a whole (CSS `opacity`), and see-through borders, are only mixed. A background that's one straight fade between two colours is kept too (`readFade()`); any other gradient is one colour, the one it is on the whole (`middleOf()` in `gradientPainter.ts`: the browser paints the background in 24 by 24 points, by way of an SVG with a box in it, and the points are averaged). Before that, all text gets the app's own font, normal letter spacing, a whole font size and the nearest of a canvas's three weights, so lines break where they will on the canvas.
   - **Text's width** is measured in 64ths, and rounded up (`widthFor()`): a hair too narrow, and its last letters go to a new line.
   - **Text** is one piece for all that's in a sentence, in the look most of it has. Links with room between them, as in a menu, are each their own. A list item's bullet or number is part of its text.
   - **Words with a gradient in them** (`background-clip: text`) get the colour that is on the whole (`inkOf()`), and have no box.
   - **Icons that are a mask** (`mask-image` over a plain colour, `iconIn()`) are pictures in that colour. A mask on something with content is left out.
   - **Soft glows** (`glowIn()`: an empty box whose background a gradient cuts, `mask-image` again) are pictures too, painted by the browser from an SVG with that box in it (`glowDrawing()`). One that's under 10% solid is left out: it's hardly seen, and a canvas holds 200 pictures.
   - **Turned pictures** (`transform: rotate()`): a canvas's pictures are always upright, so the turn is made in the picture (`turnedAbout()` in `webPage.ts`), before it's cut.
   - **Colour filters** (`filter`, on a picture or on what it's in) and see-through pictures: `source()` notes them, and the pixels are changed when the picture is kept. Boxes and text don't follow filters.
   - **Text for screen readers only** (cut to a pixel) and what's hidden are left out.
   - **What's behind and on top** (`z-index`): items lie in the order they're read. What the page puts behind other things goes first in the element it can't be lower than (its stacking context, `element()`), and what it puts on top goes after what follows it in the same element, unless something in that is as high. More than that isn't followed.
   - **Drawings** (SVG) become pictures, with their looks written on them. Those from **Download as HTML** become the lines and freeform shapes they were (`readPath()` in `svgPath.ts`).
3. **Making items** (`pageItems()` in `src/shared/pageItems.ts`, which knows nothing of browsers): a box with things in it is a frame, one with only a text in its middle is one shape, and one nobody would see is left out. What a page cuts off is below. What lies over a picture that comes before it (`overPictures()`) is never a frame, since frames are under everything else and the picture would cover it: it's a box with its content on top.
   - **What the page cuts off** (`overflow`, and round corners; `cutOff()`): a box that's a frame people see cuts it off itself (`clips`), when that would show. Otherwise its pictures are cut (`PictureCut`), and so is one with round corners of its own: it stays one item that can be dragged, without a frame round it that nobody sees. When something from elsewhere on the page would be in the frame and lose a part, such as a label over a card's corner, the pictures are cut instead (`withoutStrangers()`). The page's own frame does the same at its sides. `src/shared/region.ts` works out what's left, as for frames.
   - **Layouts are tried, not guessed:** `foundLayout()` tries the likely directions, spaces and places with `layOut()`, the code that will lay them out, and keeps the first that leaves everything within 2 units of where it was. Then the whole page is laid out at once, and any layout that would move something goes. The rest stays in exact places.
4. **Naming its colours** (`Reader.named()`, then `pageColours()` in `src/shared/pageColours.ts`): each of the page's variables that's a colour gets one nobody else has, and the elements are looked at again to see which use it, by a detour or not (`--button: var(--brand)`). A colour gets the name of the variable most of its places use, one that says what it's for before one that says how it looks, in words: "Page background" for `--ds-page-bg`. Names in `rgb()` or `hsl()` as bare numbers count too. Colours mixed with what's behind them don't.
5. **Pictures** (`newPage()` in `webPage.ts`), four at a time: one in the page itself goes up like any picture, and one on a website is fetched by the server (`POST /api/images/fetch`), since a browser may show it but not read it. One that fills a box is cut to the box's shape, and to what the page shows of it, with see-through round corners (`cropped()`). Then come its colours (`painted()`): a mask's, and the page's filters, which `src/shared/colourFilter.ts` works out, since Safari's canvas has none. A drawing (SVG) at a link comes back as code, since the server never keeps one: `sized()` makes it as large as it's shown, twice as sharp, and `prepareImage()` draws it by way of an `<img>`, where no scripts run and nothing else is loaded. A grey box takes the place of one that fails.
6. **Adding them:** `createItems()`, in one message with the names that are new to the canvas, so it's one step for Undo, and beside what's there already. `withPageNames()` uses the canvas's own name where it has the same one, or the same colour. Where its value is another, the page's frame gets the page's as its own (`ownColours`).

**Known limits:** a picture that's cut can't be shown whole again. Round corners in percent on one that isn't square are parts of a circle, not of an ellipse, a picture's own border isn't kept, blurs aren't, nor are mirrored pictures, a mask or filter in an SVG on the page (`url(#…)`) isn't followed, and shapes from CSS `clip-path` aren't cut. Frames lie under everything else on a canvas, so a bar that stays over the page while it scrolls doesn't cover lines under it. Text people see in a wider system font than the adder's can break differently. A colour put together from several variables, as Bulma's buttons are, gets a name only if a variable called primary, secondary, accent or brand has that colour. A colour that a part of the page sets again for itself, as in a dark section, gets none.

**Tests:** `pageItems.test.ts`, `svgPath.test.ts` (`readPath()`), fetching pictures and pages in `pictureFetch.test.ts` and `server.test.ts`, and `browser-tests/webPage.test.ts`, where a hostile page can't run anything, a frame saved as HTML comes back the same, where pages that do what real websites do are compared as pictures with what they become, and where short words in many sizes stay on one line. `colourFilter.test.ts` has the colours that Chrome gives for the same filters.

### Auto-layout

A frame's `layout` (`{ direction, gap, padding, align, length, justify, wrap }`, or null) keeps what's in it in a row or a column, or in several lines when it wraps. The server works out the places, so every browser and assistant sees the same.

- **When:** every message that can change items (`CHANGES_ITEMS` in `index.ts`) and every item write of the tools (`MCP_WRITES`) runs in `withLayouts()`. It notes where the canvas's items are, makes the change, then `relayout()` applies what `layOut()` says with `applyItemChanges()`: saved and broadcast, pins moved, no line in the history. On a canvas without frames it does nothing. Changes to a canvas run one at a time, in the order they came (`InTurn`, `DECISIONS.md` 163), so none is worked out from items another is still moving.
- **What `layOut(before, after, joins, homes)` does** (`src/shared/autoLayout.ts`, pure): finds what's in each laid out frame, orders it, works out sizes with `Solver`, and places everything from the outside in. `Solver.size()` says how big an item is on its own, or given a width or height by the frame round it, since an outer frame's size depends on the inner ones' and the other way round.
- **The order isn't stored.** Items that stayed keep the order they had `before`, whatever their new sizes. One that was moved, added or brought back goes where it would start nearest to where it is now, so putting it back where it was is exact. In a frame with a fixed length, each place in the order is tried (`placeFor()`), since a new item moves the others.
- **Homes:** something else may lie where undo puts an item back, such as an inner frame that moved up. `Homes`, one per canvas in the server's memory (`layoutHomes`), remembers the frame and place in the order of items that were moved or deleted, by the exact place they lay in. For a frame that's moved it remembers all that was in it, in order. It also has where all frames were (`apartFrom()`), so an item put back beside one isn't taken in, and what a frame took in when it was dropped on it (`taken`), which goes back when the frame does.
- **What's in it:** as for any frame, and also an item that outgrew it, one dropped where the next would go (just past the end), and one an assistant put in by name (`joins`).
- **Size:** along the layout, the frame fits what's in it (`length: "fit"`) or keeps its own (`"fixed"`), longer only if it must be; across, it grows for what needs the room, and gets its own size back when that leaves (`Homes.grown`). A wrapping frame is always `fixed` along, and fits its lines across. An empty frame keeps its size. A new laid out frame an assistant gives no width or height starts as small as its padding (`newFrameSide()`).
- **Stretching:** `align: "stretch"` across, and `justify: "stretch"` along a fixed length, in even shares. Only what `canStretch()` allows (boxes, text and frames that aren't turned), down to 40 units or what a frame needs for its contents. A frame grows once for a wider item that's put in it, and after that the item follows the frame.
- **Own sizes:** the frame's `ownSizes` has the size each stretched item had, on that side only, set by `relayout()`. An entry without a size is an item it keeps where frames overlap. An item no longer stretched, for any reason, gets it back. A copied canvas has them too, a pasted frame doesn't. A section an assistant makes in the frame has none other, and keeps the size it's given.
- **Highlighter strokes** are `loose`: they're in the frame, but not placed.
- **Undo:** `frame.layout` moves everything in the frame, so its undo step (`layout` in `undo.ts`) has their places and the frame's size, which the server puts back first. For an assistant, what the layouts moved is part of its change (`keepLaid()`).
- **Layers panel:** `flowOrders()` gives the order to list, and `shiftToIndex()` how far to move an item to another place in it.
- **Tests:** `autoLayout.test.ts`, with thousands of random pages that must settle at once, stay whole when they're dragged over each other, and undo exactly; `frameOverlap.test.ts` on the running server; `browser-tests/frames.test.ts`.

### Components

A frame with `component: true` has **linked copies** that follow it. A copy's items are ordinary items of the same kinds, so selecting, commenting, layers, the map, thumbnails and the assistants' tools work on them as they are. The link is on the copy's frame: `copyOf` is the component's id, and `parts` says which of its items stands for which of the component's, and what each has of its own.

- **Following:** `withLayouts()` in `index.ts` runs `followOriginals()` after the layouts. `followed()` in `src/shared/components.ts` compares a component with one copy and says what to add, change and delete. It goes by how things are now, not by what changed, so two people's changes can come in any order, and running it again changes nothing. All copies are changed in memory at once, then saved in one write and sent in one message, `items.change`.
- **One in another:** a component can have linked copies of others in it. What's in such a copy is part of the outer component, so the outer one's copies get ordinary items for it, not copies of copies. `inOrderOfUse()` has the inner component's copies follow first. A component in itself, by a detour or not, is refused (`loops` in `componentsOn()`); one that comes about by resizing is left out.
- **Then the layouts again:** a copy that got larger makes room in a layout round it. Layouts and following take turns until nothing changes, at most `FOLLOW_ROUNDS` times.
- **What's in a component** (`componentsOn()`): every item that lies in it, of any kind, as for any frame. Left out: another component that lies in it, with what's in that, and a 3D model that's still being made, which copies get once it's done.
- **A copy's items stay its own,** whatever lies on or under them: `withLinks()` gives each a `holder`, which `framesOf()` goes by. It also takes the layouts of copies away, since their places come from the component, and stops a layout round a copy from stretching it. `follows` keeps the layout for `flowOrders()`, so the layers panel lists a copy in the component's order.
- **An item keeps its id** while the component has what it stands for, and when that comes back, so its comments stay. Its layer order among the copy's items is the component's too.
- **Own words and colours** (`OWN_FIELDS`, by kind: also a checklist's tasks, so ticks in a copy are its own): `keepOwn()` marks a field as an item's own as soon as it's changed, before anything is saved, and `ownAfter()` takes the mark away when it's the same as the component's.
- **A width of its own** (`w` in `parts`): for a copy of a column, or of a row with a fixed length (`widthRefusal()`). `asWide()` runs the component's layouts as if it were that wide, and the copy gets those places and sizes. Nothing in the component changes.
- **What a copy refuses:** `trespasses()` finds changes to a copy that only the component can have, for people's messages (`editsOf()`) and for the tools. When the component has gone, the copy takes them, and is detached for good, so bringing the component back overwrites nothing.
- **Room:** `requireRoomToFollow()` works out beforehand what copies would get from a change, and refuses it when that's more than there's room for. Where it can't tell, `followed()` adds what there's room for, and the rest with a later change.
- **In the app** (`useComponents.ts`): `useLinks()` has what's linked to what. Dragging anything in a copy moves the copy: `CopyDrag.tsx`, round all the layers, sees the pointer before the items do, so no kind of item needs to know about copies (`whole()` does the same for a selection). `ComponentButtons.tsx` has the buttons in the options bar and the mark. The layers panel lists the components (`list`), and adds a copy in the middle of the view or the next free place to its right (`inView()` in `App.tsx`).
- **Pasting:** `copyOf()` in `clipboard.ts` notes which frames are linked (`links`) and what a linked copy brings itself (`covers`). On the same canvas those are added with `component.copy`, and the rest with `items.create`: two undo steps when both are there.
- **Undo:** what follows is in nobody's list, as undoing the change makes the copies follow back. A change to a copy's words is undone with `component.own`, which also puts back whether they were its own (`own` steps in `undo.ts`, `followAgain()` for assistants). Undoing or redoing the adding of a copy takes all it has by then (`wholeCopies()`).
- **Speed:** with 50 copies of a 19-item component (969 items), a changed text reaches another person in about 30 ms, and all 18 items moved at once in about 70 ms (430 KB before compression), on the machine the tests ran on.
- **Tests:** `components.test.ts`, with thousands of random changes that must leave every copy like its component and undo exactly; `componentMessages.test.ts` on the running server; `browser-tests/components.test.ts`.

### Named colours

A canvas has a list of named colours (`colours`), and a shape's fill, outline and text colour can each come from one. A frame can have values of its own for them. Why it's like this: `DECISIONS.md`, 176 and 177.

- **Shapes keep their real colours:** `fill`, `stroke` and `textColor` are what's drawn, and `fillName`, `strokeName` and `textColorName` say where they come from. So drawing, pictures, the map, the assistants' tools and older code need to know nothing of names.
- **Following:** `withLayouts()` in `index.ts` runs `followColours()` at the end of every change, once layouts and linked copies are done, as it goes by where things are. It gives each shape the colour its names have now (`recoloured()` in `src/shared/colours.ts`), by how things are and not by what changed. So a shape that was deleted, pasted or undone is right too. What follows has no line in the history, and isn't a change by anyone.
- **A frame's own values** (`ownColours`): `coloursAt()` gives the named colours with the values they have for an item, those of the nearest frame that has one, or the canvas's. The frame's own fill and outline take them too. So an item that's dragged into another version of a page gets that version's colours.
- **Losing a name:** `offNames()` takes a shape off a name when it's given another colour. Giving back the same one, as an assistant does with a whole style, doesn't.
- **Deleting a name** leaves its id on the shapes, where it counts for nothing. That's all undoing it needs.
- **In linked copies** a colour and its name are one thing: compared by the name when there is one (`sameField()`), and a copy's own together (`withNames()`). A copy in a frame with values of its own rightly looks different from its component, and comparing the colours would have the two overwrite each other forever. A copy can have values of its own for its whole frame, not for frames in it.
- **In the app:** `ColourChoice.tsx` has the colours to choose from in the shape editor, with **Name this colour**. `ColourList.tsx` is the list in the layers panel, where they're changed. The options bar shows the first few, as squares. `FrameColours.tsx` has a selected frame's own values, for the names used in it. **Change Brand…** goes to where the shape's colour is set: that frame (`settingFrame()`), or the list.
- **Undo:** the steps `colour` (it's there, like this) and `colourDelete`. A shape's own steps have each colour with its name (`withBothOfColours()`), and one from the same name counts as unchanged, whatever it looks like by then. A frame's own values are undone one by one, so someone else's in the same frame stay.
- **Coming with items:** a web page brings names for its colours in `items.create` (`colours`). `items.delete` takes those along that nothing uses any more, and `items.restore` brings them back (`withBrought()` and `withoutUnused()` in `src/server/colours.ts`). They have no line in the history of their own.
- **Pasting** on another canvas takes the name there with the same words and value, or none (`itemsFor()` in `clipboard.ts`). A frame's own values go along for those names.
- **Assistants** set and use them by name: [MCP endpoint, Named colours](mcp.md#named-colours).
- **As a web page,** they're variables: `:root { --brand: #c2410c; }` and `var(--brand)` (`Palette` in `frameHtml.ts`). A frame with values of its own sets them again in its class, which CSS then applies as the canvas does.
- **Tests:** `colours.test.ts`; `components.test.ts`, whose random changes name, change and delete colours too, and give frames their own; `pageColours.test.ts`; `colourMessages.test.ts` on the running server; `browser-tests/colours.test.ts` and `webPage.test.ts`.

### Layers panel

`LayersPanel.tsx` (`P`, or the button at the end of the zoom controls, `InfiniteCanvas`'s `controls`) lists every item, front first, with what's in each frame under it. The list is worked out by `layerRows()` in `layerTree.ts`.

- **Hidden and locked** items are two lists on the canvas ([Data model](data-model.md#canvas)), changed with `items.flags` through `changes.setFlags()`. `flagTargets()` says which items an eye or padlock changes: the row's, or the whole selection if it's in it, and what's in any frame among them. So hiding a frame marks each item, and one dropped there later isn't hidden.
- **Hidden:** `Board` keeps everything in `live`, and only what's shown in `rt` (`useShown()`), so hidden items are in no layer, map, thumbnail or selection. `everyItem` and `framed` have them, so a frame still carries them.
- **Locked:** each layer passes `readOnly` to a locked item. All but videos and widgets also get `data-locked`, which lets the pointer through (`styles.css`). Rectangles, **Select all** and Shift + click leave locked items out. One selected in the panel shows **Unlock** instead of its options.
- **Order:** `placedZ()` in `src/shared/layers.ts` gives the new `z`s to put an item right over or under another, usually only its own; `dropPlace()` allows only places in the same frame.
- **Tests:** `layerTree.test.ts`, `layers.test.ts`, `flags.test.ts`.

## 3D models

There are two kinds: the templates' fixed models (`Model3D.tsx`, below), and models from the **model library** that people add (`LibraryModel.tsx`).

### The model library

- **The models** are listed in `MODEL_ASSETS` (`src/shared/modelLibrary.ts`, no imports, so Node scripts can read it): 50 in six categories, each with a name, a line about it, search words, and the colour and finish a new one gets. Furniture also lists its `parts` (`ModelPart`: an id, a name and the material a new one gets), which take materials from `MODEL_MATERIALS` (below) instead of a colour and finish. Each is a glTF 2.0 binary file, `public/models/<id>.glb`, the open format other 3D apps read, served as a static file and cached.
- **Making them:** `npm run model-assets` (`scripts/model-assets.mjs`) builds each with three.js in Node (lathes, extrusions, tubes along curves, parametric surfaces, polyhedra), merges vertices, centres it and scales it to fit a sphere of radius 1.5, then writes the GLB itself (`toGlb()`: positions, normals, 16- or 32-bit indices and one PBR material; faceted models keep flat normals). Furniture is built in `FURNITURE` from rounded boxes (`RoundedBoxGeometry`), rods and lathes, a list of pieces for each part; `fit()` centres and scales the parts together, and the file has one mesh with a primitive per part, each with its own material named by the part's id, in the part's default material. A model with parts is drawn with materials whatever the file's colours, so other apps see the defaults. Nothing else is needed: three.js's `GLTFExporter` wants a browser. `--check` only checks every model builds. About 4.6 MB for all 50; a page loads only the ones on its canvas.
- **Pictures:** `npm run model-previews` (`scripts/model-previews.mjs`) renders each GLB in Chrome, with the canvas's lights, to `public/models/<id>.webp` (240 px) for the library. Rerun both after changing a model; `modelLibrary.test.ts` fails if a model's files are missing or extra, or if `public/asyncapi.yaml` lists different ids.
- **One renderer for all:** browsers allow about 16 WebGL contexts per page, and a canvas can have 100 models, so `modelScene.ts` keeps one `WebGLRenderer`, scene (a `RoomEnvironment` for reflections, a hemisphere light and a key light) and camera. Each model is a `ModelView` drawing into its own 2D `<canvas>`: it renders its mesh into the corner of the shared WebGL canvas, then copies it with `drawImage()` straight away, before the frame is shown. Models stand still, so a model is drawn only when it's built or its look, orientation or drawing size changes: there's no animation loop. `ModelView.set()` rebuilds the mesh only when the colour, finish, materials, wireframe, explosion or shape changed; a new orientation only turns the mesh and draws again.
- **Resolution:** as `Model3D`, the drawing is `devicePixelRatio × zoom` rounded up to a power of √2, read from `SettledZoomContext` (`world.ts`, given by `InfiniteCanvas`) so it changes once a zoom ends, not on every frame. At most 2048 pixels a side (`MAX_DRAW_SIDE`), an exploded model's bigger drawing included.
- **Loading:** `GLTFLoader` loads each library model once a page; models sharing it share its geometry. Until it has loaded, a `[data-loading]` placeholder shows, which the thumbnail capture waits for.
- **Colour and finish** are a `MeshStandardMaterial` per model (`materialFor()`, matching `FINISH_PBR` in the script): metal is metalness 0.9, glow emissive.
- **Wireframe:** with `wireframe`, each of the mesh's materials draws with three.js's `wireframe` on: the triangles' edges as lines one device pixel wide, lit and coloured as the solid model. It's part of the look, so turning it on or off rebuilds the materials, not the geometry.
- **Parts and materials:** `load()` joins a file's primitives into one geometry (`joined()`), a group for each part, with the parts' ids (their glTF material names) in order. The mesh then gets an array of materials, one per group, from the model's `materials` (`partMaterial()`: the material's colour, roughness and metalness, and a `MeshPhysicalMaterial` clear coat for leather, lacquer, polished wood and stone). One geometry keeps reshaping working: `reshapePositions()` moves every part together, so they stay joined, and `shaped()` copies the groups. A material's colour is converted to linear twice, as the library's files store colours, so it reads as its swatch under the canvas's bright lights rather than washed out.
- **Reshaping** happens in the browser: `reshapePositions()` (`reshape.ts`, tested) moves each vertex by its height t (0 at the bottom, 1 at the top): pinch scales its distance from the upright axis by 1 − pinch × (t − 0.5) × 1.6, bulge by 1 + bulge × sin(πt) × 0.8 (each at least 0.05, so it never folds through the axis), twist turns it by twist × (t − 0.5), then stretch scales each axis. The result is centred and fitted back into radius 1.5, so it always fills its frame; normals are recomputed. The server only stores the six numbers.
- **Exploding** happens in the browser too, after reshaping, so pieces keep their reshaped forms. `findPieces()` (`explode.ts`, tested) splits a model into pieces once per library model (cached on its `Source` by `piecesOf()`): a union-find over the vertices, joining each triangle's corners, and vertices at the same place (to 1/10,000) within the same group, so a box with split edges or a lathe's seam stays one piece, but two parts never join. A piece is therefore a part (a group, one material) or a bit of one that doesn't touch the rest (each of a chair's legs): 10 for the dining chair, 19 for the double helix. A model that comes out as one piece (most basic shapes, polyhedra, knots) is split into faces instead by `findFaces()`: each face is grown from the first triangle not yet in one, across shared edges, taking in triangles that face within 40° (`FACE_ANGLE`) of that first one, by their own normal or by the average of their corners' shading normals (a twisted column's thin triangles zig-zag though its surface is smooth; a hard edge's shared vertices have normals halfway between its sides). Flat-sided shapes come apart into exactly their sides (a cube 6, a dodecahedron 12), curved ones into patches (a sphere 26, a torus 54), tubes into many (the spring 365). Faces share vertices, so `findFaces()` also returns `split`: a copy of each vertex for each face it's in, and the triangles renumbered in the same order (groups keep their ranges); `splitGeometry()` builds that geometry from the reshaped one before exploding, so it's shaded exactly as before. Faces are thin shells, so an exploded-by-faces model is drawn double-sided, its insides showing through the gaps. `explodePositions()` moves each piece by `explode × 1.5` (`EXPLODE_SPREAD`) times the offset of its bounds' centre from the model's, so the layout is kept and far pieces go furthest. Pieces within 2% of the model's radius of its centre wouldn't move, so all but the largest go up and down the y axis in turn (a planet out of its ring). The result is fitted back into radius 1.5 (`fitted()`, shared with reshaping), and `explodePositions()` returns `grow`, how many times further the exploded model reaches from its centre than before. `ModelView.fit()` draws it that many times bigger, so the pieces keep the size they had together: the canvas is `grow × 100%` of the frame, pulled up and left by a negative margin of `(grow − 1) × 50%` (a margin in % is of the width, which is the height too) so it stays centred, and spills out of the frame. Doing this in `ModelView`, not in React, sets the canvas's size in the same frame as the drawing, so a new explosion never shows for a frame at the wrong size. The frame (selection, resizing, the stored `w` and `h`) doesn't change, and the canvas has `pointer-events: none`, so the spilled drawing doesn't cover what's under it: the model is picked by its frame. `exploded()` gives the mesh a geometry with the new positions and copies of the normals (moving doesn't turn them), index and groups: copies, because disposing a geometry frees its attributes' GPU buffers, which other models of the same library shape still draw with. `pieceCount()` tells the editor how many pieces there are and whether they're faces ("6 faces"), importing `modelScene.ts` lazily as `LibraryModel` does; with one (a single flat face), the **Distance** slider is disabled. The server only stores the number.
- **One part on its own:** a model with `part` set draws only that part. `partOf()` makes, once per library model and part (a `WeakMap` on its `Source`), a geometry of that group's triangles only, its vertices renumbered, centred and fitted into radius 1.5 like a whole model, so the part fills its frame; it's then reshaped, pulled apart (its own pieces: a stool's legs) and drawn like any model, with the one part's material. `ModelView.set()` loads again when the part changes, as when `assetId` does. A model with `piece` set draws only that piece of its part: `pieceCorners()` finds the part's pieces with `findPieces()` (the order the library's `pieces` counts), and `pieceOf()` makes that piece's triangles a geometry of their own the same way (`subsetOf()`, shared with `partOf()`; `shownOf()` picks what a model shows).
- **Taking apart:** **Extract parts** (a whole model) or **Extract pieces** (a part made of several) in the editor sends `model.extract` with a frame for each part or piece, worked out in the browser so each part comes out the size it was. `partPlaces()` takes the model's geometry as drawn (`geometryFor()`, shared with `build()`: reshaped, then exploded), and for each part (its group's triangles) or piece (`pieceCorners()`: reshaping and exploding keep vertex numbers, so they still apply) finds its bounds' centre and its reach from it (as `fitted()` measures), turns the centre by the orientation and projects it with the models' camera (`newCamera()`), allowing for an exploded model's bigger drawing (`grow`). The part's frame is `reach / 1.5 × grow` times the model's, scaled for how much nearer or further than the centre it is. `layoutParts()` (`extractLayout.ts`, tested) turns those into world frames: each part at the height it was, side by side from left to right as they were (the library's order when level), 8% of the frame apart (at least 16), the row centred on the model, sizes within the limits; if the row would cover another model's frame (the canvas's other models, passed by `Board`), it moves down by its own height at a time until it doesn't (at most 20 rows), so a part's pieces don't land on the parts beside it. Once the server has made them, `Board` brings them all into view: `CanvasHandle.reveal()` with their bounds, which uses `revealBounds()` (`camera.ts`, tested): no move if they're already in view (64 px in from the edges), a pan just far enough at the same zoom if they fit, else zoomed out to fit them as **Fit** does; it never zooms in. The editor sends any change it's holding first, so the server takes apart the model as shown.
- **Orientation:** `orientation` is three angles in whole degrees, set as the mesh's `rotation` (three.js `Euler`, order `"XYZ"`). It's a field of its own, not part of the shape, so turning a model never rebuilds its geometry. `orientation.ts` (tested) has the editor's maths: `wrapDegrees()` keeps an angle in −180..179, `dragged()` turns a drag on the pad into new angles (sideways turns about y, up and down about x), and `axesOf()` gives where each axis points, the columns of Rx·Ry·Rz, for the pad's picture.
- **Thumbnails:** each model's 2D canvas keeps its picture, so its snapshot is just `toDataURL()`.

### Models made to order or uploaded

Models an AI service made ([AI assistant, Making 3D models](ai-assistant.md#making-3d-models)) and ones people upload (below) go through the same `ModelView`, reshaping and exploding, with these differences:

- **Loading:** `modelUrl()` gives their file at `/api/models/`. `withOwnLook()` in `modelScene.ts` puts each mesh where its nodes say (a mirrored one with its triangles the other way round, a skinned one in its resting pose, `posed()`), turns the whole to face the front (Tripo's face +x; an uploaded one is left as it is, since glTF's front is +z), fits it to its frame, and joins the meshes into one geometry with texture coordinates (`uv`) and any vertex colours (`color`), which every copy of a geometry keeps.
- **Materials:** the file's own, cloned for each model so they share textures, and drawn at half brightness (`MADE_TO_ORDER_SHADE`), since the canvas's bright lights would wash a texture out.
- **Reshaping:** a texture's cuts double vertices, and recomputed normals would show each cut as a crease, so `joinSeams()` (`reshape.ts`, tested) averages the normals of vertices that were one.
- **Until it's ready:** `BeingMade` in `Models.tsx` shows its name and progress, or why it failed. It isn't `[data-loading]`, so thumbnails don't wait for it.

### Uploading models

- **From files:** **Upload** in the library, or files dropped on the canvas (`isModelFile()`, by extension: browsers don't know these types), go to `addModelFiles()` in `App.tsx`: each is made ready and uploaded, one at a time, then added in a row centred on the place, or put in the selected model's place (`model.update` with `assetId` and `name`, one undo step). `uploadingModels` shows "Adding a 3D model…". The picker has no `accept` on touch screens, where these types would be greyed out.
- **Made into a .glb** (`toGlb()` in `modelConvert.ts`, loaded with three.js only when needed, by `uploadModel()` in `src/client/modelUpload.ts`): a `.glb` is sent as it is; a `.gltf` with everything inside is wrapped (`wrapGltf()`); an `.stl` (turned from z up to y up) or `.obj` is read with three.js's loader, its shared vertices merged, and written with `GLTFExporter` in grey, or its vertices' colours. Without colours it's `plain`: its `assetId` is `uploaded-plain-<SHA-256>`, and the canvas draws it in the model's `color` and `finish` (`materialFor()`), each triangle flat if the file has no normals (`Source.flat`), as an STL's hasn't.
- **Checked** with `glbProblem()` (`src/shared/gltf.ts`, tested), the same check the server makes, and opened once with the page's loader (`gltfLoader()`), so a file that can't be drawn is refused before it's sent.

- **Compressed files** are kept as they are and unpacked each time they're drawn, so they stay small to store and send. `gltfLoader()` (`gltfLoader.ts`), the page's one glTF loader, has three.js's decoders: Draco and Meshopt for shapes, KTX2 (Basis) for textures. Vite serves Draco's and KTX2's WebAssembly with the app; it's fetched only for a file that needs it.
- **Files that unpack to too much:** `glbProblem()` refuses one that says it has more corners than 500,000 triangles need, or Meshopt data unpacking to over 160 MB. A Draco file can hold more than it says, so triangles are counted again once it's open (`tooDetailed()`), before it's uploaded and by everyone who draws it ("Couldn't load this model").

### Editing

- **Adding:** the **3D model** tool (`O`) adds the model shown in the tool options (`ContextToolbar`; `modelAssetId` in `Board`, chosen in `ModelBrowser`) where the canvas is clicked, or where the tool is dropped; `O` again adds one in the centre.
- **The library** (`ModelBrowser.tsx`) is a modal `<dialog>` with a search (`searchModels()`: every word must be in the name, category, description or tags) and category radios. Picking adds a model, sets the one new models are, or swaps the selected model's `assetId`.
- **The editor** (`ModelEditor.tsx`) opens with **Edit model**, Enter or a double-click. It keeps a draft of colour, finish, materials, wireframe, explosion, orientation and shape, shown at once through `Board`'s `modelPreview` (passed to `ModelsLayer`), and sends it after 300 ms without changes (`SEND_AFTER_MS`), so a slider sends once when it stops, and on closing. Each send carries a merge key of the editor's session and the fields sent, so a run of changes to the same thing is one undo step; the draft stays shown until the server has answered. **Orientation** is `OrientationControl`: a turning pad (`role="application"`, dragging with pointer capture from the angles at the press, arrow keys 15°) with an SVG of the three axes sorted by depth (those pointing away dashed), and an X, Y and Z range input each, in the axes' colours (`AXIS_COLORS`).
- **Materials:** for a model with parts, `PartMaterials` replaces the colour and finish (`ColourAndFinish`): a disclosure button per part, showing its material, opening a radio group of every material by `MATERIAL_GROUPS`, its swatches drawn by `swatchStyle()` (a highlight by roughness and metalness). A change sends the whole `materials`, so undo brings every part back. Swapping a model for another sends `materialsFor()` the new one, keeping the material of parts both have.
- **Parts:** for a whole model with parts, a **Parts** section names them and has **Extract parts** (above, under the model library); for a part model whose part has several pieces (the library's `pieces`), a **Pieces** section has **Extract pieces**. The editor of a part or piece model shows only its own material; its title names the part ("Edit bar stool seat", `modelName()`). Taking apart is one undo step (`modelSwap`); the first part is selected once it's done.
- **Moving and resizing** are as widgets', but the corner keeps it square.

### Template models

`Model3D.tsx` is loaded with `React.lazy`, so three.js (about 535 kB) is a separate chunk that doesn't delay the rest of the app.

- **Kinds** (`ModelKind`): `knot` and `crystal` (the demo), the primitives `sphere`, `cube`, `torus`, `cone`, `cylinder` and `octahedron`, `ringed` (a sphere with a ring band, for Saturn), and turned shapes `tall-vase`, `round-vase` and `bowl`, made with `LatheGeometry` from a spline through a few profile points. Turned shapes and `ringed` stand upright, tipped a little towards the viewer.
- **Finishes** (`Finish`): `glossy`, `matte`, `faceted` (flat shading) and `glow` (emissive, for the sun). Without one, the demo models keep their original look.

- Each model has its own WebGL renderer, scene, two lights, and a mesh that stands still: it's drawn once when set up and again when its size changes.
- **Resolution:** the drawing buffer matches the on-screen size, `devicePixelRatio × zoom`, rounded up to the next power of √2. Small zoom changes then reuse the existing buffer instead of reallocating it. The size is capped at 4096 pixels per side (`MAX_BUFFER_SIDE`) and at the GPU's maximum viewport size. Above that, a model softens instead of using more GPU memory.
- Browsers allow about 16 WebGL contexts per page; the templates have few models, but the library's share one renderer (above).
- **Snapshots:** each model registers a function with `registerSnapshot()` (`thumbnail.ts`) that draws a frame and reads it with `toDataURL()` at once. A WebGL canvas only keeps its picture until the frame is shown, and keeping it (`preserveDrawingBuffer`) would cost memory and bandwidth on every frame, up to 4096² pixels when zoomed in.

## Thumbnails

The dashboard shows a picture of each canvas's items, without its comments. `src/client/canvas/thumbnail.ts` makes it; the server stores it (see [Data model](data-model.md#thumbnails)).

- **What's captured:** `ItemsLayer` sits in its own element (`itemsRef`), apart from the pins' overlay, so `captureItems()` copies only the items. It frames the items' bounds plus room for their labels (`frameOf()`), at 480 pixels wide, whatever the camera shows. Nothing selected, focused or hovered is in it: `Board` deselects everything (with `flushSync()`, so the page shows it before the copy) and blurs a focused item first, and puts the selection back afterwards unless another was made meanwhile; `captureItems()` sets `data-capturing` on the layer during the copy, which turns off a 3D model's hover ring and label (`not-in-data-capturing:`). So no selection ring, resize handle or widget edit control is captured.
- **How:** `modern-screenshot` copies the element into an image (SVG `foreignObject`, then a canvas). It's imported only when a capture happens, so its 24 kB stay out of the main bundle. During the copy, each 3D model's `toDataURL` is pointed at a fresh snapshot (above), then restored; widget maps and charts register a snapshot of their `<canvas>` the same way. A widget's thumbnail shows its data at the moment of capture, and data changing doesn't trigger a new one. The capture waits until images have loaded and models have started (no `[data-loading]` placeholder), for up to 10 s.
- **Without freezing the page** (`DECISIONS.md`, 181): the copy has only the CSS properties that something on the page sets (`stylesUsed()`), which looks the same and takes a fifth of the time. And a `Pace` pauses it every 8 ms, so the person can go on. It stops if they change or select something meanwhile, and starts again once all is still. Someone who leaves or hides the tab hurries it: then it's finished in one go.
- **Format:** WebP with transparency. The items are drawn once, transparent (`domToCanvas()`), then encoded. If it's over 45 KB (busy canvases, like the workshop), it's encoded again at lower qualities (`WEBP_QUALITIES`: 0.8, 0.6, 0.4). Browsers that can't make WebP (Safari, so every iPhone, makes PNG, too large with the photo), or a picture still too large, get JPEG (`JPEG_QUALITIES`): the picture is drawn onto a canvas filled with the page background (`--bg`) first, since JPEG has no transparency. Don't ask modern-screenshot for a `backgroundColor` instead: it fills only the layer's own box, which starts at the world's origin, so items left of or above it came out on black. Anything still over 45 KB isn't sent. `npm run template-previews` only accepts WebP.
- **When:** `itemsKey(items)` fingerprints the canvas's items (a hash of the set and `THUMBNAIL_VERSION`; null for none). It covers everything the picture shows: each item's position, size, text, colour and source, and the order of the notes and diagrams (`noteItems` in `App.tsx` lists them bottom first, by `layerRanks()`). `Board` captures only when it differs from the stored thumbnail's `key`, and only once it has stayed the same for 1.5 s (`THUMBNAIL_DELAY_MS`) with nothing selected or being written in (so the selection doesn't disappear under the person's hands): every change restarts the wait, so items being moved continuously cause one capture when they stop, not one per change. Leaving doesn't wait: hiding the tab (`visibilitychange`) captures at once, and so does leaving the canvas with the app's own links, through `setBeforeLeave()` in `route.tsx`, which makes `navigate()` wait for the capture for up to a second. The browser's Back button and closing the tab can't wait; the next person to open the canvas captures it instead. The server writes each picture to a temporary file of its own before renaming it, so two browsers sending at once don't clash. A type's own items never change, and the server gives each canvas its type's preview, with the matching fingerprint, when it's created (see [Data model](data-model.md#thumbnails)), so browsers capture only once sticky notes, diagrams or widgets are added, changed or removed, when a type's items change, or when `THUMBNAIL_VERSION` is bumped. After changing a type's items, run `npm run build && npm run template-previews` and build again, so new canvases and the form's pictures match. Blank canvases have nothing to capture. Bump `THUMBNAIL_VERSION` when the look of thumbnails changes, to recapture them all.
- **Who:** anyone with the canvas open and connected; on a locked canvas, only its owner. If two people capture at once, the server keeps the first and ignores the second (same key).
- **Limits:** a thumbnail shows the items as the capturing browser drew them: in its theme (light or dark), and with its own checklist ticks.
- **Link previews:** the same image is the canvas page's `og:image` (see [Realtime protocol](realtime-protocol.md#http-endpoints)). It's WebP, which Slack shows; some apps only show PNG or JPEG.

## Comment pins

`CommentPins.tsx` renders inside the world element, so pins are positioned in world coordinates and move with the canvas for free.

- Each pin sits in a zero-size element (`Pinned` in `CommentPins.tsx`) moved to the anchor point by `translate(x, y) scale(calc(1 / var(--zoom)))`. Its content is aligned bottom-left, so the pin's tip is exactly on the point and the pin a constant 32 px on screen at every zoom.
- The point is in the transform, not in `left` and `top`, on purpose. Chrome snaps layout positions to whole pixels of the world, before the zoom magnifies them. With `left`/`top`, a pin placed at world x 48.34 was drawn, and clickable, at 48: at 64× that is 21 px on screen, up to 32 px. Transforms aren't snapped. `getBoundingClientRect()` doesn't show the error (it reports the unsnapped position); a screenshot or `elementFromPoint()` does. After the change, the tip is within 1 px of the click at every zoom. Canvas items aren't affected: their positions are whole numbers.
- The new comment box uses the same positioning. When it opens, the app calls `revealRect` with the screen rectangle of the marker and box, so the canvas moves only if part of it would be hidden, and back again if the comment is cancelled. On phones the box is as wide as fits beside the tools, whose width `leftMargin()` knows. `revealShift()` works out the pan for both this and the pinned thread card.
- Which pins are shown follows the list filter (Open, Resolved or All), and the selected thread is always shown.
- Each pin is a memoised `PinAt`, so a change to one thread re-renders its pin only. See [Re-rendering](client.md#re-rendering) for the props that keep it stable.

## Performance

### Benchmark

`scripts/bench-canvas.mjs` measures the canvas in Chrome. Run it after a build:

```bash
npm run build
npm run bench:canvas        # median of 3 runs; `npm run bench:canvas -- 5` for 5
npm run bench:canvas -- 3 workshop   # on another kind of canvas (default demo)
```

It starts its own server from `dist/` on port 3199, with a temporary data folder seeded with 40 pinned threads, so it never touches real data. It writes the threads as files before starting the server: creating them through the WebSocket API would hit the [rate limit](realtime-protocol.md#rate-limits) of 5 new threads a minute. It stops if the server doesn't have all 40. It needs Google Chrome installed. It opens the app at 1400 × 860 with 2× pixel density, hides the comments panel, slows the CPU 4×, and records a Chrome trace for each scenario:

| Scenario | What it does |
|---|---|
| Drag pan | Three 40-step drags, with pauses between them |
| Pinch zoom | 30 Ctrl + wheel steps in, 30 out, at the pointer |
| Wheel pan | 30 wheel steps down, 30 up |
| Animated zoom | Reset to 100% (**0**), then **Fit** (**1**): two 220 ms animations |

| Column | Meaning |
|---|---|
| `mainThreadMs` | Total time the page's main thread was busy |
| `styleMs` | Style recalculation |
| `layouts`, `layoutMs` | Layout passes and their time |
| `paints`, `paintMs` | Paint operations and their time |
| `rasterMs` | Turning painted content into pixels |
| `p95FrameMs`, `longFrames` | 95th-percentile frame interval, and frames over 25 ms |

The numbers depend on the machine; compare runs on the same machine, before and after a change.

### Results of the rendering changes

Before: the previous version, with the grid as a viewport background resized on every move, `--zoom` on the whole world, `will-change` switched on and off around every movement, and an immediate style write per input event. After: the version described in [Rendering](#rendering). Same machine (Apple silicon, Chrome), median of 3 runs.

| Scenario | Measure | Before | After |
|---|---|---:|---:|
| Drag pan | Main thread | 342 ms | 276 ms |
| | Style | 28.8 ms | 19.6 ms |
| | Paints | 240 (30.1 ms) | **0** |
| | Raster | 3.5 ms | **0** |
| Pinch zoom | Main thread | 429 ms | 325 ms |
| | Style | 125 ms | 88 ms |
| | Paints | 363 (29.6 ms) | 178 (13.0 ms) |
| | Raster | 84.2 ms | **19.5 ms** |
| Wheel pan | Main thread | 181 ms | 172 ms |
| | Paints | 196 (13.5 ms) | **0** |
| Animated zoom | Main thread | 34.8 ms | 33.2 ms |
| | Paints | 77 (3.6 ms) | **0** |

All scenarios held 60 frames per second before and after (95th-percentile interval 16.7 ms, no long frames). The gain is headroom: panning and animations no longer repaint at all, and zooming does a quarter of the raster work, which matters on slower devices and with more content.

Pinch zoom still has about 60 layouts (about 0.3 ms each), as before the change. Their cost is small, and they aren't caused by the zoom indicator's text.

### Results of the thumbnails change

The items moved into their own element (`itemsRef`), and 3D models register a snapshot function; nothing runs per frame. Same machine, same session, median of 3 runs:

| Scenario | Measure | Before (`main`) | After |
|---|---|---:|---:|
| Drag pan | Main thread | 359 ms | 321 ms |
| | Paints | 0 | 0 |
| Pinch zoom | Main thread | 373 ms | 393 ms |
| | Paints | 143 (23.9 ms) | 143 (25.9 ms) |
| | Raster | 18.6 ms | 19.8 ms |
| Wheel pan | Main thread | 187 ms | 164 ms |
| Animated zoom | Main thread | 37.0 ms | 35.8 ms |

The same paints, layouts (61 in pinch zoom) and raster work, 60 frames per second and no long frames in both; the main-thread differences go both ways and are within run-to-run variation.

### Results of the draggable pins change

Pins gained drag handling (`useDrag()`: a ref and a state each, and pointer handlers). Measured on the same machine, median of 3 runs, before (the dashboard change) and after:

| Scenario | Measure | Before | After |
|---|---|---:|---:|
| Drag pan | Main thread | 294 ms | 307 ms |
| Pinch zoom | Main thread | 327 ms | 326 ms |
| | Paints | 143 | 143 (27.1 ms) |
| Wheel pan | Main thread | 141 ms | 143 ms |
| Animated zoom | Main thread | 21 ms | 26 ms |

The same layouts and paints, 60 frames per second and no long frames. `npm run profile:renders` is unchanged: panning re-renders nothing and zooming no pins. A dropped pin doesn't move between the drop and the server's answer (sampled every frame): pins animate only `scale` (hover), not `translate`, which the drag uses.

### Results of the live cursors change

`render()` now also reports the pointer's world position when the camera moves under it (throttled to 20 messages a second by `useRealtime`). Measured on the same machine, median of 3 runs, `main` and this change back to back:

| Scenario | Measure | Before | After |
|---|---|---:|---:|
| Drag pan | Main thread | 307 ms | 306 ms |
| Pinch zoom | Main thread | 349 ms | 337 ms |
| | Paints | 141 | 143 (27.0 ms) |
| Wheel pan | Main thread | 185 ms | 171 ms |
| Animated zoom | Main thread | 34.3 ms | 34.8 ms |

The same layouts, 60 frames per second and no long frames; the differences are within run-to-run variation. `npm run profile:renders` is unchanged. Other people's cursors re-render only `RemoteCursors`, not `Board` or the pins (see [Client](client.md#re-rendering)).

### Results of the minimap change

The minimap follows the camera from `render()`. A first version redrew its canvas every frame and added 20–60% main-thread time while panning; it now draws the items and pins only when they or its frame change, and moves the view's rectangle with a transform. Measured on the same machine, median of 3 runs, `main` and this change back to back:

| Scenario | Measure | Before | After |
|---|---|---:|---:|
| Drag pan | Main thread | 344 ms | 318 ms |
| | Layouts, paints | 0, 0 | 2, 4 (when the frame changes) |
| Pinch zoom | Main thread | 366 ms | 372 ms |
| | Paints | 141 (23.9 ms) | 203 (28.7 ms): the rectangle's size changes with the zoom |
| Wheel pan | Main thread | 174 ms | 162 ms |

60 frames per second and no long frames in both. `main` alone varied from 273 to 344 ms in drag pan across runs this session, so the main-thread differences are within run-to-run variation. `npm run profile:renders` is unchanged.

### Results on the workshop canvas

The same benchmark on the workshop (311 items, 40 pins; `npm run bench:canvas -- 3 workshop`), against the demo canvas (5 items), median of 3 runs on the same build:

| Scenario | Measure | Demo | Workshop |
|---|---|---:|---:|
| Drag pan | Main thread | 316 ms | 897 ms |
| | Paints | 4 (1.2 ms) | 64 (10 ms) |
| Pinch zoom | Main thread | 360 ms | 780 ms |
| | Paints | 203 (30.8 ms) | 180 (85.3 ms) |
| Wheel pan | Main thread | 161 ms | 470 ms |
| Animated zoom | Main thread | 26 ms | 401 ms |
| | Paints | 0 | 841 (52.9 ms) |

Both stay at 60 frames per second (95th percentile 16.7–16.8 ms) with no long frames, with the CPU slowed 4×. The extra work is the browser repainting and compositing hundreds of notes as the zoom changes, and 6 models instead of 2. If larger canvases are needed: skip items outside the view, or draw distant items as a picture.

### Results of the thumbnail in pieces

Four web pages of 205 items each (820 items), one change, and then nothing: the longest time the page stood still, in Chrome on a machine without a graphics card.

| | Before | After |
|---|---:|---:|
| Full speed | 2.3 s | 0.2 to 0.4 s |
| CPU slowed 4× | 11.3 s | 1.0 to 1.3 s |

What's left is mostly the browser reading and drawing the finished copy, in one go. The picture is the same, but for the hint in a widget's search box, which is grey now, as on the canvas.

### Results of the sticky notes change

Sticky notes added a notes layer inside the items container, `WorldContext`, and items made of the notes for "fit", the map and the thumbnail. Median of 3 runs on the demo canvas (no notes), `main` against this change, on the same machine:

| Scenario | Measure | `main` | Sticky notes |
|---|---|---:|---:|
| Drag pan | Main thread | 339 ms | 334 ms |
| Pinch zoom | Main thread | 382 ms | 355 ms |
| | Style / layout | 103 / 24 ms | 7 / 120 ms |
| Wheel pan | Main thread | 172 ms | 186 ms |
| Animated zoom | Main thread | 25 ms | 39 ms |

Both hold 60 frames per second (95th percentile 16.7–16.8 ms) with no long frames. Layout and paint counts are the same; in pinch zoom, time moved from style recalculation to layout, with less in total. The other differences are within run-to-run variation.

### Results of the live data widgets change

Widgets added a widgets layer in the items container, and items made of the widgets. Demo canvas with no widgets, `main` against this change, back to back on the same machine:

| Scenario | Measure | `main` | Live widgets |
|---|---|---:|---:|
| Drag pan | Main thread | 334 ms | 366 ms |
| Pinch zoom | Main thread | 412 ms | 403 ms |
| Wheel pan | Main thread | 193 ms | 210 ms |
| Animated zoom | Main thread | 26 ms | 34 ms |

Layout and paint counts are the same, and both hold 60 frames per second (95th percentile 16.7 ms) with no long frames; the differences are within run-to-run variation (an earlier run of this change gave 396, 424, 215 and 31 ms).

With four live widgets (a map of 30 buses, a chart of four prices, a table and a number) all updating, dragging the camera at 4× CPU slowdown and a pixel ratio of 2 kept the 95th percentile frame at 16.7–16.8 ms over 3 runs of 296 frames, with no long frames.
