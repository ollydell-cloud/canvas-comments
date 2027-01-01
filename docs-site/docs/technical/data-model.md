---
title: Data model and storage
sidebar_label: Data model and storage
---

# Data model and storage

All types live in `src/shared/protocol.ts` and are used by both client and server.

## Canvas

```ts
interface Canvas {
  id: string;              // UUID, or "demo" for the default canvas
  name: string;
  template: "blank" | "demo" | "shapes" | "planets" | "ceramics" | "workshop"; // what it starts with: none, or a set of items
  createdAt: string;       // ISO 8601
  createdBy: string | null; // the owner; null for the default canvas
  locked: boolean;         // read-only for everyone but the owner
  thumbnail: CanvasThumbnail | null; // a picture of its items; null until captured
  robots: number;          // robot users, 0–50, chosen at creation (see Realtime protocol, Robot users)
  background: CanvasBackground; // "default" (the theme's --bg) or a fixed colour in CANVAS_BACKGROUNDS: "white", "grey-1"…"grey-5", "black", "cream", "peach", "pink", "lavender", "sky", "mint"
  wallpaper: CanvasWallpaperChoice | null; // a picture over the background colour, fixed to the view, or none: an id in CANVAS_WALLPAPERS, "dawn", "ocean", "dunes", "forest", "lake", "bloom", "aurora", "cosmos", or an uploaded file's name (IMAGE_FILE, isWallpaperFile())
  grid: "dots" | "lines" | "none";
  snap: boolean;           // items moved or added snap to the grid (GRID_SIZE, 24 world pixels)
  hiddenItems: string[];   // ids of items not shown, for everyone (items.flags)
  lockedItems: string[];   // ids of items nobody can change until they're unlocked (items.flags)
  colours: { id: string; name: string; value: string }[]; // named colours, which shapes can take theirs from (colour.put); value is "#rrggbb"; at most 50
}

interface CanvasThumbnail {
  key: string;             // fingerprint of the items it shows (the client's ITEMS_KEY)
  at: string;              // when it was saved; part of its address, so browsers never show an old one
  type: "webp" | "png" | "jpeg";
}
```

Rules, in `src/server/canvases.ts`:

