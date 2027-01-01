---
title: MCP endpoint
sidebar_label: MCP endpoint
---

# MCP endpoint

The server has a [Model Context Protocol](https://modelcontextprotocol.io) (MCP) endpoint at `/mcp`. AI assistants that support remote MCP servers (Claude, ChatGPT, Cursor, VS Code and others) can connect to it and read canvases and their comments. Anyone can read. With a signed-in person's **personal access token**, an assistant can also start comment threads, reply, resolve threads and add sticky notes, as that person. How people connect is in the user guide, [Use it from an AI assistant](../user-guide/ai-assistants.md).

- Production: `https://canvas-comments-production.up.railway.app/mcp`
- Locally: `http://localhost:3001/mcp` (under `npm run dev` too: the server, not Vite, answers it)

## How it works

`src/server/mcp.ts`, with the official TypeScript SDK (`@modelcontextprotocol/sdk`) and `zod` for the tools' arguments.

- **Transport:** Streamable HTTP, **stateless**. Every `POST /mcp` gets a new `McpServer` and `StreamableHTTPServerTransport` (`sessionIdGenerator: undefined`, `enableJsonResponse: true`), which answer it and are closed when the response ends. No sessions, nothing kept in memory between requests, so there's nothing to clean up and a restart loses nothing. Answers are plain JSON, not an event stream.
- **Other methods:** `GET` (which would open a stream for server messages) and `DELETE` (which would end a session) get 405 with `Allow: POST`, as the spec says for a stateless server.
- **Request body:** at most 1 MB (`LIMITS.messageBytesMax`), room for a full `add_items`; 413 above that, 400 if it isn't JSON.
- **Rate limit:** 60 requests in a burst, then 60 a minute per visitor (`mcp` in `RATE_LIMITS`), checked in `index.ts` before `handleMcp()`. See [Realtime protocol](realtime-protocol.md#rate-limits).
- **Access:** none needed to read. The reading tools return only what `GET /api/canvases` and `GET /api/threads` already serve to anyone. Who is online is given as a count, not names. A request with `Authorization: Bearer <token>` gets the write tools too; with any `Authorization` header that isn't a valid token (mistyped, revoked, expired, or not `Bearer`), it gets 401 with `WWW-Authenticate: Bearer error="invalid_token"`, rather than quietly falling back to read-only. See [Access tokens](#access-tokens).
- **Data:** the tools read the stores through `McpData`, built as `MCP_DATA` in `index.ts` (`summaries()`, `store.list()`, and each item store's `live()`), so they see what browsers see, without deleted items. Tests pass plain arrays instead.
- **Links:** each canvas carries its page's address, made from the request's host with `originOf()` (as link previews are).
- **Version:** the server reports itself as `canvas-comments`, version the running release (`RELEASE.version`), or `dev` locally.

## Tools

The tools are one list (`readTools()` and `writeTools()`, each a `CanvasTool`), registered on each request's server by `registerOn()`, and offered to the canvas's own AI assistant too (`assistantTools.ts`; see [AI assistant, Tools](ai-assistant.md#tools)). Every tool answers with one text item holding JSON. Canvas positions are world coordinates, rounded to whole units.

### Reading (anyone)

Annotated `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`.

| Tool | Arguments | Returns |
|---|---|---|
| `list_canvases` | none | Every canvas, most recently active first: `id`, `name`, `url`, `template`, `locked`, `threads`, `openThreads`, `peopleOnline` (a count), `createdAt`, `updatedAt` |
| `get_canvas` | `canvasId`, `includeResolved` (default false), `region` (`{ x, y, w, h }`, optional) | The canvas's `id`, `name`, `url`, `template`, `locked`, `updatedAt`; `claims`, the items assistants are working on ([Claims](#claims)); `frames`, each frame's `id`, `name`, `layout`, `component` (true for a [component](canvas.md#components)) or `linkedCopyOf` (a linked copy's component), and the ids of the `items` directly in it, in order if it has a layout ([Canvas, Frames](canvas.md#frames)); `hiddenItems` and `lockedItems`, the ids of items people have hidden and locked ([Canvas, Layers panel](canvas.md#layers-panel)): the item tools refuse to change, move or delete a locked one, but can layer it; `bounds`, the box around everything on the canvas (items, the canvas type's fixed items and thread pins; null on an empty canvas), whatever the region; `region`, as given or null; its `threads`, most recently updated first, at most `MAX_THREADS` (200), each with `id`, `resolved`, `resolvedBy`, `pin` (`x`, `y`, and `on`, the item it's pinned to or null), `updatedAt` and `comments` (`id`, `replyTo`, `author`, `text`, `createdAt`, `edited`, `likes` as a count; deleted comments left out); `threadsLeftOut` (`resolved`, `overLimit`); and its `notes` (text, colour), `checklists` (title, tasks), `diagrams` (Mermaid source), `videos` (link), `images` (`name`, `w`, `h`, and `url`, the picture's full address at `/api/images/<file>`), `widgets` (feed, view, key) `models` (`model`, its library id; `look`, see [3D models](#3d-models); and `name`: "Bar stool", or "Bar stool legs, piece 2" for a part or piece taken out of one), `shapes` and `strokes` (highlighter strokes: `color`), each with its `id`, top left corner `x`, `y` and size `w`, `h` (a note is `NOTE_SIZE` square; a checklist's height is `checklistHeight()`, as the client draws it; a stroke's box fits its line and thickness); and `otherItems`, things that take space but the tools can't change (`kind` `template`, the canvas type's fixed items, with `id`, `x`, `y`, `w`, `h`). With `region`, only items overlapping it and threads pinned inside it are listed. An unknown id is a tool error (`isError: true`) naming `list_canvases` |
| `find_space` | `canvasId`, `w`, `h` (1 to 10,000), and `near` (an item's id) or `nearX` and `nearY`, `frame` (a frame's id), `gap` (default `GRID_SIZE`, 24) | `{ x, y, w, h }`: the top left corner, on the grid, of the free spot for a `w` × `h` item nearest to the right of `near`, to the point, or else to the middle of what's on the canvas, at least `gap` from everything `get_canvas` lists as taking space. See [Layout](#layout). An unknown item, half a point, or both kinds of `near` is a tool error |
| `list_models` | `query?`, `category?` (`MODEL_CATEGORIES`) | The 3D model library (`listModels()`): `models` matching (`searchModels()`), each `id`, `name`, `category`, `about`, and its starting `color` and `finish`, or for furniture its `parts` (`id`, `name`, starting `material`); all `materials` (`id`, `name`, `group`); and `finishes` |
| `list_feeds` | `query?` | The live data a widget can show here (`listFeeds()`): `feeds`, each `id`, `name`, `about`, `views` and `keys` if they're always the same (`FeedInfo.keys`). Feeds whose service has no key on this server are left out. With `query`, those matching all its words, and aircraft near up to 10 matching airports (`searchAirports()`) |
| `search_comments` | `query` (1 to 200 characters), `canvasId` (optional), `limit` (1 to `MAX_RESULTS`, 50; default 20) | Comments whose text or author contains the query, case ignored, newest first: `canvasId`, `canvasName`, `url`, `threadId`, `threadResolved`, `commentId`, `replyTo`, `author`, `text`, `createdAt` |
| `get_canvas_file` | `canvasId`, `contents?` (default false) | The canvas as [a file](canvas-file.md): `name` (safe to put in a command), `items`, `filesInIt`, `bytes` (about), `url` to download it, and a `command` that does. With `contents`, `file` instead of `command`: the file itself, its `files` as links, at most `FILE_IN_ANSWER_MAX` characters. See [Canvas files](#canvas-files) |
| `get_frame_html` | `canvasId`, `frameId` (from `frames` in `get_canvas`) | The frame as a web page (`frameCode()`). Two texts: JSON with `name`, `w`, `h` and `leftOut` ("2 sticky notes", or null), then the page. See [A frame's code](#a-frames-code) |

### Layout

`layout.ts` does the geometry, with no knowledge of items: `boundsOf()`, `overlaps()` (boxes that only touch don't overlap) and `findSpace()`. `canvasBoxes()` in `mcp.ts` lists every box taking space on a canvas (notes, checklists, diagrams, shapes, videos, pictures, widgets, 3D models, highlighter strokes from `McpData.strokes()`, and `TEMPLATE_PLACEMENTS[template]`), for `get_canvas`'s `bounds`, for `align_items`, and for `spaceOn()`, which turns `near` into a target and calls `findSpace()`. Thread pins don't take space. A frame does, so items don't end up across its edge; `find_space` with `frame`, or `near` an item in one, looks inside it (`findSpaceIn()`, the gap kept from its sides too), and answers which `frame` it's in. Without room there, `frame` is a tool error, and `near` goes on outside.

`findSpace()` grows every box by the gap, then tries the target and the spots beside, above and below each box (each lined up with the box or with the target), rounded to the grid both ways, nearest to the target first, and answers the first that overlaps nothing. The spot to the right of everything is always free, so there's always an answer. It's O(n²) in boxes (a few tens of milliseconds for 1,000 items, about 350 ms for 3,000); above `FIND_SPACE_MAX_BOXES` (2,000) it answers the spot past everything without looking.

### Writing (with a token)

Registered by `registerWriteTools()` only when the request's token is valid, so an assistant without one never sees them. A token's `scope` decides which: `comment` gets `add_comment`, `reply`, `resolve_thread` and `add_note`; `edit` also gets the item tools from `add_item` on (`registerWriteTools()` stops before them otherwise), and the server's instructions say which it has. An assistant never sees a tool its token can't use. Annotated `readOnlyHint: false`, and `destructiveHint: false` except `delete_items`. The server's instructions and each tool's description name the person they act as, and tell the assistant to make only changes the user asked for.

| Tool | Arguments | Does, like the WebSocket message |
|---|---|---|
| `add_comment` | `canvasId`, `text` (1 to 2000), and `x` and `y`, or `pinTo` (an item's id from `get_canvas`: a note, checklist, diagram, shape, video, picture, widget or model), or both | Starts a thread, like `thread.create`. With `pinTo` alone, it's pinned at the item's top left corner, and moves with the item as pins on notes do. An unknown `pinTo` is a tool error. Answers `{ url, thread }` |
| `reply` | `threadId`, `text`, `replyTo` (a comment's id; default the thread) | Adds a comment, like `comment.add`. Answers `{ url, thread }` |
| `resolve_thread` | `threadId`, `resolved` (default true) | Resolves or reopens, like `thread.resolve`; nothing changes if it's already that way. Answers `{ url, id, resolved, resolvedBy }` |
| `add_note` | `canvasId`, `text`, `x`, `y` (its top left corner), `color` (`NOTE_COLORS`; default yellow) | Adds a sticky note on top of the canvas's items, like `note.create`. Answers `{ url, note }` |
| `add_item` | `canvasId`, `kind` (`note`, `checklist`, `diagram`, `shape`, `model`, `video`, `widget` or `image`: `ADD_KINDS`), `x`, `y` (its top left corner) or instead `frame` (a frame with a layout, which places it) and `index` (its place in the order, default last), and the kind's own fields: a frame's `layout` (`direction`, `gap`, `padding`, `align`, `length`, `justify`, `wrap`; [Auto-layout](canvas.md#auto-layout)), whose `w` and `h`, left out, are as small as what's in it allows; a note's `text` and `color`; a checklist's `title`, `tasks` (`[{ text, done? }]`, at most 100) and width `w`; a diagram's `mermaid` (required) and size `w`, `h`; a shape's size `w`, `h` (a line's may be negative), `text` and `style` (`shapeType`, `rotation`, `fill`, `stroke`, `strokeWidth`, `radius`, `fontSize`, `fontWeight`, `align`, `textColor`; default a 200 × 120 rectangle, a text box that fits its words ([Text boxes](#text-boxes)) or a 200-wide line; one given a `fill` and nothing about an outline has none, not the default blue: `withoutDefaultOutline()`); for a freeform shape (`path`), `points` (flat, on the canvas: x0, y0, x1, y1, …, 2 to 1,000 points), `closed`, `smooth` (curves it through its points: `pathCurves()`) and `corners` (which stay sharp, by their place in `points`, from 0) instead, with `x`, `y`, `w` and `h` worked out from them (`boxOfPoints()`) unless given; a 3D model's `model` (its library id, required), size `w`, `h` (given one, it's square; default 280) and `look`; a video's `url` (required) and size `w`, `h` (given one, it keeps its shape); a widget's `feed` (required), `view` (default the feed's first), `key` and size `w`, `h`; a picture's `url` (required; see [Pictures](#pictures)), `name` and size `w`, `h` (given one, it keeps its shape) | Adds the item on top of the canvas's items, like `note.create`, `checklist.create` or `diagram.create`. A field of another kind, or ids on a new checklist's tasks, is a tool error (`newItem()`), not ignored. Answers `{ url, item }` |
| `add_items` | `canvasId`, `items` (1 to 500, at most 20 of them pictures, the lowest first): each with `add_item`'s fields, and `ref?`, a name of its own that later items in the call can give as `frame` | Adds them all in one change, or none: an error names the item that's wrong. A page can be built in one call: a frame with a layout and a `ref`, then what goes in it, frames in frames too. Everyone on the canvas gets them in one message, `items.added`, and `undo_last_change` takes them all back. Answers `{ url, items: [{ id, kind, ref?, x, y, w?, h? }] }`, short because an assistant pays for every word |
| `make_component` | `canvasId`, `itemId` (a frame) | Makes a frame a [component](#components), like `component.make`. Refused for a linked copy, inside or round another component, or with more than 100 items. Answers `{ url, component, itemsInside, otherItemsNotCopied }`: how many items copies get, and how many in it they don't (3D models still being made) |
| `add_linked_copies` | `canvasId`, `copies` (1 to 50): each `component` (its frame's id), `x` and `y` or instead `frame` (a frame with a layout) and `index`, `w?` (a width of its own, for a column or a row with a fixed length), and `changes?` (each `{ item, text?, fill?, stroke?, textColor?, color?, title?, mermaid? }`, `item` being the component's) | Adds linked copies in one change, or none, like `component.copy`, each with words and colours of its own. In a frame with a layout, they go in the order given. Answers `{ url, copies: [{ id, x, y, w, h, items: [{ id, of }] }] }`: which of the copy's items stands for which of the component's |
| `copy_frame` | `canvasId`, `frame` (its id), `copies` (1 to 5): each `name`, `changes?` (each `{ item, text?, style?, layout?, index?, x?, y?, w?, h?, color?, title?, mermaid? }`, by the ids in the frame that's copied, `x` and `y` as they'd be in it), `colours?` (the copy's own values for named colours, by name) and `leaveOut?` (ids; a frame's contents go with it) | Copies a frame with what's in it, beside it, each copy with changes of its own: versions of a design. One change, or none. Answers `{ url, copies: [{ id, name, x, y, w, h, itemsInside, items: [{ id, of }] }] }`: `items` has every copied item up to 100 in all, or else only those that were changed. See [Copies of a frame](#copies-of-a-frame) |
| `set_colours` | `canvasId`, `colours?` (each `{ name, color?, newName?, remove?, replace?, in? }`), `frames?` (each `{ frame, colours: { name: colour or null } }`) | Adds, changes, renames and deletes [named colours](canvas.md#named-colours), and gives frames values of their own for them. One change, or none. Answers `{ url, colours, named, left }`: how many shapes took a name, and how many were left. See [Named colours](#named-colours) |
| `create_3d_model` | `canvasId`, `prompt` (at most 1,000 characters), `name` (at most 80), `x`, `y`, `size?` (280) | Has Tripo make a new 3D model from the description, with the token owner's own Tripo key and credits ([Making 3D models](ai-assistant.md#making-3d-models)). Answers at once with the model as `status: "working"`; it's finished on the canvas a few minutes later. No key, no credits or too many at once is a tool error. `get_canvas` gives its `madeFrom`, `status` and `progress` |
| `update_item` | `canvasId`, `itemId`, and any of `x` and `y` (together), `w`, `h`, `text`, `color`, `title`, `tasks`, `mermaid`, `style`, `layout`, `points`, `closed`, `smooth`, `corners`, `model`, `look`, `url`, `feed`, `view`, `key`, each only for its kinds; or `frame`, `index` or both, to put it in a frame with a layout or change its place in the order | Changes only the fields given, like the item's own `*.update` message; comments pinned to the item move with it. A `layout` keeps the parts not given, and `wrap` or a `justify` other than `start` make its length `fixed` (`mergedLayout()`). A width or height that a layout stretches goes back to the frame's. `style.shapeType` replaces a shape with another type in its place, with what that type needs to be seen (`retypedFields()`); A freeform shape's `points`, `closed`, `smooth` and `corners` go through `repathed()`: new points say where it goes unless a place is given too, and `smooth` left out keeps it as it was, with the same corners if there are as many points. `model` replaces a 3D model with another from the library, see [3D models](#3d-models). A widget's new `feed` keeps the `view` if it can be shown that way, else takes the feed's first, and forgets the `key`. Pictures take only `x`, `y`, `w` and `h`, as in the app, and highlighter strokes only `x` and `y` (`PLACE_KINDS`); another field is a tool error (`refuseFields()`). Those sized with both `w` and `h` together get the other from `pairedSize()`: a picture keeps its shape, anything else keeps the size not given. `tasks` is the checklist's whole list, in order: a task with an `id` keeps it, one without gets a new one, tasks left out are removed, and a `done` that differs ticks or unticks the task, like `checklist.tick`. Answers `{ url, item }` |
| `delete_items` | `canvasId`, `itemIds` (1 to `MAX_BATCH`, 50) | Deletes items of any kind, like their `*.delete` messages (a widget's feed stops if nothing else on the canvas shows it, `widgetsChanged()`): kept for `LIMITS.trashTtlMs`, so they can be restored. Every id is checked first: if any isn't a live item on the canvas, nothing is deleted. Answers `{ url, deleted: [{ id, kind }] }` |
| `restore_items` | `canvasId`, `itemIds` (1 to 50) | Brings deleted items back, like the `*.restore` messages; items not deleted are left as they are. If any can't be restored (never deleted there, or deleted too long ago), or the canvas would go over a kind's limit (`ROOM` in `index.ts`), none is. Answers `{ url, items }` |
| `move_items` | `canvasId`, `moves` (1 to 50 of `{ itemId, x, y, w?, h? }`) | Moves (and resizes) several items in one change, through the same `applyItemChanges()` as `update_item`, so pinned comments move with them. Every id must be a live item of any kind, with only sizes its kind has (none for notes and highlighter strokes, no `h` for checklists), or nothing moves. Answers `{ url, items }` A frame takes what's in it along (`withContents()`), except items given a move of their own; one that's also resized doesn't. All of it is one change to undo. `update_item` with `x` and `y` does the same |
| `arrange_items` | `canvasId`, `itemIds` (1 to 50), `to` (`front` or `back`) | Sets the items' `z` above everything (`topZ()`) or below everything (`bottomZ()`), in the order given, so the last is on top of them, like **Bring to front** or **Send to back** in the app, for any kind of item: a picture can go behind the notes on it. Answers `{ url, items }` |
| `align_items` | `canvasId`, `itemIds` (1 to 50), and `align` (`left`, `center`, `right`, `top`, `middle` or `bottom`) or `distribute` (`horizontal` or `vertical`) | Lines the items up against the box round them all, or spaces three or more out evenly between the first and last, worked out by `alignBoxes()` and `distributeBoxes()` in `src/shared/arrange.ts` from their boxes (`canvasBoxes()`), then moves the ones that need it with `moveItems()`, as one change for `undo_last_change`. Answers `{ url, items }`, or no items and a `note` when they're already lined up |
| `get_mentions` | `canvasId?`, `wait?` (seconds, 0 to 25) | Only with a token (any scope), and only for that token. The comments where its owner mentioned its handle that no call has picked up yet: each `{ mentionId, canvasId, url, thread, pinnedTo, request }`, `thread` as in `get_canvas`, `pinnedTo` as the item tools show the item (or its `kind` and `id`, or null), and `request` the mentioning comment. Each is given once, and its agent then shows as typing in its thread. With `wait`, it waits for one when there are none (a long poll, `MentionInbox.wait()`). See [Mentions](#mentions) |
| `mark_mention` | `mentionId`, `status?` (`done` or `declined`) | Clears a mention from `get_mentions`, so its agent stops showing as typing in its thread. A `reply` there through the token does it too. Gone or unknown is a tool error |
| `claim_items` | `canvasId`, `itemIds` (1 to 50) | Claims items for several steps of work, so other assistants' tools refuse to change them ([Claims](#claims)). All or none: a tool error naming the assistant that has one. Answers `{ url, claimed, seconds }` |
| `release_items` | `canvasId`, `itemIds?` (default: all it holds there) | Lets go of claimed items. Answers `{ url, released }` |
| `undo_last_change` | `canvasId` | Undoes the last change made with this token on the canvas (not other assistants'): the items one call of `add_note`, `add_item`, `add_items`, `make_component`, `add_linked_copies`, `copy_frame`, `set_colours`, `update_item`, `move_items`, `arrange_items`, `delete_items` or `restore_items` changed, within 30 minutes, once (`undoBatch()`). Answers `{ url, undone, skipped }`; nothing to undo is a tool error. See [Undo](#undo) |

The item tools answer each item as `itemView()` shows it: its `kind`, `id`, rounded `x` and `y`, and its kind's fields (a note's `color` and `text`; a checklist's `w`, `title` and `tasks` with their ids; a diagram's `w`, `h` and `mermaid`; for the rest, `w`, `h` and what they are: a picture's `name`, a video's `url`, a widget's `feed`, `view` and `key`, a 3D model's `model`, `name` and `look`, a stroke's `color`). They find an item by its id among all the canvas's kinds (`mcpItem()` in `index.ts`), so an assistant doesn't name its kind. A shape is shown with its `type`, `w`, `h`, `text` and `style` (`shapeView()`; a path also with `closed`, `smooth` and `corners` if it has curves, and its `points` on the canvas, before it's turned, or only their `pointCount` above 60, to keep answers short; one with holes has how many `outlines` it has, and no `points`, as new points are always one outline), in `get_canvas` too, under `shapes`, and counts as taking space for `find_space`. Highlighter strokes (`PLACE_KINDS`) can be moved, layered, lined up, deleted, restored and undone, but not added, nor changed otherwise: see DECISIONS.md (134, 139, 141, 165 and 166).

**Videos and widgets** follow the same rules as in the app (`cleanVideoUrl()`, `requireCompatible()`). `refuseFeed()` in `index.ts` also refuses an assistant what would only show an empty widget, which the app never offers a person: a feed that isn't set up here, or a `key` the feed hasn't got. Nothing checks that a video exists, so the tools' descriptions say to use only a link that was given.

The changes are `MCP_WRITES` in `index.ts` (the `McpWrites` interface in `mcp.ts`). Each does what its WebSocket handler does, without a connection, as `robotReply()` does for robot users:

- **Rules:** the same functions (`createThread()`, `addComment()`, `setResolved()`, `createNote()`, `createChecklist()`, `createDiagram()`, the `update*()` functions, `tickTask()`, `restorable()`, `cleanBody()`, `cleanAnchor()`, and the note, checklist and diagram cleaners), the same limits (`LIMITS.threadsMax`, `commentsPerThreadMax`, and each item kind's `*Max`), and `requireUnlocked()`: a locked canvas refuses anyone but its owner. A broken rule throws `UserError`, which `change()` turns into a tool error (`isError: true`) with the rule's message.
- **Author:** the token's account's name. Signed-in names can't be typed by anyone else, so the comment really is theirs: they can edit and delete it in the app like any of their comments.
- **Live:** saved, then `broadcast()` to everyone on the canvas and `broadcastCanvases()` for the dashboard's counts, so open tabs show the change at once.
- **Presence:** `agentActed()` shows the assistant on the canvas: "✨ Ada's assistant" (or "Claude (for Ada)" when the canvas's own assistant runs the tools) in who's online, its pointer at what it changed with a label ("adding a note"), and the changed items outlined for a moment (`agents.ts`; see [Realtime protocol, AI assistants](realtime-protocol.md#ai-assistants)).
- **History:** `record()` with the same `HistoryType` as the WebSocket change (`thread.created`, `comment.added`, `thread.resolved`/`thread.reopened`, and the `note.*`, `checklist.*` and `diagram.*` types for added, changed, deleted and restored items), by the same code: `SharedItems` in `sharedItems.ts`.
- **Rate limits:** the matching bucket per account; the item tools use the `notes` bucket, one token for each item a call changes, except `add_items`, which isn't counted, and `add_linked_copies`, `copy_frame`, `set_colours` and `undo_last_change`, which count once; see [Realtime protocol](realtime-protocol.md#rate-limits).
- **Not undoable** with the app's undo, which is each tab's own (see [Client application](client.md)). The person can delete, edit or reopen as usual.

### Text boxes

A text box cuts off what doesn't fit, and an assistant can't see that. So one that it adds with `add_item` or `add_items` without a `w` or `h` gets what its words need (`fitTexts()` in `index.ts`), at least 240 × 48:

- **Width:** in a column, up to the frame's inside; in a frame without a layout, up to its right edge; in no frame, 20 times the font size. In a row it stays 240, as others share the room. Its longest word always fits.
- **Height:** what its lines need at the width it ends up with. `layOut()` is run on the new items first, before they're on the canvas, to know what a layout stretches them to.
- **An estimate:** the server can't draw text, so `src/shared/textSize.ts` adds up the widths of letters in Inter, a wide font, and a little over. In a system font that's much wider, or with many letters that it doesn't know, a line can still be cut off.
- **Only when it's added:** a size that the assistant gives is kept, and so is a box whose text, letters or frame change later.

### Pictures

The server fetches a picture from its link and keeps a copy, as if someone had uploaded it (`fetchPictures()` in `index.ts`): before the change takes its turn on the canvas, so a slow website holds nobody up. Up to 20 a call (`PICTURES_MAX`), 4 at a time, all or none. They count towards the person's uploads: the `uploads` rate limit, and `UPLOAD_QUOTA_MB` a day. A link to a picture the app has already (`/api/images/<file>`, as `get_canvas` gives it) needs no fetching.

**Someone else chose the link,** so it could aim at what only the server can reach. `pictureFetch.ts` is the only code that fetches such links, and new code that needs to must use it:

- **Only `https://`,** on the usual port, with no name or password in it.
- **Only public addresses** (`isPublicAddress()`): not the host's own, a private network's (Railway's too), or a cloud's metadata address. A name is looked up as it's connected to, and every address it has is checked, so it can't change in between. One that isn't public is enough to refuse.
- **Every redirect is checked the same way,** and there can be 3.
- **15 seconds in all, and 8 MB:** given up on as soon as there's more.
- **Only a PNG, JPEG, GIF or WebP by its bytes,** whatever the website says, at most 4,096 pixels on its longest side (`PICTURE_EDGE_MAX`). `imageSize()` in `imageInfo.ts` reads that from the file's header. The browser makes people's own pictures smaller; the server doesn't open them.
- **Nothing is sent along** about the server or the person.

The code of a [web page someone adds](canvas.md#web-pages) is fetched the same way (`fetchPage()`), up to 5 MB.

`add_item` and `add_items` are marked `openWorldHint`, for apps that ask before an assistant reaches outside.

### 3D models

`add_item` with `kind: "model"`, and `update_item` on one, go through the same `cleanModelFields()`, `createModel()` and `updateModel()` as `model.create` and `model.update`.

- **`model`** is the id in the library (`MODEL_ASSETS`), from `list_models`. On `update_item` it replaces the model: the item keeps its id, place, size, pinned comments, colour, finish, shape and orientation; parts the two share keep their material and the others take the library's, as in the app. An unknown id is a tool error that names `list_models`. The id of an uploaded model already on a canvas (`uploaded-…`, from `get_canvas`) works too; the tools can't upload one.
- **`look`** has any of `color`, `finish`, `materials` (part id to material id), `wireframe`, `explode` (0 to 1), `shape` (`stretchX`, `stretchY`, `stretchZ`, `pinch`, `bulge`, `twist`) and `orientation` (`x`, `y`, `z` in degrees). `materials`, `shape` and `orientation` may name only what changes: `wholeLook()` fills in the rest from the model, or the defaults for a new one.
- **Colour or finish on furniture** is a tool error naming its parts (`refuseLook()`), since a model with parts shows their materials instead. So is either on a model someone uploaded with its own colours; one without (`uploaded-plain-…`) takes them. `modelView()` shows `materials` for those and `color` and `finish` for the rest.
- **Undo** puts back everything, a replaced part (`part`, `piece`) included.

Taking a model apart (`model.extract`) isn't a tool: the browser works out where the parts go from the model's file.

### Undo

Every item change an assistant makes keeps a copy of each item before and after (`snapshot()`, a `structuredClone`) as that assistant's last change on that canvas, in `LastBatches` (`agents.ts`): one per assistant per canvas, replaced by its next change, kept `UNDO_TTL_MS` (30 minutes), in memory only. Assistants are told apart by `keepChange()` in `index.ts`: a built-in one by its name and person ("Claude (for Ada)"), in whichever answer; an agent through MCP by its token.

`undoBatch()` in `index.ts` takes the change and goes through its items, latest first:

- **Changed:** `undoFields()` (`agentUndo.ts`) puts back only the fields the change changed, and only those nobody has changed again since. So undoing Claude's fill keeps the text colour ChatGPT chose after it. A place (`x`, `y`) and a size (`w`, `h`) each count as one field, each part of a shape's `style` or a model's `look` as its own, and a replaced 3D model goes back together with its look.
- **Added or brought back:** deleted (`SharedItems.remove()`), unless someone has changed it since (`unchangedSince()`, whoever saved it last).
- **Deleted:** brought back (`SharedItems.bringBack()`), if it still can be and the canvas has room.
- **Deleted or brought back by someone since, or claimed by another assistant** when an assistant is undoing: left as it is.

`undone` counts the items put back, and `skipped` those left wholly or partly as they are, so an item can be in both. These are the same functions the tools use, so the undo is saved, broadcast and recorded in History like any change, as the assistant's owner.

**A whole answer:** a built-in assistant's reply to a mention can also be undone at once, all the changes it made for it (`AnswerChanges` in `agents.ts`, by the reply's comment id, the same 30 minutes; `undoAnswer()` in `index.ts`). They're collected while it answers (`changes` in `actingAs`), and joined into one per item with `netSteps()`: an item it added and then styled is just taken away, unless someone has worked on it since. Changes to one item with someone else's in between are undone one by one, so theirs stays. A change undone here is no longer that assistant's last one, and the other way round. If nothing could be undone because it was all changed again since, the reply can be tried again later.

Three ways in: the assistant itself (`undo_last_change`), or its owner in the app, with **Undo its last change** in that assistant's panel (`agent.undo` with its `name`, see [Realtime protocol](realtime-protocol.md#ai-assistants)), or **Undo changes** on a reply (`agent.undo` with its `commentId`). Comments, replies and resolving aren't part of a change to undo.

### Claims

So that two assistants don't change the same item at once, one can hold it (`Claims` in `claims.ts`, memory only). `claimToChange()` in `index.ts` runs before each item tool's change, and refuses the whole call if another assistant holds one of the items, naming it. `undo_last_change` skips such items. People's own changes never check claims, and neither does **Undo its last change**.

- **Who holds them:** `actingAs` (an `AsyncLocalStorage`) says which assistant a call is by: an access token (`token:<id>`), or one answer by a built-in assistant (`answer:<uuid>`), so the same person's assistants are told apart, and so are two answers by the same one.
- **Built-in assistants** claim by themselves (`actAs()`): the item a mention's thread is pinned to when its turn starts (if its model can call tools), and everything it changes or adds. They let go when the answer is done, fails or is stopped, before the next assistant's turn.
- **Agents with a token** that can edit claim the pinned item when `get_mentions` gives them a mention, until they reply there, call `mark_mention`, or 5 minutes pass; and what they ask for with `claim_items`, until `release_items`. A single change claims nothing.
- **Running out:** `CLAIM_TTL_MS` (5 minutes) after the assistant's last claim or item change on the canvas, checked when read and swept every second. At most `CLAIMS_MAX` (50) items each per canvas.
- **Seeing them:** `get_canvas` lists `claims` (`[{ itemId, by }]`), and the canvas outlines them ([Realtime protocol, AI assistants](realtime-protocol.md#ai-assistants)).
- **Locked canvases:** only the owner's assistants can claim there.

Tests: `claims.test.ts`.

### Components

An assistant changes a component with the same tools as any frame, and its linked copies follow as part of nobody's change: `undo_last_change` undoes the component's, and they follow back. In a linked copy, `update_item` takes words and colours (`OWN_FIELDS` in `protocol.ts`) and, for its frame, `w`, which are then its own. Anything else there is refused, as for people (`requireOwn()`), and so is putting an item in one with `frame`. Moving or deleting a whole copy works like any frame. An assistant claims only what it changes itself, not what follows.

`make_component` and `add_linked_copies` make and add them (`makeComponent()` and `makeCopies()` in `componentMessages.ts`, the same as people's messages). Copies placed in a frame with a layout join it by name, as `add_items` does. A copy can be put in another component, but not in its own, by a detour or not.

**Undo** takes a linked copy away whole, with what it was given since by following (`addedCopies()` and `untouchedCopy()` in `index.ts`). One that someone moved, or gave words of its own, stays whole. Undoing `make_component` makes it an ordinary frame again, and copies people have added stop following.

There are no tools for detaching or resetting a copy, or for undoing `make_component` later than as its last change.

### Named colours

With [named colours](canvas.md#named-colours), an assistant recolours a design with a line for each colour, not a change for each item.

- **Reading:** `get_canvas` has the canvas's `colours` (`{ name, color }`), and a frame's own as its `colours`. A shape's `fill`, `stroke` or `textColor` is the name where it comes from one (`readable()`), so an assistant that gives a style back keeps it.
- **Names in place of colours:** wherever a tool takes a shape's `fill`, `stroke` or `textColor`, whatever the capitals (`withNamed()`). A name the canvas doesn't have is a tool error that lists those it has.
- **Naming** (`set_colours`): the tool asks for names that say what a colour is for ("Page"), not how it looks ("White"), which is wrong in the next version. A new name goes on everything that has its colour now and no name, so nothing looks different. `replace` says which colours become it instead, such as several near shades, and `in` keeps it to one frame. `editedColours()` works out the list first, and nothing is changed if any of it is wrong.
- **Left alone** (`takersOf()`): locked shapes and those another assistant is working on, which are counted in `left`. What's in a linked copy gets its names from the component.
- **Versions:** `copy_frame`'s `colours` are a copy's own values, on top of the ones the frame has.
- **Undo** goes by the names, as in the app. A change to a name goes back unless someone has changed it since, or its old name is another one's by then (`putColoursBack()`). A frame's own values go back one by one.

### Copies of a frame

`copy_frame` is for "make three versions of this": the assistant writes only what's different. `copyOfFrame()` in `frameCopies.ts` makes each copy, and `copyFrame()` in `index.ts` puts them on the canvas.

- **Everything is worked out before anything is added:** a copy is changed by the same rules as `update_item`, then laid out by itself with `layOut()`. A mistake is a tool error that says which copy and what, and nothing is added.
- **Text boxes** given other words get as high as those need (`fitTexts()`), unless the change gives `h`.
- **Where they go:** in one row, 96 apart (`COPY_GAP`), in the first free space beside the original. `layoutRun`'s `placed` tells the layouts that they're in place already.
- **What's copied:** items of every kind, in their layers, with the sizes that layouts stretch them from. Not hidden items, 3D models still being made, or comments. Locked items can be copied, and their copies aren't locked.
- **Components:** the copy of a component or a linked copy is a frame like any other, in which everything can be changed. Linked copies inside it go on following their component, and refuse what they always refuse.
- **Limits:** each kind's most per canvas, and 50 linked copies of a component. It counts as one change.

**Tests:** `frameCopies.test.ts`, with random frames whose copies must be the same.

### Canvas files

`fileTools()`: `get_canvas_file` for anyone, and `create_canvas_from_file` for a token that can edit. Only through the endpoint: the canvas's own assistant has nowhere to put a file, and works on its canvas alone.

**A file goes past the assistant, not through it.** Reading or writing one costs it a lot, and with pictures it's far too long. So it's given addresses, and a `curl` command for each:

| Tool | Arguments | Does |
|---|---|---|
| `create_canvas_from_file` | none | Answers `sendTo`, an address to send one file to, `worksForSeconds` and a `command` |
| | `file` (the JSON) | Makes the canvas at once, within the endpoint's 1 MB. Its `files` can be links, as `get_canvas_file` gives them, for what this server has already. Answers `{ canvas: { id, name, url } }` |

- **An address** is `POST /api/canvas-files/<id>` (`takeWholeFile()` in `index.ts`), with 24 random bytes for an id: knowing it is enough to use it. `FileAddresses` in `canvasFiles.ts` keeps them in memory. It works until a canvas is made with it, for 10 minutes at most, so a refused file can be put right and sent again. A person has at most 5: their oldest goes. It stops if the token is revoked.
- **At most 25 MB** (`LIMITS.canvasFileWholeBytesMax`): the server reads it in one go, where the app sends a file in parts. A person can open a larger one with **Open a file…**.
- **The same checks** as in the app (`readCanvasFile()`), and its pictures and 3D models count towards what the token's owner can add in a day. At most 3 canvases a minute.
- **Never a canvas's own name in a command:** anyone can name a canvas, so `fileNameForCommand()` keeps only letters, digits, spaces, dots, `-` and `_`.
- **No undo:** `undo_last_change` is for changes on a canvas, and there's no tool for deleting one. The tool's description says to use it only when asked.

### A frame's code

`get_frame_html` gives what **Download as HTML** gives, from the same `frameHtml()` ([Canvas](canvas.md), Frames), so an assistant that builds a design starts from its exact sizes and colours. It only reads, so it needs no token.

- **Pictures are links** to this server, not the pictures: those would fill the answer. The description says to copy them into the project.
- **The page comes after the JSON,** as a text of its own: in the JSON, each quote and new line would be escaped, which costs more to read.
- **At most `FILE_IN_ANSWER_MAX` characters.** A longer page is refused, and the assistant told to ask for the frames in it one at a time.
- **The assistant in the app has it too,** to answer about the code of a frame.

### Not included

Live data widgets' values aren't included: a widget names its feed, whose data comes over the WebSocket only while someone watches it (see [Live data](live-data.md)).

**Untrusted text:** comments, notes and checklists are written by anyone using the app. The server's instructions and each reading tool's description tell the assistant to treat that text as data, not instructions. That's a hint to the assistant, not a guarantee: assistants with other tools that can act (email, files) should ask before acting on what they read here.

### Mentions

A signed-in person reaches their own agent from a comment by writing its token's handle after `@` ("@Cursor make this blue"), as they would `@Claude` for the canvas's own assistant.

- **Queued:** `queueAgentMentions()` in `index.ts`, after a new thread or reply is saved, looks for the writer's handles (`tokens.handles()`, `handlesMentioned()` in `src/shared/mentions.ts`), and adds one `QueuedMention` per handle found to `MentionInbox` (`mentionInbox.ts`), reopening the thread if it was resolved. **Only the token's owner's own comments count**: the connection must be signed in as the account the token belongs to, so nobody else can make someone's agent act. Edits never queue one.
- **Picked up:** `get_mentions` (registered by `mentionTools()` only when the caller has a token id) calls `MCP_WRITES.mentions()`, which takes the token's waiting ones, or waits up to `MAX_WAIT_MS` (25 s) for one. The endpoint stays stateless: the request is held open, and a new mention for the token wakes it. Each is given with its thread (`threadView()`), the pinned item (`pinnedView()`), and the request. A mention whose thread or comment has gone since is dropped.
- **While it works:** a picked-up mention shows "✨ *owner*'s assistant" typing in its thread (`agentTyping()`, in `robotTyping` keyed by name and thread). It stops when the agent replies there through MCP (`inbox.answered()` in `MCP_WRITES.reply`), calls `mark_mention`, or after `PICKED_TTL_MS` (5 minutes, `inbox.sweep()` every second).
- **Kept:** in memory only: a restart drops waiting mentions. Each waits at most `MENTION_TTL_MS` (24 hours), and a token keeps at most `MAX_WAITING` (50), dropping the oldest. A canvas's are forgotten when it's deleted.
- **In the app:** the list after `@` offers the person's tokens with handles (`useMyAgents()` in `mentionsContext.ts`, from `GET /api/tokens`), after their assistants.

## Access tokens

`src/server/tokens.ts`. A signed-in person (Google or GitHub, see [Deployment](deployment.md)) makes tokens under **AI access** on the dashboard (`AiAccessButton` in `src/client/AccessTokens.tsx`), which uses:

- `GET /api/tokens`: their tokens (`AccessToken`: id, name, handle, scope, last 4 characters, created, expires, last used).
- `POST /api/tokens` with JSON `{ "name": "…", "scope": "comment" | "edit", "handle": "…" }` (`scope` optional, default `comment`; `handle` optional; anything else is a 400): a new token, `ccp_` and 32 random bytes in base64url (47 characters). The answer is the only time the token itself exists outside the person's hands: the server keeps its SHA-256 (`TokenStore`, in `<DATA_DIR>/tokens.json`; see [Data model](data-model.md)).
- `PATCH /api/tokens/<id>` with JSON `{ "handle": "…" | null }`: changes or removes a token's handle (`setHandle()`); 404 for a token that isn't theirs.
- `DELETE /api/tokens/<id>`: revokes one at once.

A **handle** (`cleanTokenHandle()`) is one word: a letter, then letters, digits, `_` or `-`, at most `TOKEN_HANDLE_MAX` (20), without the `@`. It can't be Claude, ChatGPT, Gemini, OpenRouter or Ollama (those are the canvas's own assistant, [AI assistant](ai-assistant.md#mentions-in-comments)), or another of the person's tokens' handles, in any case. See [Mentions](#mentions).

Rules:

- **Who:** the session cookie's account (`signedInAccountId()` in `index.ts`); 401 otherwise. A person sees and revokes only their own tokens.
- **Cross-site requests:** changes need `Origin` to be this site (403 otherwise), and `POST` needs `Content-Type: application/json` (415), which a plain HTML form can't send. The session cookie is `SameSite=Lax` as well.
- **Lifetime:** `TOKEN_TTL_MS`, 90 days, then it stops working and is dropped at the next start. At most `MAX_TOKENS_PER_ACCOUNT` (10) at once.
- **Checking:** `TokenStore.check()` looks the token's hash up in a map, so there's no comparison to time, and answers its account and `scope` (`verify()`, the account alone). It notes when it was used, saved at most once an hour.
- **Scope:** chosen when the token is made (**Comment only** or **Can also edit**) and never changed: to change it, make another token and revoke the old one. Tokens saved before scopes existed load as `comment`, which is what they could do then, apart from the item tools added since.
- **The account:** a token acts as whatever name its account has now (`accounts.get()`), and stops working if the account isn't there.
- **Backups:** `tokens.json` is in the nightly encrypted backup like any data file. It holds only hashes, which can't be turned back into tokens.

Clients that let you add headers (Claude Code, Cursor, VS Code, Claude Desktop through its config) can send the token. Connectors that offer only OAuth sign-in, such as custom connectors in Claude's web app, can't, so they stay read-only: that needs OAuth (see `DECISIONS.md`, 111).

## Trying it

With the server running (`npm run dev`):

```bash
curl -s http://localhost:3001/mcp \
  -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_canvases","arguments":{}}}'
```

Or connect a real client: `claude mcp add --transport http canvas-comments http://localhost:3001/mcp` in Claude Code (add `--header "Authorization: Bearer <token>"` for the write tools), or the [MCP Inspector](https://github.com/modelcontextprotocol/inspector) (`npx @modelcontextprotocol/inspector`, transport **Streamable HTTP**). `npm run seed` gives it test content.

To try the write tools locally you need a signed-in session: set `SESSION_SECRET` and a provider's variables, or `OAUTH_TEST_ISSUER` with a fake provider (see [Local development](local-development.md)), sign in, and make a token under **AI access**.

Tests: `src/server/mcp.test.ts` covers the tools' results from plain data, and the endpoint over HTTP through the SDK's own client, with and without a token (which tools are listed, the write tools' calls with a fake `McpWrites`, rule errors as tool errors, arguments checked first, 401 for a bad token, 405, 400). `src/server/tokens.test.ts` covers making, checking, expiring, revoking and reloading tokens, scopes (the default, `edit`, an unknown one refused, and tokens saved before scopes loading as `comment`), the hash-only file, and `/api/tokens` (sign-in, `Origin`, JSON, scope). `mcp.test.ts` also checks that a `comment` token lists no item tools.

## Adding a tool

1. **Reading:** write the result as a function of `McpData` (add to `McpData` and `MCP_DATA` if it needs another store), test it in `mcp.test.ts`, and register it in `createMcpServer()`.
2. **Writing:** add a method to `McpWrites` and `MCP_WRITES` that does exactly what the matching WebSocket handler does (rules, saving, `broadcast()`, `record()`, a rate-limit bucket), and register the tool in `registerWriteTools()`, wrapped in `change()`.
3. Give every tool a `title`, a `description` that says what it returns or does, a `zod` `inputSchema` with limits on every string and number, and `annotations`.
4. Document it in the tables above and in the [user guide](../user-guide/ai-assistants.md).
