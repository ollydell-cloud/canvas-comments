---
title: Realtime protocol
sidebar_label: Realtime protocol
---

# Realtime protocol

Clients talk to the server over one WebSocket at `/ws`. Every message is a JSON object with a `type` field. The exact types are `ClientMessage` and `ServerMessage` in `src/shared/protocol.ts`. The same API is described in an [AsyncAPI 3.0 document](asyncapi.md), served at `/asyncapi.yaml`; `/asyncapi` opens it in AsyncAPI Studio.

**Bad messages:** a message over the size limit (`maxPayload`), or that isn't valid WebSocket data, closes that connection (code 1009 when it's too big), and the client reconnects. The server logs it and carries on for everyone else: `ws.on("error")` in `index.ts` and `feeds/service.ts`, without which Node would stop the whole process. A message that isn't a JSON object only gets an `error`.

**Compression:** the server offers the `permessage-deflate` extension, which browsers accept by themselves, so messages are JSON in the code and in the browser's developer tools but compressed on the wire. Only messages over 1 KB are compressed (`threshold` in `index.ts`): snapshots, threads, history, lists and robots' pointer batches; a single pointer or typing message gains nothing. Each connection keeps its compression context, so repeated messages shrink further. Measured on the local data: a 105-thread `snapshot` goes from 185 KB to 37 KB, and 10 s of 20 robots' pointers from 68 KB to 13 KB. `maxPayload` (64 KB) applies after decompression, so a compressed message can't unpack into more. Binary encodings were measured too (MessagePack): 17% smaller than JSON uncompressed, and within 4% of it once both are compressed, so JSON stays.

## Connection lifecycle

