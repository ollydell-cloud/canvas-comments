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

`InfiniteCanvas.apply(camera)` is the only place the view changes. It:

1. Sets `transform: translate3d(x, y, 0) scale(zoom)` on the world element.
2. Sets the CSS variable `--zoom` on it, which pins use to stay the same size.
3. Moves and resizes the dot grid, which is a background image on the viewport. The grid stays between 12 and 96 screen pixels apart by stepping in powers of 4.
4. Updates the zoom indicator.

It writes styles directly instead of going through React state, so panning never re-renders React. React re-renders only when the zoom percentage shown changes.

**Sharpness:** while the camera moves, the world element gets `will-change: transform`, so the browser moves it as one image, which is fast. 150 ms after movement stops (`SETTLE_MS`), that is removed, so the browser redraws text and images sharply at the new zoom. The 3D models re-render at that moment too, at a resolution that matches the zoom.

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

The wheel and gesture listeners are registered with `passive: false`, so `preventDefault()` stops the browser from scrolling or zooming the page.

**Elements that keep their own behaviour:** a press that starts on `button, input, textarea, select, a, label` or `[data-no-pan]` is ignored by the canvas, so checkboxes, pins and the new comment box work normally.

**Click versus drag:** a press counts as a click when the pointer moves no more than 4 screen pixels (`CLICK_SLOP`), only one pointer was involved, and it was the primary button. A click calls `onCanvasClick({ x, y, zoom })` with world coordinates, which the app uses to open a new comment box.

**Animations** (buttons, keys, Fit, navigating to a pin) last 220 ms with ease-out, and are skipped when the user prefers reduced motion. Any user input cancels a running animation.

**Browser scrolling:** the viewport is `overflow: hidden`, but browsers can still scroll it, for example to reveal a focused text box. That would offset everything and break click positions. Text boxes are focused with `preventScroll: true`, and an `onScroll` handler resets any scroll to 0.

## Imperative API

The component exposes `CanvasHandle` through `ref`:

| Method | Used for |
|---|---|
| `focus(x, y, zoom?)` | Centre a world point, at `zoom` if given. Used when opening a thread from the list, at the commenter's saved zoom |
| `centerRect(rect)` | Pan so a screen rectangle is centred. Used to centre the new comment box |

## Items

`items.tsx` defines `ITEMS`: each has an `id`, a world rectangle (`x`, `y`, `w`, `h`), a label, and a kind (`model`, `note`, `image` or `checklist`). `ItemsLayer` renders them and is memoised, so it re-renders only when the settled zoom changes. `itemAt(x, y)` returns the topmost item at a world point; it's used to record `anchor.objectId`.

To add an item kind, extend the `CanvasItem` union, add it to `ITEMS`, and render it in `ItemBody`. The initial "fit" view uses the bounds of all items.

## 3D models

`Model3D.tsx` is loaded with `React.lazy`, so three.js (about 535 kB) is a separate chunk that doesn't delay the rest of the app.

- Each model has its own WebGL renderer, scene, two lights, and a rotating mesh.
- **Resolution:** the drawing buffer matches the on-screen size, `devicePixelRatio × zoom`, capped at 4096 pixels per side (`MAX_BUFFER_SIDE`) and at the GPU's maximum viewport size. Above that, a model softens instead of using more GPU memory.
- **Animation** runs only while the model is visible (an `IntersectionObserver`), and not at all with reduced motion.
- Browsers allow about 16 WebGL contexts per page, so many more models would need one shared renderer.

## Comment pins

`CommentPins.tsx` renders inside the world element, so pins are positioned in world coordinates and move with the canvas for free.

- Each pin sits in a zero-size element at the anchor point. Its content is aligned bottom-left and scaled by `calc(1 / var(--zoom))` from the bottom-left corner. That keeps the pin's tip exactly on the point and the pin a constant 32 px on screen at every zoom.
- The new comment box uses the same positioning. When it opens, the app calls `centerRect` with the box's screen rectangle.
- Which pins are shown follows the list filter (Open, Resolved or All), and the selected thread is always shown.