- **Anyone** can create a canvas, and rename one that isn't locked, or change its background colour, background picture, grid and snapping (`setOptions()`, values checked by `cleanOptions()`; a `wallpaper` must be `null`, an id in `CANVAS_WALLPAPERS`, or the name of an uploaded file that's there, `IMAGE_FILE`, checked with `UploadStore.has()` by the `canvas.options` handler; its history entries call it "Own picture"). Canvases saved before these existed load with `"default"`, `null`, `"dots"` and `false` (`upgrade` in `CanvasStore.load()`); copies keep the original's.
- **The owner** (`createdBy`, matched by name, like a comment's author) can lock, unlock and delete it, and change it while locked. The default canvas has no owner, so it can't be locked or deleted.
- **Locked:** nobody but the owner can add, reply, like, edit, delete, resolve, rename or change the background and grid (`requireUnlocked()`).
- **Deleting** removes the canvas's file and every thread on it. A thread's `anchor.objectId` is the item its pin is on (a template's item, or a note, shape or other item people added), or `null`; on any canvas, pins on an item move with it. The list of canvases (`CanvasSummary`) adds `threads`, `open`, `updatedAt` (the latest of the canvas's creation and its threads' updates) and `online` (who has it open); these are worked out when sent, not stored. The rules are below.

- **Hidden and locked items** (`src/server/flags.ts`): two lists of ids on the canvas, for items of every kind. Anyone who can change the canvas can change them (`setFlags()`). `handle()` in `index.ts` refuses a message that changes, moves or deletes a locked item (`itemsChangedBy()`, `refuseLocked()`), and the item tools refuse too; a new `z` is allowed, and so is a move that only follows the item's frame (`carriedWhileLocked()`). The eraser passes over locked and hidden strokes. A deleted item keeps its flags, so restoring it restores them; a copy of the canvas has the same items hidden and locked. The canvases list leaves both out (`canvasSummaries()`).

## Sticky note

```ts
interface Note {
  id: string;              // UUID
  canvasId: string;
  x: number;               // top left corner, in world coordinates; the note is NOTE_SIZE (200) square
  y: number;
  text: string;            // up to 400 characters (LIMITS.noteTextMax); may be empty
  color: NoteColor;        // "yellow" | "orange" | "pink" | "purple" | "blue" | "green" (NOTE_COLORS)
  z: number;               // layer order among the canvas's notes, diagrams, widgets, models, checklists and highlighter strokes: higher is on top
  createdBy: string;
  createdAt: string;
  updatedBy: string;       // who last changed it
  updatedAt: string;
}
```

Rules, in `src/server/notes.ts`:

- **Anyone** who can comment can add, write on, recolour, move or delete any note: a note is shared, like a whiteboard. On a locked canvas, only the owner (`currentCanvas()` refuses everyone else).
- **Cleaning:** text keeps new lines (CRLF becomes LF), loses control characters, and is refused over 400 characters (`cleanNoteText()`). A colour must be one of the six (`cleanNoteColor()`). Coordinates must be finite, within ±1,000,000 (`LIMITS.noteRange`), and are rounded to 0.1 (`cleanNoteCoordinate()`); `x` and `y` come together (`cleanNoteFields()`).
- **Layer order (`z`):** notes and diagrams share one stacking order, sorted by `z`, then `createdAt`, then `id` (`byLayer()` in `src/shared/layers.ts`). Only the order matters, never the values: deleting an item leaves a gap and nothing else changes, and moving one changes only its own `z`. A new item gets `max(now, highest z + 1)` (`topZ()` in `index.ts`), so it's on top. **Bring forward** and **Send backward** pick the midpoint between the next two items (`arrangedZ()`), **Bring to front** and **Send to back** one past the end. `cleanZ()` refuses anything not finite or beyond ±10^15 (`Z_MAX`). Files saved before `z` existed load with `z = Date.parse(createdAt)`, in `CanvasItemStore`'s load, which keeps the old order (oldest at the bottom). A new order alone isn't recorded in History.
- **Changes:** `updateNote()` applies the fields that differ and says what changed (`text`, `color`, `position`, `order`). Nothing changed: nothing is saved or recorded, and the sender gets `ok`.
- **Comments on a note:** a thread whose `anchor.objectId` is the note's id moves with it (`moveNoteThreads()`), and every client gets the moved threads in one `threads.upsert`.
- **Deleting** marks the note deleted (`deletedAt`, `deletedBy`, kept on the server only) for a day (`LIMITS.trashTtlMs`), so undo can bring it back (`note.restore`, by anyone). Comments pinned to it stay where they are.
- **Limit:** 500 notes a canvas (`LIMITS.notesMax`), counting only notes that aren't deleted.

## Diagram

```ts
interface Diagram {
  id: string;              // UUID
  canvasId: string;
  x: number;               // top left corner of its frame, in world coordinates
  y: number;
  w: number;               // the frame's size, 80–4,000 (LIMITS.diagramSizeMin/Max); new ones 480 × 320
  h: number;
  source: string;          // Mermaid text, as in a .mmd file; up to 20,000 characters
  z: number;               // layer order, shared with notes (see Sticky note)
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}
```

Rules, in `src/server/diagrams.ts`, the same as sticky notes where they overlap:

- **Anyone** who can comment can add, edit, move or delete any diagram; on a locked canvas, only the owner.
- **Cleaning:** `cleanDiagramSource()` drops a byte order mark and control characters (keeping new lines and tabs), makes CRLF plain LF, and refuses text over 20,000 characters (`LIMITS.diagramSourceMax`). Coordinates are cleaned like a note's; `x` with `y`, `w` with `h` (`cleanDiagramFields()`), sizes rounded within 80–4,000 (`cleanDiagramSize()`).
- **Not checked:** whether the text is valid Mermaid. The server never parses or draws it: browsers do, with `securityLevel: "strict"`, and show Mermaid's error for text it can't draw. Saving text that doesn't draw is allowed, so a half-written diagram isn't lost.
- **Size:** the client sends the frame's size with each edit, from the drawing (`frameSize()` in `canvas/mermaid.ts`). The server only checks it's in range.
- **Changes:** `updateDiagram()` says what changed (`source`, `position`, `size`, `order`; `z` as for notes); nothing changed means nothing saved and `ok`. Comments pinned to a diagram move with it (`moveNoteThreads()`).
- **Deleting** keeps the diagram for a day for `diagram.restore`, like notes.
- **Limit:** 200 diagrams a canvas (`LIMITS.diagramsMax`), not counting deleted ones.
- **Its name:** `diagramTitle()` (`src/shared/diagramTitle.ts`) takes a `title` from front matter or a `title` line, otherwise the first line that isn't front matter or a `%%` comment. The canvas shows it above the frame; History, the editor and the `.mmd` download's file name use it.

## Video

```ts
interface Video {
  id: string;              // UUID
  canvasId: string;
  x: number;               // top left corner of its frame, in world coordinates
  y: number;
  w: number;               // the frame's size, 160–4,000 (LIMITS.videoSizeMin/Max); new ones 480 × 302 (VIDEO_DEFAULT_SIZE: a 16:9 picture under a 32-unit title bar)
  h: number;
  url: string;             // the link, in its canonical form (parseVideoLink() in src/shared/video.ts); up to 2,000 characters
  z: number;               // layer order, shared with the other items (see Sticky note)
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}
```

A video is a link, not a file: nothing is uploaded, and each browser plays it from its site (see [DECISIONS.md](https://github.com/ollydell-cloud/canvas-comments/blob/main/DECISIONS.md), 109). Rules, in `src/server/videos.ts`, the same as diagrams where they overlap:

- **Anyone** who can comment can add, move, resize, change or delete any video; on a locked canvas, only the owner.
- **The link:** `cleanVideoUrl()` accepts only what `parseVideoLink()` recognises: https links to YouTube (`watch?v=`, `youtu.be`, Shorts, `embed`, `live`), Vimeo (with an unlisted video's hash), Loom (`share`, `embed`), Google Drive (`file/d/<id>`, `open?id=`), or an https link whose path ends in a video file's extension (`.mp4`, `.m4v`, `.webm`, `.ogv`, `.ogg`, `.mov`). Anything else is refused ("That isn't a link to a video…"); a missing `https://` is added. The stored link is canonical (`https://www.youtube.com/watch?v=<id>&t=30s`, `https://vimeo.com/<id>/<hash>`, `https://www.loom.com/share/<id>`, `https://drive.google.com/file/d/<id>/view`, a file's link without its fragment), so the same video always has the same link.
- **Coordinates and size:** as a diagram's; `x` with `y`, `w` with `h` (`cleanVideoFields()`), sizes rounded within 160–4,000 (`cleanVideoSize()`).
- **Changes:** `updateVideo()` says what changed (`url`, `position`, `size`, `order`); nothing changed means nothing saved and `ok`. Comments pinned to a video move with it (`moveNoteThreads()`).
- **Deleting** keeps the video for a day for `video.restore`, like notes.
- **Limit:** 100 videos a canvas (`LIMITS.videosMax`), not counting deleted ones.
- **Its name:** `videoName()` (`src/shared/video.ts`): the site's ("YouTube video"), or a file's name ("Video file · demo.mp4"). The canvas shows it in the title bar; History uses it (`videoSubject()`).
- **Playing** is the browser's alone: nothing about it is sent or saved (see [Canvas](canvas.md#videos)).

## Picture

```ts
interface CanvasImage {
  id: string;              // UUID
  canvasId: string;
  x: number;               // top left corner, in world coordinates
  y: number;
  w: number;               // its size, 8–8,000 (LIMITS.imageSizeMin/Max); a new one is at most 480 on its longest side (IMAGE_DEFAULT_EDGE)
  h: number;
  file: string;            // the uploaded file: "<sha256>.<png|jpeg|gif|webp>" (IMAGE_FILE), served at /api/images/<file>
  name: string;            // its file's name when added, up to 200 characters ("Pasted picture" for a pasted one): its label, and its text for screen readers
  z: number;               // layer order, shared with the other items (see Sticky note)
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}
```

A picture is an image file someone uploaded, shown on a canvas. The file is stored once, by its content, however many pictures (on however many canvases) show it; the picture only names it. Rules, in `src/server/images.ts`:

- **Anyone** who can comment can add, move, resize or delete any picture; on a locked canvas, only the owner.
- **The file:** uploaded first with `POST /api/images` (see [Realtime protocol](realtime-protocol.md#http-endpoints)), which answers its name. `cleanImageFile()` accepts only a name matching `IMAGE_FILE`, and `image.create` checks the file is really there (`UploadStore.has()`: "That picture's upload is missing. Add it again."). A picture's file and name can't be changed afterwards: `updateImage()` refuses them.
- **The name:** `cleanImageName()` removes control characters, collapses whitespace and cuts it to 200 characters; empty is "Picture".
- **Coordinates and size:** as a video's; `x` with `y`, `w` with `h` (`cleanImageFields()`), sizes rounded within 8–8,000 (`cleanImageSize()`). The server doesn't check the shape: the client keeps it when resizing.
- **Changes:** `updateImage()` says what changed (`position`, `size`, `order`); nothing changed means nothing saved, answered with the picture as it is. Comments pinned to a picture move with it (`moveNoteThreads()`).
- **Deleting** keeps the picture for a day for `image.restore`, like notes. Its file stays as long as any picture uses it, deleted ones that can still be restored included.
- **Limit:** 200 pictures a canvas (`LIMITS.imagesMax`), not counting deleted ones.
- **Copies:** `canvas.copy` copies the pictures with new ids and the same files, so nothing is uploaded again.

### Uploaded files

`UploadStore` in `src/server/uploads.ts` keeps the image files, and those of 3D models made to order or uploaded (`.glb`), each named by its SHA-256 and type (`<hash>.<type>`), so the same bytes uploaded twice are kept once: in `<DATA_DIR>/uploads/<name>`, written to a temporary file and renamed, or with `STORAGE=postgres` in the `uploads` table (`name`, `data`, `created_at`; migration 3).

- **What's kept:** at most `LIMITS.imageBytesMax` (8 MB), and only PNG, JPEG, GIF or WebP, by the file's first bytes (`imageFileType()` in `images.ts`), never its name or the type the browser says. SVG is refused, since it can carry scripts; the browser converts other kinds to WebP before uploading (see [Canvas internals](canvas.md#pictures)). A 3D model's file is at most `LIMITS.modelBytesMax` (25 MB), and must pass `glbProblem()` (`src/shared/gltf.ts`): a whole binary glTF 2.0 file with a mesh, holding everything it needs, with at most `LIMITS.modelTrianglesMax` (500,000) triangles and not too big once unpacked. It may be compressed (Draco, Meshopt, KTX2), and is kept that way.
- **Served** at `GET /api/images/<name>` with its type, `cache-control: public, max-age=31536000, immutable` (the name is its content's hash), `x-content-type-options: nosniff` and a `content-security-policy` with `sandbox`, so a file opened on its own can never run anything.
- **Pruning:** a file is uploaded before the picture that shows it is added, so files no picture uses aren't deleted at once. Every 10 minutes (`UPLOAD_PRUNE_EVERY_MS` in `index.ts`), `UploadStore.prune()` deletes those uploaded (or uploaded again) more than 6 hours ago (`UPLOAD_GRACE_MS`) that no picture uses, deleted pictures that can still be restored included (`ImageStore.files()`), and no canvas shows as its background picture (`wallpaperFiles()` in `canvases.ts`). Deleting a canvas deletes its pictures; their files go at the next prune unless another canvas shows them.
- **Quota:** each person may upload `UPLOAD_QUOTA_MB` (100) of new files in any 24 hours: `UploadQuota` in `src/server/uploadQuota.ts`, counted in hourly totals per signed-in account (`account:<id>`, from the session cookie) or else per visitor address (`address:<ip>`, `visitorAddress()`). Only a file the server doesn't have yet counts (`UploadStore.nameOf()`, then `has()`); a save that fails is refunded. It's kept in memory only, so no addresses are written to disk, and a restart starts everyone afresh; the heartbeat's `sweep()` forgets people with nothing left in the window.
- **Backups:** the export bundle has them as `uploads/<name>` (base64), from the folder or the table; `importData()` copies the folder into the table.

## Shape

```ts
interface Shape {
  id: string;              // UUID
  canvasId: string;
  type: "rect" | "ellipse" | "line" | "text" | "frame" | "path"; // SHAPE_TYPES; "text" is a text box with no box drawn, "frame" a named box that holds what's inside it, "path" a freeform shape or line through points
  x: number;               // top left corner, in world coordinates
  y: number;
  w: number;               // a box's size, 1–20,000 (LIMITS.shapeSizeMax); a line goes from (x, y) to (x + w, y + h), so its w and h may be 0 or negative
  h: number;
  rotation: number;        // degrees about its middle, 0–359
  fill: string | null;     // "#rrggbb" (SHAPE_COLOR), or null for none
  fillOpacity: number;     // how solid the fill is, or a line's colour: 0.05–1 (shapeOpacityMin), from 0 for a frame, in steps of 0.01
  fade: string | null;     // the colour its fill fades to, or null for none; seen only on what has a fill and an inside
  fadeName: string | null; // the named colour that comes from, by its id
  fadeOpacity: number;     // how solid it is there, 0–1
  fadeAngle: number;       // which way, in degrees to a tenth, 0–359.9: 0 up, 90 to the right, 180 down (the default)
  fadeFrom: number;        // where it starts and ends, in percent of the way over the shape, as in CSS: 0 and 100 unless told otherwise, -1000–1000
  fadeTo: number;
  stroke: string | null;   // "#rrggbb", or null: no outline for a box, the theme's text colour for a line
  strokeWidth: number;     // 0–40, in steps of 0.5
  radius: number;          // a rectangle's corners, 0–1,000
  text: string;            // plain text inside it (a text box's whole content), up to 5,000 characters
  fontSize: number;        // 8–400
  fontWeight: 400 | 600 | 700;
  align: "left" | "center" | "right";
  textColor: string | null; // "#rrggbb", or null for the theme's text colour
  fillName: string | null; // the named colour the fill comes from, by its id (Canvas.colours), or null; strokeName and textColorName likewise
  strokeName: string | null;
  textColorName: string | null;
  ownColours: Record<string, string> | null; // a frame's own values for named colours, by their ids; what's in it takes these. Null for none, and for other types
  layout: { direction: "row" | "column"; gap: number; padding: number; align: "start" | "center" | "end" | "stretch"; length: "fit" | "fixed"; justify: "start" | "center" | "end" | "between" | "stretch"; wrap: boolean } | null; // a frame's auto-layout; null for other types. gap and padding 0–1000; wrap only with a fixed length
  scales: boolean;         // a frame's: resizing it by hand resizes what's in it too; false for other types
  clips: boolean;          // a frame's: it cuts off what sticks out of it; false for other types
  ownSizes: Record<string, { w?: number; h?: number }> | null; // the items a frame's layout stretches, by id, with the size each gets back; and with none, items it keeps where another frame lies too (itself: it lies in one but isn't in it); set only by the server
  component: boolean;      // a frame that linked copies follow; set only by the server, like the next two
  copyOf: string | null;   // a linked copy's component, by its id, though that may be deleted; null for others
  parts: Record<string, { id: string; own: OwnField[]; w?: number }> | null; // a linked copy's items by the component's item each stands for, both frames included, and what each has of its own; kept when it's detached
  curves: number[] | null; // a path's: 4 numbers a point, its handles as steps from it (in x, in y, out x, out y; 0, 0 for none); null when every side is straight
  starts: number[] | null; // a closed path's other outlines, by the place in the list of each one's first point, such as [4]; null when there's one
  points: number[] | null; // a path's: x0, y0, x1, y1, …, the leftmost of what they draw at x 0 and the topmost at y 0, rounded to 0.01; 2 to 1,000 points (LIMITS.shapePointsMax); null for other types
  closed: boolean;         // a path's: back to its first point, so it can have a fill; false for other types
  z: number;               // layer order, shared with the other items (see Sticky note)
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}
```

Shapes and text boxes are one item kind with a `type`, so a new kind of shape is a new `type`, not a new store or message set (see `DECISIONS.md`, 129). Rules, in `src/server/shapes.ts`:

- **Anyone** who can comment can add, change, move, resize or delete any shape; on a locked canvas, only the owner.
- **Defaults** by type (`SHAPE_DEFAULTS`): a light blue rectangle with a blue outline and rounded corners; a light green ellipse; a 3-unit line in the text colour; a text box reading "Text"; a frame in the theme's card colour. `shape.create` needs a type, a place and a size; every other field is optional. The one exception: a shape that an assistant adds with a fill of its own gets no outline unless it's given one ([MCP endpoint](mcp.md)).
- **Fields** (`cleanShapeFields()`): only those given; `x` with `y`; sizes, corners, lines and text sizes to a tenth, as places are; sizes by the type it will be (`cleanShapeSize()`: a line's may be negative); rotation turned into 0–359; colours lower-cased; text cleaned of control characters, keeping new lines.
- **Frames** can't be turned, or change to or from another type; `text` is the name. What's in one isn't stored: it's worked out from where things are (`src/shared/frames.ts`; [Canvas, Frames](canvas.md#frames)). A `shape.update` moves only the frame itself: clients send what's in it along, in one `items.update`.
- **Paths** (freeform shapes, `src/shared/path.ts`): `cleanShapePoints()` keeps the points from their corner (`fromCorner()`), and they're drawn stretched to `w` × `h`, so moving, resizing and turning one never changes them. A side is a cubic Bézier curve when the handle it leaves by or arrives by isn't 0, 0 (`curves`), and the box covers the curve, not just the points (`boxOfPoints()`). `curves` comes only with `points`: points without it are joined by straight sides. So does `starts`: without it they're one outline. Each outline has 2 points or more, one that goes round the other way inside another is a hole, and a path with several has to stay closed. An open path's first and last handles are 0, 0 (`withoutEnds()`). A closed one starts with a rectangle's fill and outline, an open one looks like a line (`pathLook()`). `text` is its name, not drawn. Its size can be as little as 0.1 (`PATH_SIZE_MIN`). It can't change to or from another type. New points are one change, `edited`, though the box follows them, and pinned comments stay where they are. Shapes saved before paths get `points: null` and `closed: false`, those before curves `curves: null`, those before holes `starts: null`, those before frames resized what's in them `scales: false`, or cut it off `clips: false`, and those before fades no fade (`FILL_DEFAULTS`), when loaded (`ShapeStore`).
- **Changes:** `updateShape()` says what changed: `edited` (its type, look or text), `position`, `size` or `order`. Turning a line into a box makes its size positive, keeping the area it covered. Comments pinned to a shape move with it (`commentsMove` in `SHAPE_RULES`): as far as its `x` and `y`, or, when its type changes, as far as its middle, since a line's `x` and `y` are where it was drawn from and a box's are its top left corner.
- **Named colours** (`src/shared/colours.ts`, `src/server/colours.ts`; [Canvas, Named colours](canvas.md#named-colours)): a shape always has the real colour, and may have the name it comes from beside it. A new colour given without a name takes the shape off the one it had; the same colour again doesn't. A name that isn't on the canvas any more counts for nothing, and is kept, so that bringing it back brings its colours back. A frame can have values of its own (`ownColours`), and the nearest one round a shape counts. `shape.update` changes them one by one, where null takes one away; a frame has at most 100, those of deleted names included.
- **History:** `shape.added`, `shape.edited` (typing saves as it goes, so edits by one person within two minutes are one entry, like a note's), `shape.moved`, `shape.resized`, `shape.deleted` and `shape.restored`, with `shapeId` and the text's first words or the type's name as `subject` (`shapeSubject()`).
- **Deleting** keeps the shape for a day for `shape.restore`, like notes.
- **Limit:** 1,000 shapes a canvas (`LIMITS.shapesMax`), not counting deleted ones.
- **See-through fills:** `fillOpacity` is beside the fill, not in it, so a named colour can change and stay as see-through. In a linked copy it's one thing with the fill (`sameOwn()`, `withNames()` in `src/shared`): whoever changes either has both of their own. A frame without a fill, which has the theme's colour, is always solid.
- **Components** (`src/shared/components.ts`, `src/server/components.ts`; [Canvas, Components](canvas.md#components)): `component`, `copyOf` and `parts` say what's linked to what. A linked copy's items are ordinary items of any kind. `own` can have, by kind (`OWN_FIELDS`): a shape's `text`, `fill`, `stroke` and `textColor` (each colour with its name), a note's `text` and `color`, a checklist's `title` and `tasks`, a diagram's `source`, a highlight's `color`, and `w` (its width is then in `w`) and `ownColours` for the copy's frame. Any other change to one is refused by `refuseTrespass()`, unless the whole copy moves or goes. A component has at most 100 items with its frame (`LIMITS.componentItemsMax`) and 50 linked copies (`LIMITS.componentCopiesMax`), whose items count towards each kind's limit. Shapes saved before components get `false` and nulls when loaded.
- **Component history:** `component.made`, `component.unmade`, `component.copied`, `component.reset`, `component.detached` and `component.attached`, with the frame's `shapeId` and name. What follows from a change has no line.
- **Copies:** `canvas.copy` copies them with new ids, and linked copies follow the component on their own canvas (`relinked()`).

## AI assistant

```ts
interface Assistant {
  id: string;              // UUID
  canvasId: string;
  x: number;               // its place and size from when assistants were items on the canvas: no longer used (see The panel in ai-assistant.md)
  y: number;
  w: number;               // 240–2,000 (LIMITS.assistantSizeMin/Max); new ones 420 × 480 (ASSISTANT_DEFAULT_SIZE)
  h: number;
  provider: "anthropic" | "openai" | "gemini" | "openrouter" | "ollama"; // who answers (AI_PROVIDERS in src/shared/ai.ts)
  messages: AssistantMessage[]; // the conversation, oldest first, at most 40
  pending: { by: string; at: string } | null; // a question being answered: who asked, and when
  z: number;               // layer order, shared with the other items (see Sticky note)
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}

interface AssistantMessage {
  id: string;
  role: "question" | "answer";
  text: string;            // plain text: a question up to 2,000 characters, an answer up to 20,000
  author: string;          // who asked; for an answer, whose question it answers
  provider?: AiProvider;   // an answer's provider
  model?: string;          // the model that wrote it, as the provider reports it
  error?: true;            // a problem shown in place of an answer, not sent to the provider again
  at: string;
}
```

A shared conversation with an AI model about the canvas, answered with the asking person's own API key (see [AI assistant and API keys](ai-assistant.md)). Rules, in `src/server/assistants.ts` and `assistant.*` in `index.ts`:

- **Anyone** who can comment can start a conversation, change its provider or clear it; on a locked canvas, only the owner.
- **Asking** needs a signed-in person with a key for the assistant's provider and `KEYS_SECRET` set on the server (or, for Ollama, [what it needs](ai-assistant.md#ollama)), and no question pending. A question is 1–2,000 characters (`cleanQuestion()`).
- **Answers** are plain text, cut at 20,000 characters (`addMessage()`); the newest 40 messages are kept. A failure is kept as a message with `error: true`, in words.
- **Pending:** one question at a time. Clearing while it's pending drops the answer when it comes. On loading, `upgradeAssistant()` turns a question left pending by a restart into an error message.
- **Coordinates and size:** as a video's (`cleanAssistantFields()`, sizes within 240–2,000).
- **Deleting** keeps the assistant for a day for `assistant.restore`, like notes.
- **Copying a canvas** copies its assistants with their conversations, none pending.
- **Limit:** 20 assistants a canvas (`LIMITS.assistantsMax`), not counting deleted ones.
- **Its name:** the provider's assistant, "Claude assistant" (`assistantSubject()`), in History.

## Widget

A live data widget: a feed, shown one way. The widget is saved; its feed's data isn't (see [Live data](live-data.md)).

```ts
interface Widget {
  id: string;              // UUID
  canvasId: string;
  x: number;               // top left corner of its frame, in world coordinates
  y: number;
  w: number;               // the frame's size, 160–2,000 (LIMITS.widgetSizeMin/Max); new ones WIDGET_DEFAULT_SIZE[view]
  h: number;
  feedId: string;          // a feed feedInfo() knows: one of FEEDS ("sim.vehicles", "mbta.vehicles", "app.online", "coinbase.crypto"…), "aircraft.<IATA code>" for a listed airport ("aircraft.JFK"), or "flight.<callsign>" for one airline flight ("flight.RAM270")
  view: WidgetView;        // "map" | "chart" | "table" | "kpi" (shown as Number) | "3d" (aircraft feeds only: viewsFor())
  key: string | null;      // the one key it shows (a symbol, a counter), or null for all; a number with none shows the first
  z: number;               // layer order, shared with notes and diagrams (see Sticky note)
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}
```

Rules, in `src/server/widgets.ts`, the same as diagrams where they overlap:

- **Anyone** who can comment can add, change, move, resize or delete any widget; on a locked canvas, only the owner.
- **Feed and view must suit each other:** each feed has a kind (`FeedInfo.kind`), and `VIEWS_FOR_KIND` lists the views that can show it: `geo_point` map or table; `price_tick` chart, number or table; `status_event` table; `counter` number, chart or table; and aircraft feeds 3D too (`viewsFor()`, which adds `3d` for `isAircraftFeed()`). `requireCompatible()` refuses any other pairing, on create and on update, checking the feed and view the widget would end up with, before changing anything. Every kind can be a table.
- **Cleaning:** `cleanWidgetFields()`: `feedId` must be in `FEEDS`, `view` in `WIDGET_VIEWS`; `key` is text without control characters, up to 64 characters (`LIMITS.feedKeyMax`), empty meaning `null`; coordinates as a note's, `x` with `y`, `w` with `h`, sizes rounded within 160–2,000.
- **A new feed forgets the key:** a `widget.update` with a new `feedId` and no `key` sets `key` to `null`, since keys belong to one feed.
- **Changes:** `updateWidget()` says what changed: `setup` (feed, view or key), `position`, `size`, `order`. Nothing changed means nothing saved and `ok`. Comments pinned to a widget move with it.
- **Deleting** keeps the widget for a day for `widget.restore`, like notes and diagrams.
- **Limit:** 50 widgets a canvas (`LIMITS.widgetsMax`), not counting deleted ones.

## 3D model

A 3D model on a canvas: one from the library, or one made to order by an AI service, and how it looks.

```ts
interface CanvasModel {
  id: string;              // UUID
  canvasId: string;
  x: number;               // top left corner of its frame, in world coordinates
  y: number;
  w: number;               // the frame's size, 60–2,000 (LIMITS.modelSizeMin/Max); new ones MODEL_DEFAULT_SIZE (280). The app keeps w and h equal
  h: number;
  assetId: string;         // a model in MODEL_ASSETS (src/shared/modelLibrary.ts): "cube", "torus-knot", "seashell"…; or one made to order: "generated-<its file's SHA-256>", or "generating" (PENDING_ASSET) until it's made; or one uploaded: "uploaded-<its file's SHA-256>", or "uploaded-plain-<…>" if the file has no colours
  name: string | null;     // the name of one made to order ("Elephant teapot") or uploaded (its file's), at most 80 characters; null for a library model
  generation: ModelGeneration | null; // how it was asked for: { prompt, status: "working" | "ready" | "failed", progress (0–100), error }; null for a library model
  part: string | null;     // the one part of it shown, on its own (a part id of the library's: "seat"), taken out with model.extract; null for the whole model
  piece: number | null;    // the one piece of that part shown (a stool's legs' third: 2), from 0 to the part's `pieces` − 1, taken out of a part model with model.extract; null for the whole part, and always without a part
  color: string;           // "#rrggbb", lower case; new ones the library's colour for that model
  finish: Finish;          // "glossy" | "matte" | "faceted" | "metal" | "glow"
  materials: Record<string, string>; // furniture: each part's id to a material's id ({ frame: "oak", legs: "oak", seat: "mustard" }), every part; {} for other models, which use color and finish
  wireframe: boolean;      // drawn as the edges of its triangles only; new ones false
  explode: number;         // how far its pieces are pulled apart, 0 (together; new ones) to 1 (EXPLODE_LIMITS), to 1/100
  shape: ModelShape;       // { stretchX, stretchY, stretchZ, pinch, twist, bulge }; DEFAULT_SHAPE (1, 1, 1, 0, 0, 0) is the library's own
  orientation: ModelOrientation; // { x, y, z }: whole degrees about each axis, -180 to 180, three.js "XYZ" order; new ones DEFAULT_ORIENTATION (25, -30, 0). Models don't turn by themselves
  z: number;               // layer order, shared with notes, diagrams and widgets (see Sticky note)
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}
```

The library itself isn't stored: `MODEL_ASSETS` lists each model's id, name, category, description, search words, the colour and finish new ones get and, for furniture, its parts and each part's material for new ones. `MODEL_MATERIALS` lists the materials (id, name, group, colour, roughness, metalness, clear coat); their ids are stored, so they're never renamed or removed. Each model is a glTF 2.0 binary file, `public/models/<id>.glb`, with a picture, `public/models/<id>.webp` (see [Canvas](canvas.md#3d-models)).

Rules, in `src/server/models.ts`, the same as widgets where they overlap:

- **Anyone** who can comment can add, change, move, resize or delete any model; on a locked canvas, only the owner.
- **Cleaning:** `cleanModelFields()`: `assetId` must be in the library; `color` like `#3366ff` (stored in lower case); `finish` one of `FINISHES`; `shape` given whole, every number within `SHAPE_LIMITS` (stretch 0.25–4, pinch and bulge −1–1, twist −360–360 degrees), rounded to 1/1000 and twist to whole degrees; `orientation` given whole (`cleanOrientation()`), each angle within −180–180 degrees (`ORIENTATION_LIMITS`), rounded to whole degrees; `materials` an object of part ids to ids in `MODEL_MATERIALS` (`cleanMaterials()`), and only parts the model has (else refused); `wireframe` true or false; `explode` a number from 0 to 1 (`cleanExplode()`, `EXPLODE_LIMITS`), rounded to 1/100; coordinates as a note's, `x` with `y`, `w` with `h`, sizes rounded within 60–2,000.
- **Materials:** `materialsFor()` makes them whole: every part of the library model, with the material given or else the part's default. A new model starts from the library's; `materials` in an update may name some parts, the others keeping theirs, or taking the new model's defaults when `assetId` changes.
- **Changes:** `updateModel()` says what changed: `look` (library model, colour, finish, materials or wireframe), `shape` (reshaping or explosion: once, if both change), `orientation`, `position`, `size`, `order`. Nothing changed means nothing saved and `ok`; shapes and orientations are compared by value. Comments pinned to a model move with it.
- **Deleting** keeps the model for a day for `model.restore`, like notes, diagrams and widgets.
- **Taking apart:** `model.extract` replaces a whole model with parts (furniture) by a model of each part. `extractModel()` needs every part of it, once each, with a frame (`cleanExtractParts()`: coordinates as a note's, `size` as a model's); each new model has `part` set and the whole one's colour, finish, `materials` (all of them, so undo and copies keep them), wireframe, explosion, shape and orientation, and goes on top. The whole model is deleted (kept a day) and all of it saved and sent at once (`models.change`), or nothing is, if the parts would take the canvas over its limit. The browser works out the frames (`partPlaces()` in `modelScene.ts`, `layoutParts()` in `extractLayout.ts`; see [Canvas](canvas.md#3d-models)). A part model is reshaped and pulled apart on its own; its `part` stays until `assetId` changes, which makes it whole. Undo is a swap, as for erased strokes: `models.swap` brings back the whole model and deletes the parts, and redo the other way round (`modelSwap` in `src/client/undo.ts`). History records `model.extracted`, named by the whole model, and part models are named with their part ("Bar stool seat", `modelName()`).
- **Taking a part apart:** a part model (`piece` null) whose part has several pieces comes apart the same way into its pieces: every piece from 0 to the library's `pieces` for the part (`ModelPart.pieces`, the separate pieces `findPieces()` finds in its glTF primitive, in that order; `modelLibrary.test.ts` checks the counts against the files, also as the browser finds them, fitted on their own), once each, each entry naming the model's part and its `piece`. The server knows each part's count from the library, so it can check a request without the geometry. Pieces are named by number ("Bar stool legs, piece 2"). A piece can't be taken apart further. In `models.swap`, the model nearest whole among those changed (a whole model, else a whole part) says whether it's recorded as `model.restored` or `model.extracted`.
- **Made to order:** the assistant's `create_3d_model` tool adds these ([AI assistant, Making 3D models](ai-assistant.md#making-3d-models)); `model.create` and `model.update` take a `generated-…` id only while the server has its file, and never `generating`. While one is being made it's also stored with a `job` (the service's task, whose key, since when), which clients never get. It has no parts, and its `color`, `finish` and `materials` aren't used. A copied canvas shares the file, and leaves out models that aren't ready.
- **Uploaded:** its file is uploaded first (`POST /api/models`), then `model.create`, or `model.update` in another model's place, takes `uploaded-<SHA-256>` and a `name`, only while the server has the file. As one made to order, it has no parts and keeps its own look (`hasOwnLook()`), unless its id is `uploaded-plain-<SHA-256>`, which the browser gives a file without colours (an STL, most OBJs): that one is drawn in `color` and `finish`.
- **Limit:** 100 models a canvas (`LIMITS.modelsMax`), not counting deleted ones.
- **Upgrading:** `upgradeModel()` sets a missing `name`, `generation` or `job` to null, a missing `part` (or one the library model no longer has) to null, and a missing `piece` (or one the part no longer has) to null, a missing `wireframe` to false and a missing `explode` to 0, fills in missing `materials` (`{}`, or each part's default) and drops parts the model doesn't have, fills a missing `finish` or shape value with the library's, and a missing orientation or angle with `DEFAULT_ORIENTATION`, for files saved before they existed.

## Checklist

```ts
interface Checklist {
  id: string;              // UUID, generated by the server; a starting checklist keeps its place's id ("checklist", "sign-off", "theme-1-picks"…)
  canvasId: string;
  x: number;               // top left corner, in world coordinates
  y: number;
  w: number;               // its width, 200–1,200 (LIMITS.checklistWidthMin/Max); new ones CHECKLIST_DEFAULT_WIDTH (280). Its height follows its tasks
  title: string;           // one line, up to 100 characters; may be empty; new ones "Checklist"
  tasks: ChecklistTask[];  // in order, up to 50 (LIMITS.checklistTasksMax)
  z: number;               // layer order, shared with notes, diagrams, widgets and models (see Sticky note)
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}

interface ChecklistTask {
  id: string;              // made by the client that adds it: 1–64 letters, digits, _ or -, unique in the checklist
  text: string;            // one line, up to 200 characters; may be empty while it's being written
  done: boolean;
}
```

A checklist's height isn't stored: `checklistHeight()` in `src/shared/checklist.ts` works it out from its width and tasks (`CHECKLIST_LAYOUT`: its title, progress bar and one to three lines a task, by `taskLines()`), and `Checklists.tsx` draws to the same numbers.

Rules, in `src/server/checklists.ts`, the same as sticky notes where they overlap:

- **Anyone** who can comment can add, write in, tick, move or delete any checklist; on a locked canvas, only the owner.
- **Cleaning:** a title and a task's text are one line: control characters go, new lines and tabs become spaces (`cleanChecklistTitle()`, `cleanTaskText()`). Task ids must be unique (`cleanTasks()`); a pasted copy's tasks (`checklist.create`) get new ids from the server (`cleanNewTasks()`). Coordinates as a note's, `x` with `y`; the width is rounded within 200–1,200.
- **Ticks are their own change:** `checklist.tick` ticks or unticks one task (`tickTask()`). `checklist.update` sends the whole task list, but a task that's still there keeps its `done` (`updateChecklist()`): only a task coming back (undo) takes `done` from the message. So writing in a checklist never undoes someone else's tick.
- **Changes:** `updateChecklist()` says what changed (`content`: the title or tasks; `position`; `width`; `order`); nothing changed means nothing saved. Comments pinned to a checklist move with it.
- **Deleting** keeps the checklist for a day for `checklist.restore`, like notes.
- **Limit:** 200 checklists a canvas (`LIMITS.checklistsMax`), not counting deleted ones.
- **Starting checklists:** the demo, planets, ceramics and workshop kinds start with checklists (`STARTING_CHECKLISTS` in `src/shared/checklist.ts`), added as ordinary checklists by `seedChecklists()` when the canvas is made, by its owner. Canvases made before checklists could be edited had fixed ones drawn with the kind's items; the server adds theirs at start-up (`seedCanvasChecklists()` in `index.ts`). Each keeps its place's id, so comments pinned to the fixed checklist stay on it, and gets a low `z` (1, 2…), so it's below everything added later. `ChecklistStore` marks the canvas's file `seeded: true`, so they're added once, and one that was deleted doesn't come back.

## Highlighter stroke

```ts
interface Stroke {
  id: string;              // UUID, generated by the server
  canvasId: string;
  x: number;               // top left corner of the box around the line and its thickness, in world coordinates
  y: number;
  w: number;               // the box's size: the line's extent plus its thickness
  h: number;
  points: number[];        // x0, y0, x1, y1, …, relative to (x, y), rounded to 0.01; 1 to 1,000 points (LIMITS.strokePointsMax); one point is a dot
  color: HighlighterColor; // "yellow" | "green" | "pink" | "blue" | "orange" | "purple" (HIGHLIGHTER_COLORS)
  width: number;           // thickness in world units, 0.01–4,000: the size chosen (HIGHLIGHTER_SIZES: 6, 12, 24 or 40 screen pixels) ÷ the zoom it was drawn at
  z: number;               // layer order, shared with notes, diagrams, widgets, models and checklists (see Sticky note)
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}
```

Rules, in `src/server/strokes.ts`:

- **Anyone** who can comment can draw, recolour, move or delete any stroke; on a locked canvas, only the owner.
- **Drawing:** `stroke.create` sends the line's points in world coordinates (`cleanStrokePoints()`: pairs of finite numbers within ±1,000,000, at most 1,000 points). `createStroke()` fits the box around them and the thickness, and keeps the points relative to its top left, so moving a stroke changes only `x` and `y`. The client simplifies the line before sending it (`simplifyStroke()` in `Strokes.tsx`: points within half a screen pixel of the line are dropped, more if it's still over 1,000). A new stroke goes on top (`topZ()`).
- **Changes:** `stroke.update` changes only the colour, the position (`x` with `y`, rounded to 0.1) or the layer order; the points can't change. `updateStroke()` says what changed (`color`, `position`, `order`); nothing changed means nothing saved.
- **Not for comments:** comments aren't pinned to strokes (`itemAt()` skips them), so a circle drawn around something doesn't take its comments.
- **Deleting** keeps the stroke for a day for `stroke.restore`, like notes.
- **Erasing:** `stroke.erase` sends the eraser's path (cleaned like a line's points) and its radius in world units (cleaned like a thickness). `eraseStrokes()` cuts every live stroke on the canvas the path reaches, with `eraseStroke()` in `src/shared/stroke.ts` (the browser previews with the same code): each one cut is deleted (kept a day, like any) and the pieces left of it become new strokes, with new ids and its colour, thickness, `z`, `createdBy` and `createdAt`, `updatedBy` the person erasing. All of it is saved and sent at once (`strokes.change`), or nothing is, if the pieces would take the canvas over its limit. Strokes aren't changed in place, so undo is a swap: `strokes.swap` brings back the strokes cut (if deleted within the day) and deletes the pieces, and redo the other way round (`strokeSwap` in `src/client/undo.ts`).
- **Limit:** 2,000 strokes a canvas (`LIMITS.strokesMax`), not counting deleted ones.

## Thread

```ts
interface Thread {
  id: string;              // UUID, generated by the server
  canvasId: string;        // the canvas it's on
  createdAt: string;       // ISO 8601
  updatedAt: string;       // changes on every edit, like, reply, delete or resolve
  anchor: Anchor;          // where it's pinned; every thread has one
  resolved: boolean;
  resolvedBy: string | null;
  resolvedAt: string | null;
  comments: Comment[];     // flat list in creation order; nesting comes from parentId
  events: ThreadEvent[];   // resolved, reopened and moved, oldest first
}
```

## Thread event

```ts
interface ThreadEvent {
  type: "resolved" | "reopened" | "moved";
  by: string;              // who did it
  at: string;              // ISO 8601
}
```

Events are shown in the conversation ("Ann resolved this thread") but are not comments: they can't be replied to, liked, edited or deleted, they don't count as replies, and playback skips them. `setResolved()` adds one on every actual change, and none when the state is already what was asked; `moveThread()` adds a `moved` event when the anchor changes. `timeline()` in `src/client/timeline.ts` places them among the top-level comments by time.

## Comment

```ts
interface Comment {
  id: string;              // UUID
  parentId: string | null; // null: top level of the thread; otherwise the comment replied to
  author: string;
  body: string;
  createdAt: string;
  editedAt: string | null; // set when the author edits the text
  likes: string[];         // usernames
  deleted: boolean;        // placeholder kept because it still has replies
}
```

The first comment of a thread is the one that started it. The pin shows its author's initial.

## Anchor

```ts
interface Anchor {
  objectId: string | null; // canvas item the pin was dropped on, e.g. "image"
  x: number;               // world (canvas) coordinates, not screen pixels
  y: number;
  zoom: number | null;     // commenter's zoom when placing the pin; null for older pins
}
```

World coordinates are the canvas's own units. At 100% zoom, one unit is one CSS pixel. See [Canvas internals](canvas.md) for how they map to the screen.

## Avatars

```ts
type Avatars = Record<string, string>; // username → "#rrggbb"
```

Avatar colours are stored per **username**, not per comment, so a colour change applies everywhere at once, including to old comments. The initials are worked out from the name on the client (`initials()` in `src/client/avatar.tsx`) and aren't stored.

**Accounts:** people who signed in with Google or GitHub are stored by `AccountStore` (`src/server/auth.ts`) in `<DATA_DIR>/accounts.json`:

```ts
interface Account {
  id: string;              // "github:<their GitHub id>" or "google:<their Google sub>"
  provider: "google" | "github";
  name: string;            // their name in the app: set at the first sign-in, then kept
  picture: string | null;  // an https address from the provider
  createdAt: string;
  lastSignInAt: string;
}
```

- **A name that's theirs:** an account's name can't be typed by anyone else (`hello` is refused, case ignored), so everything the app already decides by name, such as owning a canvas or editing a comment, is safe for them. A signed-in connection's `hello` uses the account's name, whatever it says.
- **No clashes:** a new account whose name someone already uses (a name with an avatar colour, or a canvas owner, in `nameUsedByTyping()`), or another account has, gets " (GitHub)" or " (Google)" added, then a number (`accountName()`).
- **Kept:** no emails, tokens or anything else from the provider. A later sign-in only updates the picture.
- **Sent to clients** as `accounts`: name → provider and picture (`AccountStore.public()`).

**What people have read** is stored by `ReadStore` (`src/server/reads.ts`) in `<DATA_DIR>/reads.json`, by account id:

```ts
interface Reads {
  since: string;                    // when this began for them: earlier comments aren't new
  threads: Record<string, string>;  // thread id → when the last comment they've seen in it was written; at most 1,000 (READS_MAX)
}
```

- **What's new isn't stored.** `newFor()` in `src/shared/newForYou.ts` works it out from a thread's comments and these times. A comment is new for Ada when it's later than both, not hers, a robot user's or deleted, and one of: it's in a thread where she or her assistant wrote before it, it has her name after `@` (`peopleMentioned()`), her assistant wrote it, or it starts a thread on her canvas.
- **Past 1,000 threads,** the one read longest ago goes, and `since` moves up to it (`withRead()`), so it doesn't look new again.
- **A canvas that's deleted** takes its threads' times along (`ReadStore.forget()`).
- **A typed name's** are only in the browser (`localStorage`, `canvas-comments:reads`), for the last name used there, and start at the browser's own time.

**Access tokens:** a signed-in person's personal access tokens for the [MCP endpoint](mcp.md#access-tokens) are stored by `TokenStore` (`src/server/tokens.ts`) in `<DATA_DIR>/tokens.json` (written with mode 600):

```ts
interface StoredToken {
  id: string;
  accountId: string;        // the Account it acts as
  name: string;             // what it's for, at most 60 characters
  handle: string | null;    // the one word its owner mentions it by in a comment ("@Cursor"), unique among their tokens; null for tokens saved before handles, set on load
  scope: "comment" | "edit"; // what an assistant may do with it (TOKEN_SCOPES); "comment" for tokens saved before scopes, set on load
  hint: string;             // the token's last 4 characters
  hash: string;             // SHA-256 of the whole token, hex: the token itself is never stored
  createdAt: string;
  expiresAt: string;        // 90 days after createdAt
  lastUsedAt: string | null; // saved at most once an hour
}
```

Expired tokens are dropped when the file loads. The browser sees `AccessToken` (`src/shared/protocol.ts`): the same without `accountId` and `hash`.

**API keys:** a signed-in person's own keys for AI providers are stored by `ApiKeyStore` (`src/server/apiKeys.ts`) in `<DATA_DIR>/secrets/api-keys.json` (mode 600), encrypted with AES-256-GCM under `KEYS_SECRET`: one entry per account and provider with the nonce, tag and ciphertext, the key's last 4 characters (`hint`), `addedAt` and `checkedAt`. The `secrets` folder is left out of `GET /api/export`, so backups never hold keys. The browser sees `ApiKeyInfo` (`src/shared/ai.ts`): provider, hint and dates. See [AI assistant and API keys](ai-assistant.md#keys).

Names without a stored colour, such as authors from before avatars, get `fallbackColor(name)`: a palette colour picked from a hash of the name, so it's the same on every screen.

## Rules

The rules are enforced on the server in `src/server/threads.ts`, never only in the UI.

| Action | Rule |
|---|---|
| Any write | The connection must have sent `hello` with a username first |
| Create thread | Body is cleaned; anchor is required and validated ("A comment needs a position on the canvas.") |
| Add comment | The parent, if given, must exist and not be deleted |
| Edit | Author only; not on deleted comments; `editedAt` set only if the text changed |
| Like | Toggles; not on deleted comments |
| Delete | Author only, or the person an assistant's reply was for (its author is `mentionReplyName()` for them, "Claude (for Ada)", or `agentNameFor()` their name, as the first were; see [AI assistant](ai-assistant.md#mentions-in-comments)). With replies: becomes a placeholder (body and likes cleared). Without replies: removed, along with any placeholders left with no replies. When the last comment goes, the thread is removed. `deleteCommentKeeping()` keeps what was removed for a day (see [Deleted comments](#deleted-comments)) |
| Restore | Only whoever deleted the comment, within 24 hours, once (`restoreComment()`). Removed comments go back where they were, after the nearest comment that came before them and is still there; a placeholder gets its text and likes back. Replies and other changes made since stay. A comment whose parent has since gone becomes top-level. If the delete removed the thread, the whole thread comes back as it was. Counts against the thread and comment limits |
| Resolve / reopen | Anyone; records `resolvedBy` and `resolvedAt`, cleared on reopen, and adds a `resolved` or `reopened` event. No change, no event. `threads.resolve` resolves, or with `resolved: false` reopens, many at once (`resolveThreads()`) |
| Move | The thread's starter (its first comment's author, kept on a deleted placeholder) or the canvas's owner (`moveThread()`); on a locked canvas, the owner only. The anchor is validated like a new one. Adds a `moved` event; the same anchor changes nothing |

## Validation and limits

Limits are in `LIMITS` in `src/shared/protocol.ts`:

| Field | Limit |
|---|---|
| Username | 1–40 characters after cleaning; not starting with "✨ " (`isAgentName()`), and not like "Claude (for Ada)" or "Claude 2 (for Ada)" (`mentionReplyOwner()`): both are kept for AI assistants |
| Comment body | 1–4000 characters after cleaning |
| `anchor.objectId` | Up to 128 characters |
| `anchor.zoom` | 0.1–64 (the canvas zoom range) |
| `anchor.x`, `anchor.y` | Finite numbers |
| Avatar colour | `#rrggbb` (`AVATAR_COLOR_PATTERN`), stored in lower case |
| `requestId` on any change | 1–64 characters (`requestIdMax`). Not stored; an invalid one is left out, not refused |
| `threadIds` in `threads.resolve` | 1–500 strings (`batchMax`), duplicates removed (`cleanThreadIds`) |
| WebSocket message | 1 MB (`messageBytesMax`), room for 500 items in `items.create` |
| Threads, on all canvases | 2000 (`threadsMax`) |
| Canvases | 100 (`canvasesMax`) |
| Canvas name | 1–60 characters after cleaning (`canvasNameMax`); whitespace collapsed |
| Thumbnail | A `data:image/(webp|png|jpeg);base64,` URL of at most 45,000 bytes (`thumbnailBytesMax`), whose first bytes match its type (`cleanThumbnail`) |
| Thumbnail key | 1–64 letters, digits, `_`, `.` or `-` (`thumbnailKeyMax`) |
| Robot users | A whole number from 0 to 50 (`robotsMax`); missing means 0 (`cleanRobots`) |
| Comments in one thread | 500 (`commentsPerThreadMax`), counting deleted placeholders |
| Sticky notes | 500 a canvas (`notesMax`); text up to 400 characters (`noteTextMax`); coordinates within ±1,000,000 (`noteRange`), rounded to 0.1 |
| Diagrams | 200 a canvas (`diagramsMax`); Mermaid text up to 20,000 characters (`diagramSourceMax`); size 80–4,000 (`diagramSizeMin`, `diagramSizeMax`); coordinates as notes |
| Widgets | 50 a canvas (`widgetsMax`); size 160–2,000 (`widgetSizeMin`, `widgetSizeMax`); `key` up to 64 characters (`feedKeyMax`); coordinates as notes |
| Checklists | 200 a canvas (`checklistsMax`); 50 tasks each (`checklistTasksMax`); a task up to 200 characters (`checklistTaskMax`), a title up to 100 (`checklistTitleMax`); width 200–1,200 (`checklistWidthMin`, `checklistWidthMax`); coordinates as notes |
| Highlighter strokes | 2,000 a canvas (`strokesMax`); 1,000 points each (`strokePointsMax`), within ±1,000,000, rounded to 0.01; thickness 0.01–4,000 (`strokeWidthMin`, `strokeWidthMax`); moves as notes |
| AI assistants | 20 a canvas (`assistantsMax`); a question up to 2,000 characters (`assistantQuestionMax`), an answer up to 20,000 (`assistantAnswerMax`), 40 messages (`assistantMessagesMax`); size 240–2,000 (`assistantSizeMin`, `assistantSizeMax`); coordinates as notes |
| Videos | 100 a canvas (`videosMax`); link up to 2,000 characters (`videoUrlMax`), one `parseVideoLink()` accepts; size 160–4,000 (`videoSizeMin`, `videoSizeMax`); coordinates as notes |
| Shapes | 1,000 a canvas (`shapesMax`); a path 2–1,000 points (`shapePointsMax`); size 1–20,000, a line's -20,000–20,000 (`shapeSizeMax`); text up to 5,000 characters (`shapeTextMax`); stroke 0–40 (`shapeStrokeMax`); a fill's opacity 0.05–1 (`shapeOpacityMin`); corner radius 0–1,000 (`shapeRadiusMax`); font size 8–400 (`shapeFontMin`, `shapeFontMax`); coordinates as notes |
| Pictures | 200 a canvas (`imagesMax`); an uploaded file up to 8 MB (`imageBytesMax`), and 100 MB of new files a day per person (`UPLOAD_QUOTA_MB`), a PNG, JPEG, GIF or WebP by its first bytes; the browser scales bigger ones to at most 2,560 px on their longest side first (`imageEdgeMax`); name up to 200 characters (`imageNameMax`); size 8–8,000 (`imageSizeMin`, `imageSizeMax`); coordinates as notes |
| Background picture | `null`, an id in `CANVAS_WALLPAPERS`, or an uploaded file (`IMAGE_FILE`) |
| 3D models | 100 a canvas (`modelsMax`); an uploaded file up to 25 MB (`modelBytesMax`) and 500,000 triangles (`modelTrianglesMax`), counted in the same 100 MB a day as pictures; size 60–2,000 (`modelSizeMin`, `modelSizeMax`); shape within `SHAPE_LIMITS`; orientation within `ORIENTATION_LIMITS`; coordinates as notes |
| Feed events | Not from clients: from the server's feeds, checked by `normalize()` (see [Live data](live-data.md#normalising)) |

Cleaning removes control characters and trims whitespace. Usernames also have internal whitespace collapsed to single spaces. A failed check throws `UserError`, whose message is sent back to the client that caused it.

## Storage

`ThreadStore` in `src/server/store.ts` keeps every thread in a `Map` in memory, and saves each thread to `<DATA_DIR>/threads/<threadId>.json`. `CanvasStore` does the same for canvases, in `<DATA_DIR>/canvases/<canvasId>.json`, and `NoteStore` for sticky notes, one file per canvas: `<DATA_DIR>/notes/<canvasId>.json` (`{ id, notes: [...] }`), deleted notes included until they expire. `DiagramStore` keeps diagrams the same way, in `<DATA_DIR>/diagrams/<canvasId>.json` (`{ id, diagrams: [...] }`), `WidgetStore` widgets, in `<DATA_DIR>/widgets/<canvasId>.json` (`{ id, widgets: [...] }`), `ModelStore` 3D models, in `<DATA_DIR>/models/<canvasId>.json` (`{ id, models: [...] }`), `ChecklistStore` checklists, in `<DATA_DIR>/checklists/<canvasId>.json` (`{ id, checklists: [...], seeded? }`), `StrokeStore` highlighter strokes, in `<DATA_DIR>/strokes/<canvasId>.json`, `VideoStore` videos (their links), in `<DATA_DIR>/videos/<canvasId>.json` (`{ id, videos: [...] }`), `ImageStore` pictures (which file each shows, not the files: see [Uploaded files](#uploaded-files)), in `<DATA_DIR>/images/<canvasId>.json` (`{ id, images: [...] }`), `AssistantStore` AI assistants with their conversations, in `<DATA_DIR>/assistants/<canvasId>.json` (`{ id, assistants: [...] }`), and `ShapeStore` shapes and text boxes, in `<DATA_DIR>/shapes/<canvasId>.json` (`{ id, shapes: [...] }`; with `STORAGE=postgres`, rows of kind `shapes` in `items`, listed in `ITEM_KINDS` in `persistence.ts`); all of them are a `CanvasItemStore`, which drops expired deleted items on load and in `prune()`, and deletes a canvas's file with the canvas. All are built on `JsonStore`, so the points below apply to all of them.

- **The default canvas:** on start, `CanvasStore.load()` creates `demo.json` ("Demo canvas", template `demo`) if it's missing, dated from the oldest thread. Renaming it is kept.

- **Loading:** at startup, every `.json` file in the folder is read. Unreadable files are skipped with a warning.
- **Upgrading old files:** `upgrade()` fills in fields added after a file was written. For example, a canvas's `locked` defaults to `false`, `thumbnail` to `null` and `robots` to `0`; a thread's `canvasId` defaults to `"demo"`, `resolved` to `false`, `anchor.zoom` to `null`, and `events` to `[]` (or, for a thread already resolved, one `resolved` event from `resolvedBy` and `resolvedAt`), so older data keeps working. **When you add a field, add its default here.**
- **Old robot names:** robots were called "Robot Ada" before they were "🤖 Ada". When threads, deleted comments and history logs load, `currentName()` in `robots.ts` renames the 50 old robot names wherever a name is stored (a comment's `author` and `likes`, a thread's `resolvedBy` and events, a history entry's `by`), and the file is saved again if anything changed. Other names, including "Robot" on its own or "Robot Zorro", are left alone.
- **Threads without a position:** files written before every thread needed an anchor are given one by `ThreadStore.load()`: a column just left of the placeholder items (`UNPINNED_START` in `store.ts`, x = -520 from y = -240, 48 apart, oldest first), at zoom 1. The new anchor is saved straight away and logged (`Thread … had no position; pinned at …`), so it happens once.
- **Atomic writes:** each save writes `<id>.json.tmp`, then renames it over `<id>.json`. A crash never leaves a half-written file.
- **Ordering:** writes for the same thread are queued, so they land in the order they were made.
- **Shutdown:** on `SIGTERM` or `SIGINT` the server closes connections and waits for queued writes (`flush()`) before exiting.
- **Safety:** file names come only from server-generated UUIDs. `fileFor()` rejects anything else, so a path can never leave the folder.

### Deleted comments

So that whoever deleted a comment can bring it back with [undo](client.md#undo-and-redo), `TrashStore` in `store.ts` keeps a copy of each delete, built on `JsonStore` like threads, in `<DATA_DIR>/trash/<commentId>.json`:

```ts
interface TrashEntry {        // src/server/threads.ts
  id: string;                 // the comment's id
  canvasId: string;
  threadId: string;
  by: string;                 // who deleted it: the only person who can restore it
  at: string;
  comment: Comment;           // the comment before the delete
  removed: Comment[];         // comments the delete took out: it, and placeholders left without replies
  thread: Thread | null;      // the whole thread before the delete, if it removed the thread
  order: string[];            // the thread's comment ids before the delete: where to put them back
}
```

- **How long:** 24 hours (`LIMITS.trashTtlMs`). Expired copies are dropped when the server starts and by the heartbeat every 30 s. Restoring a comment deletes its copy. Deleting a canvas deletes its copies.
- **Privacy:** a deleted comment's text stays on the server for up to a day. It's only sent back to the person who deleted it, and only when they restore it.
- **Why the server keeps it:** in Figma, deleted objects live in the deleting client's undo buffer. Here, comments have authors, so a client sending back "deleted" comments could invent comments in anyone's name. Keeping the copy on the server means a restore can only bring back what was really there.

**Avatars** are kept by `AvatarStore` in `src/server/avatars.ts`, in one file: `<DATA_DIR>/avatars.json`. It uses the same queued, temp-file-and-rename writes, and invalid entries are skipped on load. There are no accounts, so a name's colour is whatever was most recently chosen with it.

Because state is in memory and on one disk, the app must run as **a single instance**.

## History

Every change to a canvas is recorded, for its **History** panel:

```ts
interface HistoryEntry {
  id: string;
  type: HistoryType;   // canvas.created, canvas.copied (from: the original's name), canvas.opened (from a file), canvas.renamed, canvas.locked, canvas.unlocked,
                       // canvas.background, canvas.wallpaper and canvas.grid (from, to: the names, "Default" → "Sky", "None" → "Aurora", "Dots" → "Lines"), canvas.snap (to: "on" or "off"), thread.created,
                       // thread.moved, thread.resolved, thread.reopened, threads.resolved, threads.reopened,
                       // thread.deleted, thread.restored, comment.added, comment.edited, comment.deleted,
                       // comment.restored, note.added, note.edited, note.recoloured, note.moved,
                       // note.deleted, note.restored, diagram.added, diagram.edited, diagram.moved,
                       // diagram.deleted, diagram.restored, widget.added, widget.edited (feed, view or key),
                       // widget.moved, widget.resized, widget.deleted, widget.restored, model.added, model.generated (one made to order is ready),
                       // model.edited (library model, colour, finish, materials or wireframe), model.reshaped (shape or explosion), model.turned, model.moved,
                       // model.resized, model.deleted, model.restored, model.extracted, checklist.added, checklist.edited (title or tasks),
                       // checklist.ticked, checklist.unticked, checklist.moved, checklist.deleted, checklist.restored,
                       // stroke.added, stroke.recoloured, stroke.moved, stroke.deleted, stroke.restored, stroke.erased, items.added (several at once: count), items.hidden, items.shown, items.locked, items.unlocked (count),
                       // video.added, video.changed (a new link), video.moved, video.resized, video.deleted, video.restored,
                       // image.added, image.moved, image.resized, image.deleted, image.restored,
                       // shape.added, shape.edited (type, look or text), shape.moved, shape.resized, shape.deleted, shape.restored,
                       // component.made, component.unmade, component.copied, component.reset, component.detached, component.attached,
                       // colour.added, colour.changed, colour.renamed, colour.deleted (a named colour, with its name as subject),
                       // assistant.added, assistant.changed (a new provider), assistant.moved, assistant.resized, assistant.deleted,
                       // assistant.restored, assistant.asked, assistant.cleared
  at: string;
  by: string | null;   // null: the default canvas's creation
  threadId?: string;   // the thread it's about (it may since be deleted)
  noteId?: string;     // the sticky note it's about
  diagramId?: string;  // the diagram it's about
  widgetId?: string;   // the widget it's about
  modelId?: string;    // the 3D model it's about
  checklistId?: string; // the checklist it's about
  strokeId?: string;   // the highlighter stroke it's about (stroke.added: the first of a run)
  videoId?: string;    // the video it's about
  imageId?: string;    // the picture it's about
  shapeId?: string;    // the shape or text box it's about
  assistantId?: string; // the AI assistant it's about
  subject?: string;    // the thread's or note's first words, the diagram's title, the widget's feed and view ("Prices (simulated) · Chart"), the model's library name ("Torus knot"), the checklist's title, the video's name ("YouTube video"), the picture's name, or the assistant's ("Claude assistant"), at the time (none for note.edited)
  from?: string;       // canvas.renamed: the old name
  to?: string;         // canvas.renamed: the new name; comment.added and .edited: the comment's first words; checklist.ticked and .unticked: the task
  count?: number;      // threads.resolved and threads.reopened
  recorded: boolean;   // false: rebuilt from the threads (below)
}
```

- **Recording:** `record()` in `index.ts` runs after each change is saved: it appends the entry and sends `history.add` to everyone on the canvas. Entries use the change's own time where it has one (a comment's `createdAt`, an event's `at`). Likes and thumbnails aren't recorded. A **Resolve all** of several threads is one `threads.resolved` entry, and undoing it one `threads.reopened`. Typing in a note is saved as it goes, so text changes by the same person to the same note within 2 minutes are one `note.edited` entry (`folds` in `NOTE_RULES`, done by `SharedItems` in `sharedItems.ts`), with no text, since it would be half written. Diagram edits are grouped the same way (`DIAGRAM_RULES`), named by the diagram's title; a new size alone isn't recorded, since it follows the drawing, and neither is a new layer order. Widgets record each change on its own (`WIDGET_RULES`), named by `widgetSubject()`; `widget.edited` names the widget as it is after the change, and a layer order isn't recorded. Models (`MODEL_RULES`, named by their library name, `modelSubject()`) group new looks, reshapings, and turns (`model.turned`), by the same person to the same model within 2 minutes into one entry, since trying colours or dragging a slider is one change; moves and resizes are recorded each time, and a layer order isn't. Checklists (`CHECKLIST_RULES`, named by their title) group writing in them like notes; each tick or untick is its own entry, naming the task; a new width or layer order isn't recorded. Highlighter strokes (named by nothing: a line has no words) group strokes drawn, or erased, by the same person within 2 minutes into one entry (`recordStroke()`), and recolourings or moves of the same stroke the same way (`STROKE_RULES`); a layer order isn't recorded. Videos record each change on its own (`VIDEO_RULES`, named by `videoSubject()`); `video.changed` names the video as it is after the change, and a layer order isn't recorded. Pictures record each change on its own (`IMAGE_RULES`), named by the picture's name; a layer order isn't recorded. AI assistants (`recordAssistantChange()`, named by `assistantSubject()`) record each change on its own; `assistant.changed` has the old and new assistant in `from` and `to`, `assistant.asked` the question's first 80 characters in `to`; answers and a layer order aren't recorded. Undo and redo are recorded like any change: a restore is `comment.restored`, or `thread.restored` when the whole thread comes back. **A new kind of change needs a `record()` call and a `HistoryType`.**
- **Storage:** `HistoryStore` in `src/server/history.ts` keeps one append-only file per canvas, `<DATA_DIR>/history/<canvasId>.jsonl`, one JSON entry per line, written in order through a queue per canvas and flushed on shutdown. A log is read the first time it's asked for and kept in memory. When it passes 2,000 entries, it's rewritten with the latest 500 (`LIMITS.historyMax`). Unreadable lines are skipped. Deleting a canvas deletes its history.
- **Before recording began:** `rebuiltHistory()` turns what the canvas and its threads keep into entries (`recorded: false`): the canvas's creation, each thread's start, replies, edits, and `resolved`, `reopened` and `moved` events. Only those before the first recorded entry are used (`since`), so nothing appears twice. Renames, locks, likes and deleted comments or threads from then left no trace.
- **Sent:** `historyOf()` merges both, latest first, and sends at most `LIMITS.historyMax` (500).

## Thumbnails

`ThumbnailStore` in `src/server/thumbnails.ts` keeps each canvas's thumbnail as `<DATA_DIR>/thumbnails/<canvasId>.<type>` (written to a temporary file of its own, `<file>.<random>.tmp`, then renamed, so two saves at once don't clash). What it is (`key`, `at`, `type`) is in the canvas's own file. A new thumbnail replaces the old one, and deleting a canvas deletes its thumbnail. `GET /thumbnails/<canvasId>` serves it, with a year's caching: its address carries `?v=<at>`, so a new one has a new address (`thumbnailUrl()` in `protocol.ts`). How the client makes them is in [Canvas internals](canvas.md#thumbnails).

**Type previews as thumbnails:** a canvas's items are its type's fixed set, so its thumbnail can be its type's preview, made in advance by `npm run template-previews` (`public/templates/<type>.webp`, and `keys.json` with each picture's items fingerprint). `TemplatePreviews` reads them from the built client (`dist/client/templates/`). `addTemplateThumbnail()` in `index.ts` gives one to every canvas without a thumbnail when the server starts, which is how canvases from before thumbnails, including locked ones nobody else could capture, get one, and to each new canvas when it's created. They're saved like captured ones, with the fingerprint, so browsers see them as current and don't capture again; if a type's items change, the fingerprints differ and the next visitor captures a new picture. Blank canvases get none. Missing preview files mean no thumbnail, never an error.