1. The client opens `ws(s)://<host>/ws`. The server's first message is `version`.
2. It sends `hello` with its username and the canvas it shows (`canvasId`), or no canvas for the list of canvases.
3. On a canvas, the server replies with `avatars` (everyone's avatar colours), a `snapshot` of the canvas and its threads, and the current `typing` state, and broadcasts `presence` to everyone on that canvas. Without a canvas, it replies with `avatars` and `canvases`. If the `hello` set a new colour for that name, `avatars` is broadcast to everyone instead.
4. From then on, the client sends intents and receives updates.

## Canvases

Every thread belongs to one canvas (`thread.canvasId`). Each connection is in one place, set by its latest `hello`: a canvas, or the **index** (the list of canvases). The server keeps this in `rooms` in `src/server/index.ts`.

- **On a canvas:** the connection gets only that canvas's threads, `presence` and `typing`, and thread messages act only on that canvas. A thread on another canvas counts as missing ("That thread no longer exists."), and `threads.resolve` skips it. `thread.create` needs a canvas ("Open a canvas first.").
- **On the index:** the connection gets `canvases`, the list with counts and who's on each canvas, again after every change to a thread or canvas and whenever someone opens or leaves a canvas.
- **Unknown canvas:** a `hello` naming a canvas that doesn't exist gets an `error` with `code: "canvas-not-found"` ("That canvas doesn't exist."), and the connection is on no canvas and not on the index until its next `hello`. The client shows "Canvas not found".
- **Owners and locks:** a canvas's owner is `createdBy`, by name (`requireOwner()` in `canvases.ts`). On a locked canvas, `currentCanvas()` and `requireThread()` in `index.ts` call `requireUnlocked()`, so every thread change from anyone else is refused ("This canvas is locked. Only Ann can change it."), and `typing` from them counts as `null`. Locking clears everyone else's typing.
- **The default canvas:** `demo` ("Demo canvas"), created on first start; threads saved before canvases existed belong to it. Its address is `/c/demo`.
- **The client** opens one connection per page: the index, or one canvas. See [Client application](client.md#pages-and-addresses).

The server sends updates only after it has applied and saved a change. The client never updates its own state ahead of the server, so a change appears for its author at the same moment as for everyone else.

## Client → server

| `type` | Fields | Effect |
|---|---|---|
| `hello` | `author`, `color?`, `canvasId?` | Sets the connection's username, optionally its avatar colour (`#rrggbb`), and the canvas it shows (none for the index). Must come first; sending it again moves the connection |
| `canvas.create` | `name`, `template`, `robots?`, `requestId?` | New canvas. `template` is one of `CANVAS_TEMPLATES` (`"blank"`, `"demo"`, `"shapes"`, `"planets"`, `"ceramics"`, `"workshop"`). `robots`: how many [robot users](#robot-users), 0 to 50, default 0. Answered with `canvas.upsert` |
| `canvas.copy` | `canvasId`, `requestId?` | A copy of any canvas, locked or not, owned by the sender: named "Copy of …" (`copyName()`), unlocked, with the original's type, robots, background colour and picture, grid and snapping, thumbnail, and live sticky notes, diagrams, widgets, 3D models, highlighter strokes, videos, pictures (the same uploaded files) and AI assistants (new ids; assistants keep their conversation, with none pending), and checklists (their ids kept, since ids are per canvas). Comments and history aren't copied; its history starts with `canvas.copied`. Answered with `canvas.upsert` |
| `canvas.open` | `openId`, `requestId?` | Makes the canvas of a [file](canvas-file.md) that was sent to `POST /api/canvas-files`, owned by the sender. `openId` is that request's answer: it works once, within 5 minutes. Answered with `canvas.upsert` |
| `canvas.rename` | `canvasId`, `name`, `requestId?` | Anyone can rename an unlocked canvas; on a locked one, only its owner |
| `canvas.options` | `canvasId`, `background?`, `wallpaper?`, `grid?`, `snap?`, `requestId?` | Changes the canvas's background colour (an id in `CANVAS_BACKGROUNDS`), background picture (`wallpaper`: an id in `CANVAS_WALLPAPERS`, an image file uploaded first with `POST /api/images` (`IMAGE_FILE`; one that isn't there is refused), or `null` for none), grid (`"dots"`, `"lines"` or `"none"`) or snapping, any of them. Anyone, unless it's locked. Records one history entry per option that changed (`canvas.background`, `canvas.wallpaper`, `canvas.grid`, `canvas.snap`). Answered with `canvas.upsert`, or `ok` when nothing changed |
| `canvas.lock` | `canvasId`, `locked`, `requestId?` | Owner only. While locked, the server refuses every change to the canvas or its threads from anyone else. Answered with `canvas.upsert` |
| `canvas.delete` | `canvasId` | Owner only. Deletes the canvas, its threads and its thumbnail. Answered with `canvas.remove` |
| `canvas.thumbnail` | `canvasId`, `key`, `image` | A picture of the canvas's items (see [Canvas internals](canvas.md#thumbnails)). From someone on that canvas; on a locked canvas, its owner. Ignored if the stored thumbnail already has this `key`. Answered with `canvas.upsert` |
| `thread.create` | `body`, `anchor`, `requestId?` | New thread whose first comment is `body`, pinned at `anchor`. Required: a thread without a position is refused. `requestId` is optional (see [Request ids](#request-ids)) |
| `comment.add` | `threadId`, `parentId`, `body`, `requestId?` | New comment; `parentId: null` adds at the top level |
| `comment.edit` | `threadId`, `commentId`, `body`, `requestId?` | Author only |
| `comment.like` | `threadId`, `commentId`, `requestId?` | Toggles the sender's like |
| `comment.delete` | `threadId`, `commentId`, `requestId?` | Author only; see the deletion rules in [Data model](data-model.md#rules). The server keeps what it removed for a day, so the sender can restore it |
| `comment.restore` | `threadId`, `commentId`, `requestId?` | Brings back a comment the sender deleted in the last 24 hours (`LIMITS.trashTtlMs`), and the whole thread if the delete removed it. Used by [undo](client.md#undo-and-redo). Only whoever deleted it; refused once the copy has expired or been restored. Answered with `thread.upsert` |
| `thread.resolve` | `threadId`, `resolved`, `requestId?` | `true` resolves, `false` reopens. The server adds the event to `thread.events`. A thread already that way is left alone |
| `thread.move` | `threadId`, `anchor`, `requestId?` | Moves a thread's pin: a new anchor (position, item, zoom). Its starter or the canvas's owner (see [Data model](data-model.md#rules)). Answered with `thread.upsert`, carrying the `requestId` to the sender; an unchanged anchor is answered to the sender only |
| `note.create` | `x`, `y`, `color`, `text?`, `requestId?` | Adds a [sticky note](data-model.md#sticky-note) with its top left corner at `x`, `y`, empty unless `text` is given (a pasted copy, so it arrives with its words; cleaned like `note.update`'s). Answered with `note.upsert` |
| `note.update` | `noteId`, `text?`, `color?`, `x?`, `y?`, `z?`, `requestId?` | Changes a note: any of its text, colour, position (`x` and `y` together) and [layer order](data-model.md#sticky-note) `z`. Anyone. Comments pinned to the note move with it (`threads.upsert`). Answered with `note.upsert`; a change that changes nothing with `ok` |
| `note.delete` | `noteId`, `requestId?` | Deletes a note; the server keeps it for a day. Answered with `note.remove` |
| `note.restore` | `noteId`, `requestId?` | Brings back a note deleted in the last 24 hours (undo). Answered with `note.upsert` |
| `diagram.create` | `x`, `y`, `source`, `w?`, `h?`, `requestId?` | Adds a [Mermaid diagram](data-model.md#diagram) with its frame's top left corner at `x`, `y` (480 × 320 unless `w` and `h` are given). Answered with `diagram.upsert` |
| `diagram.update` | `diagramId`, `source?`, `x?`, `y?`, `w?`, `h?`, `z?`, `requestId?` | Changes a diagram's text, position, size (`x` with `y`, `w` with `h`) or layer order `z`. Anyone. Comments pinned to it move with it. Answered with `diagram.upsert`; a change that changes nothing with `ok` |
| `diagram.delete` | `diagramId`, `requestId?` | Deletes a diagram; the server keeps it for a day. Answered with `diagram.remove` |
| `diagram.restore` | `diagramId`, `requestId?` | Brings back a diagram deleted in the last 24 hours (undo). Answered with `diagram.upsert` |
| `widget.create` | `x`, `y`, `feedId`, `view`, `key?`, `w?`, `h?`, `requestId?` | Adds a [live data widget](data-model.md#widget) with its top left corner at `x`, `y`, showing feed `feedId` as `view`. The view must suit the feed's kind (`VIEWS_FOR_KIND`); `w` and `h` default to the view's size (`WIDGET_DEFAULT_SIZE`). Answered with `widget.upsert`; if no other widget on the canvas used that feed, everyone on the canvas then gets its `feed.snapshot` |
| `widget.update` | `widgetId`, `feedId?`, `view?`, `key?`, `x?`, `y?`, `w?`, `h?`, `z?`, `requestId?` | Changes a widget's feed, view, key, position, size (`x` with `y`, `w` with `h`) or layer order `z`. The feed and view it ends up with must suit each other, or nothing changes; a new feed without a `key` clears the key. Anyone. Comments pinned to it move with it. Answered with `widget.upsert`; a change that changes nothing with `ok` |
| `widget.delete` | `widgetId`, `requestId?` | Deletes a widget; the server keeps it for a day. Answered with `widget.remove` |
| `widget.restore` | `widgetId`, `requestId?` | Brings back a widget deleted in the last 24 hours (undo). Answered with `widget.upsert` |
| `model.create` | `x`, `y`, `assetId`, `color?`, `finish?`, `materials?`, `wireframe?`, `explode?`, `shape?`, `orientation?`, `w?`, `h?`, `part?`, `piece?`, `name?`, `requestId?` | Adds a [3D model](data-model.md#3d-model) from the library (`MODEL_ASSETS`), an uploaded one (`uploaded-<SHA-256>`, uploaded first with `POST /api/models`, with its `name`), or a copy of one made to order (with its `name`), with its top left corner at `x`, `y`. `color`, `finish` and, for furniture, each part's material (`materials`) default to the library's for that model, `shape` to `DEFAULT_SHAPE`, `orientation` to `DEFAULT_ORIENTATION` (x 25, y −30, z 0), `w` and `h` to `MODEL_DEFAULT_SIZE` (280). `part`, a part id of the model's, and `piece`, a piece of that part, only for a pasted copy of an extracted part or piece. At most 100 a canvas. Answered with `model.upsert` |
| `model.update` | `modelId`, `assetId?`, `name?` (with an uploaded model's `assetId`), `part?`, `piece?`, `color?`, `finish?`, `materials?`, `wireframe?`, `explode?`, `shape?`, `orientation?`, `x?`, `y?`, `w?`, `h?`, `z?`, `requestId?` | Changes a model's library shape, colour, finish, parts' materials (`materials`: part id to material id, for the parts named; the others keep theirs, or take the library's when `assetId` changes), `wireframe`, explosion (`explode`, 0 to 1), reshaping (`shape`, whole), orientation (`orientation`: `{ x, y, z }` in degrees, whole), position, size (`x` with `y`, `w` with `h`) or layer order `z`. Anyone. Comments pinned to it move with it. A new `assetId` shows the whole of the new model (`part` and `piece` null), unless `part` (and `piece`) says otherwise, as undoing a part's replacement does; `part: null` alone puts the whole model in a part's place. Answered with `model.upsert`; a change that changes nothing with `ok` |
| `model.delete` | `modelId`, `requestId?` | Deletes a model; the server keeps it for a day. Answered with `model.remove` |
| `model.restore` | `modelId`, `requestId?` | Brings back a model deleted in the last 24 hours (undo). Answered with `model.upsert` |
| `model.extract` | `modelId`, `parts`, `requestId?` | Takes a model apart: a whole model with parts (furniture) into its parts, `parts` being `[{ part, x, y, size }]`, every part once each; or a part model whose part has several pieces into its pieces, `[{ part, piece, x, y, size }]`, every piece once each, `part` the model's own. Each entry gives the frame it goes in. Makes a model of each (`part`, and `piece`, set) with the model's look, shape, explosion and orientation, on top, and deletes the model (kept a day). Anyone. Answered with `models.change` (see [Data model](data-model.md#3d-model)) |
| `models.swap` | `restore`, `remove`, `requestId?` | Brings back the models `restore` (deleted in the last 24 hours) and deletes the models `remove`, together: undoing taking a model apart, and redoing it. Ids already so are skipped; up to 500 each. Answered with `models.change`, or `ok` if there was nothing to do |
| `checklist.create` | `x`, `y`, `w?`, `title?`, `tasks?`, `requestId?` | Adds a [checklist](data-model.md#checklist) with its top left corner at `x`, `y`, `w` wide (default 280). `title` defaults to "Checklist"; `tasks`, `[{ text, done? }]`, only for a pasted copy: the server gives them ids. At most 200 a canvas. Answered with `checklist.upsert` |
| `checklist.update` | `checklistId`, `title?`, `tasks?`, `x?`, `y?`, `w?`, `z?`, `requestId?` | Changes a checklist's title, tasks, position (`x` with `y`), width or layer order `z`. `tasks` is the whole list in order, `[{ id, text, done? }]`: tasks left out are removed, new ids added. A task still there keeps its `done`; `done` is used only for a task coming back (undo). Anyone. Comments pinned to it move with it. Answered with `checklist.upsert` |
| `checklist.tick` | `checklistId`, `taskId`, `done`, `requestId?` | Ticks (`true`) or unticks one task. Answered with `checklist.upsert` |
| `checklist.delete` | `checklistId`, `requestId?` | Deletes a checklist; the server keeps it for a day. Answered with `checklist.remove` |
| `checklist.restore` | `checklistId`, `requestId?` | Brings back a checklist deleted in the last 24 hours (undo). Answered with `checklist.upsert` |
| `stroke.create` | `points`, `color`, `width`, `requestId?` | Draws a [highlighter stroke](data-model.md#highlighter-stroke) through `points` (world coordinates, `[x0, y0, x1, y1, …]`, 1 to 1,000 points), `width` thick in world units. The server fits its box, keeps the points relative to it and puts it on top. At most 2,000 a canvas. Answered with `stroke.upsert` |
| `stroke.update` | `strokeId`, `color?`, `x?`, `y?`, `z?`, `requestId?` | Changes a stroke's colour, position (`x` with `y`: its box's top left) or layer order `z`. Its points can't change. Anyone. Answered with `stroke.upsert` |
| `stroke.delete` | `strokeId`, `requestId?` | Deletes a stroke; the server keeps it for a day. Answered with `stroke.remove` |
| `stroke.restore` | `strokeId`, `requestId?` | Brings back a stroke deleted in the last 24 hours (undo). Answered with `stroke.upsert` |
| `stroke.erase` | `path`, `radius`, `requestId?` | Rubs the eraser along `path` (world coordinates, 1 to 1,000 points), `radius` world units either side: every stroke it reaches is cut, deleted (kept a day) and replaced by the pieces left of it, new strokes with its colour, thickness and layer (see [Data model](data-model.md#highlighter-stroke)). Anyone. Answered with `strokes.change`, or `ok` if it reached none |
| `video.create` | `x`, `y`, `url`, `w?`, `h?`, `requestId?` | Adds a [video](data-model.md#video) from a link (YouTube, Vimeo, Loom, Google Drive or a video file; others refused) with its frame's top left corner at `x`, `y` (480 × 302 unless `w` and `h` are given). The server stores the link in its canonical form. At most 100 a canvas. Answered with `video.upsert` |
| `video.update` | `videoId`, `url?`, `x?`, `y?`, `w?`, `h?`, `z?`, `requestId?` | Changes a video's link, position, size (`x` with `y`, `w` with `h`) or layer order `z`. Anyone. Comments pinned to it move with it. Answered with `video.upsert`; a change that changes nothing with `ok` |
| `video.delete` | `videoId`, `requestId?` | Deletes a video; the server keeps it for a day. Answered with `video.remove` |
| `video.restore` | `videoId`, `requestId?` | Brings back a video deleted in the last 24 hours (undo). Answered with `video.upsert` |
| `image.create` | `x`, `y`, `w`, `h`, `file`, `name`, `requestId?` | Adds a [picture](data-model.md#picture) showing an image file uploaded first with `POST /api/images` (`file`, the name it answered with; a file that isn't there is refused), top left at `x`, `y`, `w` × `h` (24–8,000). `name` is its file's name (cleaned, up to 200 characters). It goes on top of the other items. At most 200 a canvas. Answered with `image.upsert` |
| `image.update` | `imageId`, `x?`, `y?`, `w?`, `h?`, `z?`, `requestId?` | Moves, resizes (`x` with `y`, `w` with `h`) or restacks a picture. Its file and name can't change. Anyone. Comments pinned to it move with it. Answered with `image.upsert`, also when nothing changed |
| `image.delete` | `imageId`, `requestId?` | Deletes a picture; the server keeps it for a day. Answered with `image.remove` |
| `image.restore` | `imageId`, `requestId?` | Brings back a picture deleted in the last 24 hours (undo). Answered with `image.upsert` |
| `shape.create` | `shapeType`, `x`, `y`, `w`, `h`, and any of `rotation`, `fill`, `stroke`, `strokeWidth`, `radius`, `text`, `fontSize`, `fontWeight`, `align`, `textColor`, `layout`, `points`, `curves`, `closed`, `z`, `requestId?` | Adds a [shape or text box](data-model.md#shape) (`shapeType` `rect`, `ellipse`, `line`, `text`, `frame` or `path`), top left at `x`, `y`, `w` × `h` (a line's may be 0 or negative); fields not given take the type's defaults. A `path` needs `points` (flat, x0, y0, x1, y1, …, from any corner), which are stretched to `w` × `h`; `curves`, only with `points`, has 4 numbers for each, its handles as steps from it (see [Data model](data-model.md#shape)); `closed` joins the last to the first. It goes on top of the other items. At most 1,000 a canvas. Answered with `shape.upsert` |
| `shape.update` | `shapeId`, and any of `shapeType`, `x` with `y`, `w`, `h`, `rotation`, `fill`, `stroke`, `strokeWidth`, `radius`, `text`, `fontSize`, `fontWeight`, `align`, `textColor`, `layout`, `points`, `curves`, `closed`, `z`, `requestId?` | Changes a shape, its type too. Anyone. Comments pinned to it move with it. Answered with `shape.upsert`, also when nothing changed |
| `shape.delete` | `shapeId`, `requestId?` | Deletes a shape; the server keeps it for a day. Answered with `shape.remove` |
| `shape.restore` | `shapeId`, `requestId?` | Brings back a shape deleted in the last 24 hours (undo). Answered with `shape.upsert` |
| `items.create` | `items` (each a `*.create` message of a note, checklist, diagram, shape, picture, video, widget, 3D model or highlighter stroke, without `requestId`), `requestId?` | Adds several items of any kinds at once (a pasted selection), the first lowest, by each kind's own rules (`makeItem()` and `addMade()` in `index.ts`). All or none: if one is refused, or there isn't room for them all, nothing is added, and the `error` says which. 1 to 500 (`LIMITS.batchMax`). One line in the history, `items.added`. Not rate limited. Answered with `items.added` |
| `items.update` | `items` (each `{ id, x?, y?, z? }`: `x` with `y`, `z`, or both), `requestId?` | Moves or re-layers several items of any kinds at once: a selection dragged, aligned, or brought to the front. Each is done as its kind's own `*.update` (`updateMessage()` in `items.ts`), with its rules, pinned comments and history, and broadcast as its upsert; items gone or on another canvas are skipped. 1 to 500 (`LIMITS.batchMax`), the last change for an id winning. Answered with `ok` after the upserts; an error if none could be changed |
| `items.delete` | `itemIds`, `requestId?` | Deletes several items of any kinds, each as its kind's own `*.delete` (kept for a day). Ones already gone are skipped. 1 to 500. Answered with `ok` |
| `items.restore` | `itemIds`, `requestId?` | Brings back several deleted items (undo), each as its kind's own `*.restore`. Ones already back are skipped. 1 to 500. Answered with `ok` |
| `frame.layout` | `shapeId`, `layout` (`{ direction, gap?, padding?, align?, length?, justify?, wrap? }` or null), `w?`, `h?`, `items?`, `requestId?` | Gives a frame an [auto-layout](canvas.md#auto-layout), changes it, or takes it away. `w`, `h` and `items` (each `{ id, x, y }`; only what's in the frame) are for undo: put back first. Answered with `shape.upsert`, then an upsert for each item the layout moves |
| `component.make` | `shapeId`, `requestId?` | Makes a frame a [component](canvas.md#components). Refused for a linked copy, inside or round another component, or with more than 100 items. Answered with `shape.upsert`, as `unmake`, `detach` and `attach` are, or `ok` if it's so already |
| `component.unmake` | `shapeId`, `requestId?` | Makes a component an ordinary frame again (undo). Its copies stop following until it's made one again |
| `component.copy` | `copies` (1 to 50, each `{ shapeId, x, y }`), `requestId?` | Adds linked copies with their top left corner there: of a component, or like another linked copy, with what that has of its own. All or none. Answered with `items.added`, each copy's frame before its items |
| `component.detach` | `shapeId`, `requestId?` | Makes a linked copy an ordinary frame, as it looks now |
| `component.attach` | `shapeId`, `requestId?` | Links a detached copy again (undo). Refused if someone else has changed what's in it since |
| `component.own` | `shapeId` (the copy's frame), `parts` (each `{ id, own?, follow? }`), `requestId?` | Changes what a linked copy's items have of their own: `own` has values (`text`, `fill`, `stroke`, `textColor`, `color`, `title`, `tasks`, `source`, by the item's kind, and `w` for the copy's frame), and `follow` names the ones to take from the component again (**Reset**, and undo). Answered with `ok`; the changes come as `items.change` |
| `items.flags` | `items` (each `{ id, hidden?, locked? }`: either or both), `requestId?` | Hides, shows, locks or unlocks items of any kinds, for everyone (the layers panel). Kept in the canvas's `hiddenItems` and `lockedItems` (`flags.ts`). Anyone, unless the canvas is locked. Ids not on the canvas are skipped. 1 to 500. Answered with `canvas.upsert`, or `ok` when nothing changed |
| `strokes.swap` | `restore`, `remove`, `requestId?` | Brings back the strokes `restore` (deleted in the last 24 hours) and deletes the strokes `remove`, together: undoing an erase, and redoing it. Ids already so are skipped; up to 500 each. Answered with `strokes.change`, or `ok` if there was nothing to do |
| `assistant.create` | `x`, `y`, `provider?`, `w?`, `h?`, `requestId?` | Adds an [AI assistant](data-model.md#ai-assistant) with its frame's top left corner at `x`, `y` (420 × 480 unless `w` and `h` are given), answered by `provider` (`"anthropic"`, `"openai"`, `"gemini"` or `"openrouter"`; default `"anthropic"`). At most 20 a canvas. Answered with `assistant.upsert` |
| `assistant.update` | `assistantId`, `provider?`, `x?`, `y?`, `w?`, `h?`, `z?`, `requestId?` | Changes an assistant's provider, position, size (`x` with `y`, `w` with `h`) or layer order `z`. Anyone. Answered with `assistant.upsert`; a change that changes nothing with `ok` |
| `assistant.delete` | `assistantId`, `requestId?` | Deletes an assistant; the server keeps it for a day. Answered with `assistant.remove` |
| `assistant.restore` | `assistantId`, `requestId?` | Brings back an assistant deleted in the last 24 hours (undo). Answered with `assistant.upsert` |
| `assistant.ask` | `assistantId`, `question`, `requestId?` | Asks the assistant's provider `question` (1–2,000 characters) with the sender's own API key. Only a signed-in connection with a key for that provider, and only when no question is pending; an `error` in words says why not. Answered with `assistant.upsert` holding the question and `pending`; a second `assistant.upsert`, to everyone, brings the answer or the problem when the provider replies (see [AI assistant](ai-assistant.md#the-assistant)) |
| `assistant.clear` | `assistantId`, `requestId?` | Empties the conversation, and drops a pending answer when it comes. Not undoable. Answered with `assistant.upsert` |
| `mention.stop` | `threadId`, `requestId?` | Stops the assistants answering the sender's mentions in that thread ("Claude (for Ada)"): the working one's provider request is aborted, further tool calls are refused, and no reply is posted; those waiting for their turn are dropped; changes already made stay. Only the sender's own (`MentionTurns.stop()`); when someone else's is working and none of the sender's wait, an `error`. Answered with `ok`, also when none was working. See [AI assistant, Mentions in comments](ai-assistant.md#mentions-in-comments) |
| `feed.watch` | `feedId`, `requestId?` | Watches one feed on its own, without a canvas (a widget's page, `/widgets/<feed id>`), or stops with `null`. One feed at a time per connection; a new `hello` stops it. After a `hello`, with or without a canvas. Answered with `feed.snapshot`, then `feed.batch` as the feed updates. An unknown feed is an `error` |
| `history.get` | `requestId?` | The canvas's history; answered with `history` |
| `person.get` | `name`, `requestId?` | One person's panel, or an AI assistant's, by the name it's shown with (`cleanShownName()`); answered with `person`. From a canvas, only that canvas's activity; from the dashboard, every canvas's |
| `agent.undo` | `name?`, `commentId?`, `requestId?` | Undoes the last change on this canvas by your own [AI assistant](#ai-assistants) with this `name` ("Claude (for Ada)", "✨ Ada's assistant"), or without it by whichever of yours changed something last. With `commentId`, one of your assistants' replies in a thread, everything it changed for that reply (`undoAnswer()`). Answered with `agent.undone`, or an `error` when there's nothing to undo |
| `threads.resolve` | `threadIds`, `resolved?`, `requestId?` | Resolves many threads in one request (**Resolve all**), or reopens them with `resolved: false` (undoing it). Threads that change are changed; missing ones and ones already that way are skipped, not an error. 1 to 500 ids (`LIMITS.batchMax`) |
| `typing` | `threadId` | The sender is writing a comment in that thread; `null` when they stop. Not saved. Unknown threads count as `null`, without an error |
| `cursor` | `at` | The sender's mouse pointer on the canvas, `{ x, y }` in world coordinates, or `null` when it leaves the canvas. Not saved. An invalid point counts as `null`, without an error. See [Cursors](#cursors) |

## Server → client

| `type` | Fields | Sent |
|---|---|---|
| `snapshot` | `canvas`, `threads`, `notes`, `diagrams`, `widgets`, `models`, `checklists`, `strokes`, `videos`, `images`, `assistants`, `shapes` | After a `hello` with a canvas, to that client only: the canvas, its threads, its sticky notes, its diagrams, its widgets, its 3D models, its checklists, its highlighter strokes, its videos, its pictures, its AI assistants and its shapes. A `feed.snapshot` follows for each feed the widgets use |
| `canvases` | `canvases` | To clients on the index: every canvas with `threads`, `open`, `updatedAt` (latest activity) and `online` (who has it open), oldest first (by `createdAt`), so new canvases add to the end |
| `canvas.upsert` | `canvas`, `requestId?` | After `canvas.create`, `canvas.copy`, `canvas.open`, `canvas.rename`, `canvas.options`, `canvas.lock` or `canvas.thumbnail`, to clients on that canvas; the creator's copy carries its `requestId` |
| `canvas.remove` | `canvasId`, `by` | After `canvas.delete`, to clients on that canvas. They're then on no canvas: their next `hello` takes them elsewhere |
| `thread.upsert` | `thread`, `requestId?` | To everyone, after any change to a thread. It carries the **whole** thread. The sender of a `thread.create` with a `requestId` gets its own copy with that id |
| `threads.upsert` | `threads`, `requestId?` | To everyone, after a `threads.resolve`: every thread it changed, in one message, so clients update once. The sender's copy carries its `requestId`; if nothing changed, only the sender gets it, with `threads: []` |
| `thread.remove` | `threadId`, `by`, `requestId?` | To everyone, when a thread's last comment is deleted; the sender's copy carries its `requestId`. `by` is who deleted it, so their own client can remove it at once while others keep it in their list until they choose |
| `note.upsert` | `note`, `requestId?` | To everyone on the canvas, after a note is added, changed or brought back; the sender's copy carries its `requestId` |
| `note.remove` | `noteId`, `by`, `requestId?` | To everyone on the canvas, after a note is deleted |
| `diagram.upsert` | `diagram`, `requestId?` | To everyone on the canvas, after a diagram is added, changed or brought back; the sender's copy carries its `requestId` |
| `diagram.remove` | `diagramId`, `by`, `requestId?` | To everyone on the canvas, after a diagram is deleted |
| `widget.upsert` | `widget`, `requestId?` | To everyone on the canvas, after a widget is added, changed or brought back; the sender's copy carries its `requestId` |
| `widget.remove` | `widgetId`, `by`, `requestId?` | To everyone on the canvas, after a widget is deleted |
| `model.upsert` | `model`, `requestId?` | To everyone on the canvas, after a 3D model is added, changed or brought back; the sender's copy carries its `requestId` |
| `model.remove` | `modelId`, `by`, `requestId?` | To everyone on the canvas, after a 3D model is deleted |
| `models.change` | `models`, `removed`, `by`, `requestId?` | To everyone on the canvas, after a model was taken apart, or that was undone or redone: the models `removed` go, the `models` given are added or back, together |
| `checklist.upsert` | `checklist`, `requestId?` | To everyone on the canvas, after a checklist is added, written in, ticked, moved or brought back; the sender's copy carries its `requestId` |
| `checklist.remove` | `checklistId`, `by`, `requestId?` | To everyone on the canvas, after a checklist is deleted |
| `stroke.upsert` | `stroke`, `requestId?` | To everyone on the canvas, after a highlighter stroke is drawn, recoloured, moved or brought back; the sender's copy carries its `requestId` |
| `stroke.remove` | `strokeId`, `by`, `requestId?` | To everyone on the canvas, after a highlighter stroke is deleted |
| `video.upsert` | `video`, `requestId?` | To everyone on the canvas, after a video is added, given a new link, moved, resized or brought back; the sender's copy carries its `requestId`. Playing a video isn't sent: each person plays it on their own |
| `video.remove` | `videoId`, `by`, `requestId?` | To everyone on the canvas, after a video is deleted |
| `image.upsert` | `image`, `requestId?` | To everyone on the canvas, after a picture is added, moved, resized, restacked or brought back; the sender's copy carries its `requestId` |
| `image.remove` | `imageId`, `by`, `requestId?` | To everyone on the canvas, after a picture is deleted |
| `items.added` | `items` (each `{ kind, item }`), `requestId?` | To everyone on the canvas, after several items are added at once (`items.create`, or an assistant's `add_items`), in the order given, in one message so clients update once; the sender's copy carries its `requestId`. What a layout then moves follows as upserts |
| `shape.upsert` | `shape`, `requestId?` | To everyone on the canvas, after a shape is added, changed or brought back; the sender's copy carries its `requestId` |
| `shape.remove` | `shapeId`, `by`, `requestId?` | To everyone on the canvas, after a shape is deleted |
| `items.change` | `items` (each `{ kind, item }`), `removed`, `by` | To everyone on the canvas, after linked copies followed a change by `by`: the items `removed` go, the `items` given, of any kinds, are added, changed or back, together. It never carries a `requestId`: the change it follows from has its own answer, which comes first |
| `assistant.upsert` | `assistant`, `requestId?` | To everyone on the canvas, after an AI assistant is added, changed, moved, resized, brought back, cleared, asked a question, or answered; the sender's copy carries its `requestId` |
| `assistant.remove` | `assistantId`, `by`, `requestId?` | To everyone on the canvas, after an AI assistant is deleted |
| `strokes.change` | `strokes`, `removed`, `by`, `requestId?` | To everyone on the canvas, after the eraser cut strokes, or an erase was undone or redone: the strokes `removed` go, the `strokes` given are added or back, together |
| `feed.snapshot` | `feedId`, `kind`, `events`, `updatedMsAgo`, `trails?` | Everything a feed has now, replacing what the client had: each key's latest event, with recent history for prices and counters, oldest first. After the canvas's `snapshot`, for each feed its widgets use; to everyone on a canvas when a widget brings a feed new to it; after `feed.watch`; and to a connection that skipped batches (see [Live data feeds](#live-data-feeds)). Empty while a feed is starting. `updatedMsAgo`: how long ago, by the server's clock, the feed last had new data (null before any), so a page that joins between updates knows when the next is due without its clock matching the server's. `trails`, for a position feed: each key's earlier places as `[lat, lon, ts]`, with a fourth, altitude in metres, for an aircraft whose altitude is known, oldest first, at most 12, kept while the feed runs (see [Live data](live-data.md#on-the-client)); left out when there are none |
| `feed.batch` | `feedId`, `events` | A feed's new events since its last batch, oldest first, at most every 250 ms (`LIMITS.feedBatchMs`), to everyone on a canvas with a widget on that feed, and to every connection watching it with `feed.watch`. At most one event per key, except status events. Not saved |
| `history` | `entries`, `since`, `requestId?` | To the sender of `history.get`: up to 500 entries, latest first, recorded and rebuilt (see [Data model](data-model.md#history)). `since` is when recording began, or null |
| `person` | `name`, `online`, `entries`, `requestId?` | To the sender of `person.get`. `online`: the canvases (`{ id, name }`) they have open now, robots included, wherever it was asked from. `entries`: history entries with `by` equal to the name exactly, each with `canvasId` and `canvasName` (`PersonEntry`), latest first, at most 500, filtered before cutting (`personHistory()` in `history.ts`) |
| `agent.undoable` | `commentIds` | The assistants' replies in threads whose changes can be undone now, all of them each time, to everyone on the canvas when that changes, and to a new client after `hello` if there are any. Only the person a reply is for can undo it |
| `agent.undone` | `undone`, `skipped`, `requestId?` | To the sender of `agent.undo`: how many items were put back, and how many were left, wholly or partly, because they were changed again since. An item can count in both |
| `history.add` | `entry` | To everyone on a canvas, after a change is recorded |
| `presence` | `authors` | To everyone on a canvas, when someone opens or leaves it. Sorted, unique names |
| `typing` | `typing`, `waiting?` | Thread ID → sorted names of people writing in it, on one canvas. `waiting`, left out when empty: thread ID → the assistants whose turn comes next there, next first ("ChatGPT (for Ada)"; see [AI assistant, Mentions in comments](ai-assistant.md#mentions-in-comments)). To the new client after `hello`, and to everyone on the canvas when it changes |
| `cursors` | `cursors` | Everyone else's cursors on the canvas (`{ id, author, x, y }`, and `status` for an [AI assistant](#ai-assistants) while it shows one), to the new client after `hello` |
| `cursor` | `id`, `author`, `at` | One cursor moved, or left (`at: null`), to everyone else on the canvas. `id` is per connection, so two tabs with the same name are two cursors |
| `cursors.move` | `cursors` | Several cursors moved or left (each `{ id, author, at }`, and `status` for an [AI assistant](#ai-assistants)), to everyone on the canvas: all of its [robot users](#robot-users)' moves in one 50 ms tick, so 50 robots are one message; or an AI assistant's pointer, after each change it makes, and when its label runs out or it leaves |
| `items.flash` | `by`, `boxes` | An [AI assistant](#ai-assistants) (`by`, its name) just changed the items in `boxes` (`{ x, y, w, h }`, world coordinates), to everyone on the canvas. Clients outline them in its colour for `AGENT_FLASH_MS` (1.5 s). Not saved |
| `claims` | `claims` | Every item [AI assistants](#ai-assistants) are working on now (`[{ itemId, by }]`, `by` the assistant's name), to everyone on the canvas when that changes, and to a new client after `hello` if there are any. Other assistants' tools can't change these items; people can |
| `version` | `version`, `release` | `release` is `{ version, url, commit }`: the server's GitHub release, null fields until known (see [Deployment](deployment.md#releases)). Sent again to everyone once the release is known. First on every connection: the client build the server serves, a 12-character hash of its `index.html` (`clientVersion()` in `version.ts`), or `"dev"` when there's no build. A page keeps the first one it hears; a different one later means a deploy happened, and it offers to reload (see [Client](client.md)) |
| `avatars` | `avatars` | Username → colour for everyone who has chosen one. To the new client after `hello`, or to everyone when a colour changes |
| `accounts` | `accounts` | Name → `{ provider, picture }` for everyone who signed in with Google or GitHub. To the new client after `hello`, and to everyone after a sign-in. Signing in itself is over HTTP (see [Deployment](deployment.md#sign-in-with-google-and-github)); the WebSocket reads the session cookie when it connects. A `hello` from a connection that isn't signed in, with an account's name, is refused with an `error` |
| `ok` | `requestId` | To the sender of a message with a `requestId` that was handled but sent nothing carrying it: nothing changed (an edit to the same text, a rename to the same name, a comment already deleted) |
| `error` | `message`, `requestId?`, `code?` | Only to the client whose message failed, with the message's `requestId` if it had one. `code: "canvas-not-found"` marks a `hello` for a canvas that doesn't exist |

Sending whole threads rather than diffs keeps clients from drifting out of sync. Thread sizes are small, so the extra bytes don't matter. See `DECISIONS.md` for when to revisit this.

## Request ids

Updates are broadcast, so a client can't otherwise tell which change answers its own request. Every change (`thread.create`, `comment.*`, `thread.resolve`, `threads.resolve`, `thread.move`, `canvas.create`, `canvas.copy`, `canvas.open`, `canvas.rename`, `canvas.options`, `canvas.lock`) and `history.get` and `person.get` can carry a `requestId`: any string of 1 to 64 characters (`LIMITS.requestIdMax`), chosen by the client and unique on its connection.

- **Server:** `cleanRequestId()` in `src/server/threads.ts` reads it, and leaves out anything invalid rather than refusing the message. When the change is saved, `publish()` in `src/server/index.ts` sends everyone else the plain message (`thread.upsert`, `threads.upsert`, `thread.remove`, `canvas.upsert`), and the sender the same message with its `requestId`. If the message fails, including at the rate limit, the `error` carries it.
- **Exactly one answer:** every message with a `requestId` gets one: a message carrying it, an `error`, or `ok`. `send()` notes each request id it sends; after `handle()` returns, the message loop sends `ok` if the id wasn't answered (nothing changed, so nothing was broadcast).
- **Client:** `request()` in `useRealtime` numbers its requests (`t1`, `t2`, …) and returns a promise of the answer (the thread, threads or canvas, or `null` for `ok` and `thread.remove`), or rejects with the error message. It returns `null` if the socket isn't open (nothing was sent). If the connection drops first, the promise rejects: ids belong to one connection, and the reconnect `snapshot` has the result if it was saved. `createThread`, `resolveThreads` (in batches of `LIMITS.batchMax`), `moveThread`, `createCanvas` and `getHistory` are built on it, and so is [undo](client.md#undo-and-redo), which sends every change as a request so it knows the change was made before offering to undo it.

The ids aren't stored.

## Batches

`threads.resolve` resolves many threads as one request rather than one message per thread:

- **Rate limit:** it counts as one action, however many threads it holds, so **Resolve all** works with hundreds of open threads.
- **All at once:** `resolveThreads()` in `src/server/threads.ts` changes every thread in memory before anything is saved or sent, so no other message lands between them, and they share one time. The files are then written in parallel, and one `threads.upsert` goes out.
- **Skipping, not failing:** a thread that was deleted or resolved in the meantime is left out, and the rest still go through. The reply lists only the threads that changed.
- **Size:** at most `LIMITS.batchMax` (500) ids, which keeps the message small. The client splits larger sets.

## Live data feeds

Widgets show feeds; the server runs them, and only while someone watches (see [Live data](live-data.md)). Every event, whatever its source, has the same envelope (`FeedEvent` in `protocol.ts`):

```json
{ "feedId": "sim.prices", "kind": "price_tick", "key": "NORD", "ts": 1765720000000, "payload": { "price": 41.97 } }
```

`kind` is one of `geo_point`, `price_tick`, `status_event` or `counter`, and decides the payload and the views that can show it. A client:

1. Gets `snapshot`, then one `feed.snapshot` per feed its canvas's widgets use. It replaces what it had for that feed.
2. Adds each `feed.batch` to it. A batch for a feed it has no snapshot of is ignored: one is on its way.
3. Gets a new `feed.snapshot` when a widget brings a new feed onto the canvas.

A widget's own page watches its one feed instead: after `hello` without a canvas, it sends `feed.watch`, gets that feed's `feed.snapshot`, then its batches. It sends `feed.watch` again after every reconnection, since a new connection watches nothing.

Feed messages aren't rate limited: the server sends them, at most four a second per feed. **A slow connection** (more than 1 MB waiting to be sent, `LIMITS.feedBackpressureBytes`) skips batches rather than queueing more; once it has caught up, it gets a fresh `feed.snapshot` of each feed it skipped, so it never misses the current state, only some steps on the way.

## Typing indicators

"Ann is typing…" uses the `typing` messages. They are signals, not data: the server keeps them in memory (`typing` map and `setTyping()` in `src/server/index.ts`) and never writes them to disk.

- **Client:** `useTypingSignal()` in `src/client/typing.tsx` sends `typing` with the thread ID when the text in a reply or **Add to thread** box changes, at most once every 2 seconds. It sends `threadId: null` once when the box is emptied, sent, cancelled, left (blur) or removed. Edits don't count. It uses `notify()` from `useRealtime`, which drops the message silently when offline instead of showing an error.
- **Server:** each signal starts a timer of `LIMITS.typingTtlMs` (5 seconds). A repeat resets it; when it runs out, or the sender disconnects or adds a comment, the entry goes. The server broadcasts the whole `typing` state, only when it changes, so repeats cost nothing for other clients.
- **Display:** `App.tsx` removes your own name, then shows the rest in the thread (above the reply box), on the list entry, and as a bubble on the pin.

So the indicator disappears at most 5 seconds after someone stops typing, even if their browser closes without saying so.

## Cursors

Everyone's mouse pointer is shared with the others on the same canvas. Like typing, cursors are signals, not data: they're kept in memory (`Cursors` in `src/server/cursors.ts`), never saved, and not recorded in the history.

- **World coordinates:** positions are canvas points at 100%, so each viewer draws a cursor on the same spot of the canvas whatever their own pan and zoom.
- **Client:** `InfiniteCanvas` reports the mouse or pen position (`onCursor`) when the pointer moves, and when the camera moves under a still pointer (a scroll pans the canvas). It reports `null` when the pointer leaves the viewport or the page is hidden. Touch is never sent. `cursorSender()` (`src/client/cursors.ts`) throttles to one message per `LIMITS.cursorIntervalMs` (50 ms, so 20 a second): the first move goes at once, later ones are merged and the latest is sent when the interval ends, so the final position always arrives. There is one sender per connection.
- **Server:** `cleanCursorPoint()` accepts finite numbers within `LIMITS.cursorRange` and rounds them to 1/100; anything else hides the cursor. A position is broadcast to everyone else on the canvas only if it changed. A cursor is hidden for everyone when its connection leaves the canvas (another `hello`), closes, or its canvas is deleted. Cursors work on locked canvases: pointing isn't a change.
- **Received:** `useRealtime` keeps them in a `CursorStore` outside React state, cleared when the connection closes. See [Client](client.md#re-rendering).

## Robot users

A canvas created with `robots: n` has n pretend people, for demos, run by the server (`Robots` in `src/server/robots.ts`). To clients they are ordinary people: their names (`ROBOT_NAMES`: "🤖 Ada", "🤖 Bo"…; `initials()` in `avatar.tsx` skips the 🤖, so the avatar shows "A") are always in `presence` and in the index's `online` (`onlineByCanvas()` adds them for every canvas with `robots`, watched or not, so the dashboard shows them), their pointers arrive as `cursors.move` messages, one per 50 ms tick with every robot that moved (ids `r1`, `r2`…, unlike connections' `c…`), and in the `cursors` list after `hello`, their typing is in `typing`, and their replies arrive as `thread.upsert` and `history.add`, like anyone's.

- **Moving only while watched:** `broadcastPresence()` calls `syncRobots()`, which starts a canvas's robots when its first person arrives and stops them (hiding their pointers) when its last one leaves or it's deleted. One timer runs every `LIMITS.cursorIntervalMs` (50 ms) for all canvases, only while any robots run, and robots send only positions that changed, so a resting robot costs nothing.
- **Where they go:** the canvas's items (`TEMPLATE_PLACEMENTS` in `src/shared/canvasItems.ts`, the same positions the client draws) and its open threads' pins, read each time a robot picks a new target, plus open space within the items' bounds (or a screen-sized box on a blank canvas).
- **How they move** (`RobotHand`): to a target (a point on an item 55% of the time, by a pin 25%, else open space; the nearest of three candidates 60% of the time), along a quadratic Bézier curve bent up to 20% of the distance to one side, with a minimum-jerk speed profile (smooth start and stop). A move lasts 250 ms to 1.8 s, longer for longer distances by Fitts's law. Long moves overshoot by 3–8% a quarter of the time, then correct in 120–260 ms. Then a pause: usually 0.5–3.5 s, sometimes 4–9 s. After a pause: a small fidget (12–45 world units) about a quarter of the time, leaving the canvas for 3–12 s about 1 time in 25 (coming back from an edge), otherwise a new target. Robots arrive one by one, 0.3–3 s after starting.
- **Replies** (`converse()` in `Robots`, with the server's `Conversation` in `index.ts`): one at a time per canvas. The first is due 15–30 s after the robots start, then 60–90 s after each reply (`FIRST_COMMENT`, `COMMENT_GAP`). When one is due, a random robot picks a random open thread (none on a locked canvas, or in a full thread), and a line from `robotLines()` (`src/server/robotLines.ts`: lines for the canvas's type, then general ones) not yet said in that thread. Its hand `visit()`s a spot next to the pin; once there, the server adds the robot to `typing` (a `robotTyping` map merged into `typingState()`) for `typingTime()` (55 ms a character, 2.5–7 s), then removes it and calls `robotReply()`: the same `requireUnlocked()`, `addComment()` (top level, `parentId: null`), save, `thread.upsert` and `comment.added` history entry as a person's `comment.add`. If the thread is resolved, deleted or the canvas locked on the way, the robot stops typing and tries again 10–20 s later; with no open threads, it looks again 10–20 s later.
- **Testing:** `robots.test.ts` runs hands with a seeded random source and checks the curves, durations, bounds, smoothness (no jump over 100 world units in 50 ms), pauses and leaving; and, with a fake clock and conversation, that a robot moves to the pin, types, replies, leaves at least a minute between replies, stays quiet without open threads, gives up when a thread closes, and stops typing when the robots stop.

## AI assistants

When an AI assistant changes a canvas through the [MCP endpoint](mcp.md) (a comment, a reply, resolving, or adding, changing, deleting or restoring an item), the canvas shows it working there, like a person. `AgentPresence` in `src/server/agents.ts` keeps this in memory only, per canvas and per token owner; the MCP endpoint itself stays stateless.

- **Name:** "✨ Ada's assistant" (`agentName()`, with `AGENT_MARK` and `isAgentName()` in `protocol.ts`), for the token owner Ada; `initials()` skips the ✨. When the canvas's own assistant runs the tools for Ada, from its panel or a mention, it's "Claude (for Ada)" (or ChatGPT, Gemini or OpenRouter; `mentionReplyName()` in `mentions.ts`), passed to `AgentPresence.act()` through `actingAs` in `index.ts`. Each name is its own pointer, and `isAssistantName()` tells the app either kind apart from a person's. It's in `presence` and the index's `online` (`onlineByCanvas()`) from its first change until it has been quiet for `AGENT_IDLE_MS` (60 s).
- **Pointer:** after each change, `agentActed()` in `index.ts` sends a `cursors.move` with the assistant's pointer (ids `a1`, `a2`…) at the middle of what it changed (an item's box, or a thread's pin) and a `status` ("adding a note", "deleting 3 items", "replying": `agentStatus()`). The client glides an assistant's pointer over 700 ms instead of 100 ms and shows the status after its name. A sweep every second sends the pointer again without `status` once `AGENT_STATUS_MS` (10 s) has passed, and with `at: null` when the assistant leaves. It's in the `cursors` list after `hello`.
- **Outline:** for item changes, an `items.flash` with each changed item's box (`boxOf()`: a note is `NOTE_SIZE` square, a checklist `checklistHeight()` tall), which `CursorStore.flash()` keeps for `AGENT_FLASH_MS` and `RemoteCursors` outlines in the assistant's colour, fading out.
- **Claims:** `claims` lists the items assistants are working on (`Claims` in `src/server/claims.ts`; [MCP endpoint, Claims](mcp.md#claims)). `ClaimOutlines` outlines each one, dashed, in its assistant's colour, following the item's box, with "Claude (for Ada) is working on this" on the first. It never takes clicks: people can change a claimed item as usual.
- **Undo:** `agent.undo` undoes the last change on the canvas by the assistant it names, kept under your name (`LastBatches`), so only the person it acts for can, since a signed-in name can't be typed by anyone else. Agents with different tokens share the name "✨ Ada's assistant", so for them it's the latest of theirs, and sending it again undoes the next. What others changed since stays. The app sends it from **Undo its last change** in that assistant's panel (`UndoAgent` in `PersonPanel.tsx`). See [MCP endpoint, Undo](mcp.md#undo). **Undo changes** on an assistant's reply (`UndoAnswer.tsx`) sends its `commentId`, and shows while that is in `agent.undoable`.
- **Testing:** `agents.test.ts` checks names, labels, one pointer per owner per canvas, labels running out, leaving after a quiet minute, and `LastBatches` keeping one change per assistant per canvas for 30 minutes, with a fake clock; `agentUndo.test.ts` checks what goes back and what stays; `cursors.test.ts` checks the client store's labels and outlines.

## Example

```js
// client → server
{ "type": "hello", "author": "ada", "color": "#3a5bd9" }
{ "type": "thread.create", "body": "Is this colour right?",
  "anchor": { "objectId": "image", "x": 64.5, "y": 120, "zoom": 2.33 } }

// server → every other client
{ "type": "thread.upsert", "thread": { "id": "…", "anchor": { … }, "resolved": false,
  "comments": [ { "id": "…", "parentId": null, "author": "ada", "body": "Is this colour right?", … } ], … } }

// server → ada, who sent "requestId": "t1" with the thread.create
{ "type": "thread.upsert", "thread": { … }, "requestId": "t1" }
```

## Keeping connections healthy

A tab can be in the background for days, a laptop can sleep, and Wi-Fi can drop without the browser noticing for minutes. The page never reloads by itself for any of these: it reconnects and catches up.

- **Server heartbeat:** every 30 seconds the server pings each connection (WebSocket ping frames, which browsers answer by themselves), and terminates any that didn't answer the previous ping, such as a laptop that went to sleep. So a lost person drops out of `presence` within a minute.
- **Client checks (`ping`):** browsers can't see ping frames, so the client checks the connection itself: `Liveness` (`src/client/connection.ts`) sends `{ "type": "ping", "requestId": "p7" }` every 25 s, and at once when the tab becomes visible again, the window gets focus, the page comes back from the back/forward cache, Chrome thaws a frozen tab (`resume`), or the network comes or goes. The server answers `ok`. With no answer in 8 s, the client gives up on the connection without waiting for the browser to close it, and reconnects. A refused ping (the rate limit) still counts as an answer.
- **The network (`navigator.onLine`):** `useOnline()` (`src/client/online.ts`) reads it with `useSyncExternalStore`. While it's `false` the client doesn't retry, and the status is **Offline**; when it's back, the client reconnects at once. `true` only means some network: the pings tell whether the server can be reached.
- **Reconnection:** with backoff, 0.5 s, 1 s, 2 s, … up to 30 s, each give or take a quarter so tabs don't all return at the same instant (`retryDelay()`). A connection that hasn't opened in 10 s is dropped and tried again. On reconnect the client sends `hello` again and receives a fresh `snapshot` (or `canvases`), which replaces everything shown: threads changed, added or deleted meanwhile are recovered, and the comments list holds them back behind its "N new comments" button as usual. An open History or person panel fetches again.
- **Unanswered requests:** a request still waiting when the connection is lost is rejected ("The connection was lost before the server answered. Check whether your change was saved."): the snapshot after reconnecting shows whether it was.
- **When reloading is needed:** if three connections in a row open but never receive the page's state, the page can't get back in sync by itself, and says so with **Reload**. A new version deployed meanwhile is the other case: the `version` message on reconnect shows **A new version is available** (see [Deployment](deployment.md)).
- **While disconnected**, the UI disables sending (text being written stays) and the header shows **Reconnecting…** or **Offline**. After 3 s, a banner says since when; when it's back, "You're back online. Everything is up to date." for 4 s.
- **Restarts:** on shutdown the server closes sockets with code 1012 ("Server restarting"), and clients reconnect when it's back.

## Rate limits

The app is public and works without signing in, so `src/server/rateLimit.ts` limits each visitor, identified by IP address. Every tab from the same address shares the limits. Values are in `RATE_LIMITS`:

| What | Limit | When exceeded |
|---|---|---|
| Open connections | 10 at once | The connection is closed with code 1008, "Too many connections" (the client keeps retrying with backoff) |
| `thread.create` | Bursts of 5, then 5 a minute | `error`: "You're adding comments to new spots too quickly. Try again in N s." |
| `canvas.create`, `canvas.copy`, `canvas.open` | Bursts of 3, then 3 a minute, together | `error`: "You're creating canvases too quickly. Try again in N s." |
| `hello` and every other change (`comment.*` including `comment.restore`, `thread.resolve`, `thread.move`, `threads.resolve`, `history.get`, `person.get`, `feed.watch`, `canvas.rename`, `canvas.options`, `canvas.lock`, `canvas.delete`, `canvas.thumbnail`, `assistant.ask`) | Bursts of 30, then 30 a minute. A `threads.resolve` counts once, however many threads it holds | `error`: "You're doing that too quickly. Try again in N s." |
| `note.*`, `diagram.*`, `widget.*`, `model.*`, `models.swap`, `checklist.*`, `stroke.*`, `strokes.swap`, `video.*`, `image.*`, `shape.*`, `items.*` except `items.create` (one for the whole selection), `assistant.*` except `assistant.ask` | Bursts of 60, then 120 a minute, together: typing in a note or diagram saves about once a second | `error`: "You're doing that too quickly. Try again in N s." |
| `items.create` | Not limited: held back by its size (500 items) and each kind's most per canvas, such as 1,000 shapes (DECISIONS.md, 151) | |
| `typing` | Not limited | Clients already send it at most every 2 s, and it expires by itself |
| `cursor` | Bursts of 120, then 3600 a minute (60 a second): one tab sends at most 20 a second | Dropped silently, without an `error`: a missed position is replaced by the next |
| `ping` | Bursts of 10, then 10 a minute: a tab sends one every 25 s, and more when it wakes | `error`, which still proves the connection works; the client doesn't show it |
| `GET /api/flight`, `GET /api/flight/status` | Bursts of 20, then 20 a minute: one search per pause in typing | 429 with `Retry-After` and `{ "error": "Too many searches. Try again in a moment." }` |
| `GET /api/transit/route` | The same `lookups` bucket: bursts of 20, then 20 a minute | 429 with `Retry-After` and `{ "error": "Too many lookups. Try again in a moment." }` |
| `GET /api/locate` | The same `lookups` bucket | 429 with `Retry-After` and `{ "error": "Too many lookups. Try again in a moment." }` |
| `GET /api/weather` | The same `lookups` bucket: a map or 3D view asks once when a weather layer is chosen (or its area or set changes), then every 20 minutes | 429 with `Retry-After` and `{ "error": "Too many lookups. Try again in a moment." }` |
| `POST /api/images`, `POST /api/models` | Bursts of 20, then 10 a minute between them (`uploads`): a handful of pictures dropped at once, then a steady few. Pictures assistants add from links have the same, by the person they act for | 429 with `Retry-After` and `{ "error": "Too many pictures at once. Try again in N s." }` |
| The same with `?for=canvas-file` | Bursts of 310, then 60 a minute (`fileUploads`): all the pictures and 3D models that one canvas can have. The daily amount below counts for these too | The same |
| `GET /api/canvases/<id>/file`, `POST /api/canvas-files` | Bursts of 6, then 6 a minute between them (`canvasFiles`) | 429 with `Retry-After` and `{ "error": "Too many canvas files at once. Try again in N s." }` |
| `POST /api/images`, `POST /api/models`, by size | `UPLOAD_QUOTA_MB` (100) of new files a day per person (`UploadQuota` in `uploadQuota.ts`): a signed-in account, or else the visitor's address; a file the server already has costs nothing | 429 with `Retry-After` (until enough of the day's uploads are a day old) and `{ "error": "You've added 100 MB of files in the last day, the most one person can. Try again in 3 hours." }` |
| `/mcp` (any method) | Bursts of 60, then 60 a minute (`mcp`): an assistant lists the tools, then calls a few in a row | 429 with `Retry-After` and `{ "error": "Too many requests. Try again in a moment." }` |
| MCP write tools (`add_comment`, `reply`, `resolve_thread`, `add_note`) | The same buckets as the WebSocket messages they match (`threads`, `actions`, `actions`, `notes`), kept per account (`mcp:<name>`) rather than per address, on top of `mcp` | A tool error: "Too many changes. Try again in N s." |
| `add_items` | Not limited, apart from `mcp`; `undo_last_change` counts once, however many items it puts back | |
| `make_component`, `add_linked_copies` | One of `notes` each, however many copies: a component has at most 50 | |

Each limit is a `TokenBucket`: it holds up to the burst size and refills steadily, so normal use never notices it. `RateLimiter` keeps one bucket per visitor and kind, and the heartbeat drops buckets that have refilled.

**The visitor's address:** behind a proxy, every connection comes from the proxy, so `visitorAddress()` takes the address from a header instead:

- **On Railway** (`RAILWAY_PROJECT_ID` is set): `X-Real-IP`, which Railway's edge sets. `X-Forwarded-For` isn't used there: Railway doesn't document it.
- **With `TRUST_PROXY=1`:** the last `X-Forwarded-For` entry, the one the nearest proxy added. Earlier entries come from the client and could be invented to dodge the limits.
- **Otherwise:** the connection's own address.

## HTTP endpoints

| Path | Returns |
|---|---|
| `GET /`, `/features/`, `/build/`, `/changelog/`, `/_astro/*` | The [website](website.md), from `site/dist` |
| `GET /dashboard`, `/c/<id>` | The app |
| `GET /demo.mp4`, `/demo-poster.jpg` | The website's demo video and its poster. Static files answer `Range` requests with `206 Partial Content` |
| `GET /favicon.svg`, `/favicon.ico`, `/favicon-32.png`, `/apple-touch-icon.png`, `/icon-512.png` | The app's icon (from `public/`) |
| `GET /healthz` | `{ "ok": true, "threads": <count>, "canvases": <count>, "release": "v1.16.0" or null, "commit": "cd9098c" or null }`. Railway uses it as the health check. `release` is null until GitHub has the release (see [Deployment](deployment.md#releases)); both are null locally |
| `GET /api/threads` | All threads, newest first (read-only); `?canvas=<id>` for one canvas |
| `GET /api/canvases` | The same list as the `canvases` message (read-only) |
| `POST /mcp` | The [MCP endpoint](mcp.md) for AI assistants, as JSON-RPC (Streamable HTTP, stateless): reading tools for anyone; with `Authorization: Bearer <access token>`, write tools too (401 for a token that isn't valid). `GET` and `DELETE` get 405. Rate limited (above) |
| `GET /api/tokens` | The signed-in person's access tokens, `{ "tokens": [AccessToken, …] }`, newest first; 401 when not signed in. See [MCP endpoint](mcp.md#access-tokens) |
| `POST /api/tokens` | Makes an access token from JSON `{ "name": "…", "scope": "edit" }` (`scope` optional: `comment`, the default, or `edit`): 201 `{ "token": "ccp_…", "info": AccessToken }`, the only time the token is sent. 400 for a bad name or scope, or more than 10 tokens, 403 when `Origin` isn't this site, 415 when not JSON |
| `DELETE /api/tokens/<id>` | Revokes one of the signed-in person's tokens: 200, or 404 if they have no such token. 403 when `Origin` isn't this site |
| `GET /api/config` | Settings the browser needs from the server's environment, all public: `{ "keyedFeeds": ["oxyfi.trains"] }` (`keyedFeeds`: the feeds that need a key whose key the server has; never the keys) (`ClientConfig` in `src/shared/config.ts`) |
| `GET /api/flight?q=<flight number>` | The flight search: a flight number or callsign (`AT270`, `ba 256`, `RAM270`) as `{ "callsign": "RAM270", "airline": { "icao": "RAM", "iata": "AT", "name": "Royal Air Maroc" } or null, "route": [RouteAirport, …] or null }` (`RouteBook.resolve()`; see [Live data](live-data.md#real-feeds)). 404 `{ "error": "Not a flight number." }` when it isn't one, or its airline code is unknown. Rate limited (above) |
| `GET /api/flight/status?callsign=<callsign>` | A flight's status now, asked after the search card is shown, as `{ "status": { "state": "airborne" \| "ground" \| "unseen", "altitude", "speed", "heading", "lat", "lon", "type", "reg", "at" } or null }` (`fetchFlightStatus()`, kept 30 s per callsign; null when adsb.lol can't be asked). 400 when it isn't a callsign. Rate limited with the flight search |
| `GET /api/transit/route?feed=<feed id>&id=<route id>` | A transit route's details, for feeds in `TRANSIT_ROUTE_FEEDS` (`mbta.vehicles`, and `digitraffic.trains`, where the id is a journey, `2026-12-16_27`, and the answer adds each stop's `arrival`, `departure`, `track` and `cancelled`, with `next`, `at`, `timeZone` and `refreshMs`): `TransitRoute`, `{ "id": "Orange", "name": "Orange Line", "color": "#ED8B00", "destinations": ["Forest Hills", "Oak Grove"], "patterns": [{ "direction": 0, "name": "Oak Grove - Forest Hills", "typicality": 1, "shape": "<encoded polyline>", "stops": ["70036", …] }], "stops": { "70036": { "name": "Oak Grove", "lat": 42.43669, "lon": -71.07103 } } }`, cached an hour. 400 for another feed or a malformed id, 404 when there's no such route, 503 with `Retry-After` when the MBTA didn't answer. See [Live data](live-data.md#real-feeds) |
| `GET /api/locate` | Roughly where the visitor's network is, from their IP address (DB-IP's database, `IpLocator` in `src/server/locate.ts`), for "Use my location" when the browser can't say: `{ "lat": 51.5085, "lon": -0.1257, "city": "London" or null, "country": "GB" or null }`, `Cache-Control: private, no-store`. 404 `{ "error": "Couldn't tell where your network is." }` when it can't (a private address, one the database doesn't place, or no database yet). Rate limited (above); see [Live data](live-data.md#real-feeds) |
| `GET /api/export` | Every data file as one gzipped JSON bundle (`exportData()` in `src/server/backup.ts`), for backups. Needs `Authorization: Bearer <EXPORT_TOKEN>`: 401 without it, 404 if the server has no `EXPORT_TOKEN` (see [Deployment](deployment.md#backups)) |
| `GET /asyncapi.yaml` | The [AsyncAPI document](asyncapi.md) for this WebSocket API, with `Access-Control-Allow-Origin: *` |
| `GET /asyncapi` | A redirect (302) to AsyncAPI Studio showing that document, read-only; `?edit` for Studio's editor |
| `POST /api/images` | Keeps an uploaded image file for a [picture](data-model.md#uploaded-files): the file's bytes as the body (any content type), at most 8 MB. Answers 200 `{ "file": "<sha256>.<type>" }`, the name for `image.create`; the same bytes always get the same name and are kept once. 403 when `Origin` isn't this site, 413 when too big, 415 `{ "error": "That isn't a picture this app can show: use a PNG, JPEG, GIF or WebP." }` when its first bytes aren't one of those (SVG included), 429 when rate limited or over the day's quota (above). Anyone may upload; `image.create` checks the canvas. Files no picture uses are deleted after 6 hours |
| `GET /api/images/<file>` | An uploaded image file, with its type, `Cache-Control: public, max-age=31536000, immutable`, `X-Content-Type-Options: nosniff` and a sandboxing `Content-Security-Policy`. `HEAD` too. 404 for a name that isn't `IMAGE_FILE` or a file that isn't kept |
| `POST /api/models` | Keeps an uploaded [3D model](data-model.md#uploaded-files)'s file, a binary glTF, as `POST /api/images` does a picture's: at most 25 MB. Answers 200 `{ "file": "<sha256>.glb" }`; the `assetId` for `model.create` is `uploaded-<sha256>`, or `uploaded-plain-<sha256>` to draw it in the model's `color` and `finish`. 415 `{ "error": "That 3D model can't be shown: …" }` when `glbProblem()` finds something wrong: not glTF 2.0, incomplete, empty, needing other files, over 500,000 triangles, or too big once unpacked |
| `GET /api/models/<file>` | The file of a 3D model made to order ([Making 3D models](ai-assistant.md#making-3d-models)) or uploaded: `<sha256>.glb`, as `model/gltf-binary`, cached for good; 404 if there's none |
| `GET /api/canvases/<id>/file` | The canvas as [a file](canvas-file.md), to download. 404 if there's none, 422 `{ "error": "…" }` when it would be too big |
| `POST /api/canvas-files` | Reads a [canvas file](canvas-file.md), sent as JSON without its `files`, which are uploaded first. Answers 200 `{ "openId": "<id>" }` for `canvas.open`, or 422 `{ "error": "…" }` with what's wrong and in which item. 403 when `Origin` isn't this site, 413 over 20 MB |
| `GET /wallpapers/<id>.svg` | A canvas background picture (`CANVAS_WALLPAPERS`), a static file from `public/wallpapers/` |
| `GET /thumbnails/<canvasId>` | The canvas's thumbnail image, cached for a year (its address has `?v=`); 404 if it has none |
| `GET /docs/…` | This documentation |
| `GET /c/<canvasId>` | The built client's `index.html`, with the canvas's title and link-preview tags (Open Graph and Twitter: name, comment counts, thumbnail as `og:image`, or the app's icon, `/icon-512.png`, as a small card without one) added by `withPageMeta()` in `src/server/pageMeta.ts`, so apps such as Slack can preview the link without running the app. Unknown canvases get the plain page |
| Anything else | The built client; unknown paths get `index.html` |

All changes to canvases go through the WebSocket. The only writes over HTTP are uploading a picture's or 3D model's file (`POST /api/images`, `POST /api/models`), which changes no canvas until `image.create` or `model.create`; sending a canvas file (`POST /api/canvas-files`), which makes no canvas until `canvas.open`; and access tokens (`/api/tokens`).
