---
title: Client application
sidebar_label: Client application
---

# Client application

The client is React 19, built with Vite. Entry: `src/client/main.tsx` → `App`.

## App flow

1. `App` sends `/` to `/dashboard` (`Redirect`, replacing the history entry). The server answers `/` with the [website](website.md), so this only happens under Vite or without a build of the website. It reads the username and avatar colour from `localStorage` (`canvas-comments:author`, `canvas-comments:avatar-color`). If there's no username, or the user selected **change**, it shows `UsernameGate`, pre-filled with the current values. First, `useAuth()` (`auth.ts`) asks `GET /auth/me` who's signed in and which providers are on (rendering nothing until it answers): a signed-in person's name is the account's, there's no name screen, and **change** becomes **sign out** (`ChangeName`). `UsernameGate` shows **Continue with Google/GitHub** links for the providers that are on, checks a typed name with `GET /auth/check` before continuing, and says why it's shown when the saved name turned out to be an account's or the address has `?signin=failed` (which `useAuth()` removes). `rt.accounts` (from the `accounts` message) goes into `AccountsContext`, so `Avatar` shows an account's picture, falling back to the initials if it doesn't load, and a ✓.
2. Once a username is set, it renders the page for the address (`useRoute()` in `route.tsx`):
   - `/dashboard`: `CanvasIndex`, the dashboard: canvas types to start from, and every canvas.
   - `/c/<id>`: `Board` for that canvas, keyed by the id. The server sends this page with the canvas's link-preview tags; the client then sets `document.title` itself as the canvas is renamed.
   - `/widgets`: `WidgetsIndex`, the widgets page: every feed, by kind, and aircraft near every airport. See [Live data](live-data.md#on-the-client).
   - `/widgets/<feed id>`: `WidgetPage`, one live data feed on its own, keyed by the feed (`NotFound` "Widget not found" for an unknown one). See [Live data](live-data.md#on-the-client).
   - Anything else: `NotFound` ("Page not found").
3. `Board`:
   - opens the realtime connection with `useRealtime(author, color, canvasId)`, and shows `NotFound` ("Canvas not found") if the server says the canvas doesn't exist
   - provides everyone's avatar colours through `AvatarContext`, with the user's own colour applied straight away
   - lays out the header, the canvas (`InfiniteCanvas` with `CommentPins` inside) and the comments panel (`CommentsPanel`)
   - holds the UI state shared between them

## Pages and addresses

`src/client/route.tsx` is a small router, with no library:

- `parseRoute(pathname)` reads the address into `{ page: "home" }` (`/`), `{ page: "index" }` (`DASHBOARD`, `/dashboard`), `{ page: "canvas", canvasId }`, `{ page: "widgets" }` (`WIDGETS`, `/widgets`), `{ page: "widget", feedId }` (`/widgets/<feed id>`) or `{ page: "missing" }`. `canvasPath(id)` builds `/c/<id>`; `widgetPath(feedId, view?, key?)` builds a widget's page, with `?view=` and `?key=` when given.
- `useRoute()` reads `location.pathname` with `useSyncExternalStore`, re-rendering on `navigate()` and on the browser's back and forward buttons (`popstate`).
- `navigate(path, replace?)` calls `history.pushState` (or `replaceState`), which doesn't fire `popstate`, so it tells the subscribers itself.
- `Link` is an `<a>` with a real `href`: a plain click navigates in place, and Ctrl, Cmd, Shift or middle click keep the browser's own behaviour.

The server and Vite's dev server both answer unknown paths with `index.html`, so a canvas address can be opened directly or reloaded.

**`CanvasIndex`** (`CanvasIndex.tsx`) is the dashboard:

- **`TemplateStrip`:** a button per canvas type, with its preview picture (`TEMPLATES`, images in `public/templates/`, made by `npm run template-previews`). Choosing one, or **Create new**, opens `CreateDialog`: a native `<dialog>` holding the `NewCanvas` form, keyed by the type chosen so each opening starts fresh. The form's error line is reserved, so an error doesn't move the buttons.
- **Filter, sort and view:** `arrange()` in `dashboard.ts` filters by owner and sorts (last active, name, or date created). The view (`CanvasTable` or `CanvasCard`s) and the sort are kept in `localStorage` (`canvas-comments:dashboard`); the filter isn't.
- **A stable order:** the order on screen is sorted when the page loads or the sort or filter changes, then kept by `keepOrder()`: canvases keep their places as they get busier, gone ones leave, and new ones go at the end. It's adjusted during render, like the comments list's held threads, not in an effect. Sorting by last activity live would move rows under the pointer every time someone commented.
- **Fixed sizes:** thumbnails have fixed boxes, online users a fixed-height line (avatars only, in the table), and "last active" stays on one line, so live updates don't change a row's height. Measured layout shift while another person comments: 0.0001.
- **Entries:** the whole row or card opens the canvas, through a stretched link (`after:absolute after:inset-0` on the name's `Link`); `CanvasMenu` (**⋯**) sits above it (`z-10`), so its buttons aren't nested in the link. The same `CanvasMenu` is beside the name on the canvas page (`CanvasName`, with `onRenameHere`). It offers **Open in new tab** and **Copy link** (dashboard only), **Rename…** (on the dashboard a `RenameDialog` modal, on the canvas page the name edited in place; hidden on someone else's locked canvas), **Share…** (`shareCanvas()` in `Share.tsx`), **Copy this canvas** (`copyCanvas`, a `canvas.copy` request; `openCopy()` navigates to the copy once it's answered) to everyone, and **Lock**/**Unlock** and **Delete…** (with a `ConfirmDialog`) to the owner, sent with `renameCanvas`, `lockCanvas` and `deleteCanvas` on the page's own connection (through `useUndo()` on the canvas page). It closes on Escape (focus back on the button) or a click elsewhere; when a dialog closes, focus goes back to the ⋯ button a frame later (closing a modal first returns it to the menu item, which is gone). The open menu's wrapper is raised to `z-30`, above the next entry's ⋯ (`z-10`).
- **`Thumbnail`:** the canvas's thumbnail, or until it has one, its type's preview (the items are the same); the dotted grid for blank canvases.

**Share…** in the ⋯ menu (`shareCanvas()` in `Share.tsx`): on touch-first devices with the Web Share API (`navigator.share` and `(pointer: coarse)`), it opens the system share sheet with the canvas's name and address; closing the sheet (`AbortError`) does nothing more, and any other failure falls back to the dialog. Elsewhere it opens `ShareDialog`, a native `<dialog>` with the link and the embed code (`embedCode()`: an `<iframe>` of `/c/<id>`, the name escaped), each with a copy button. The result ("Copied") has a reserved line; if the clipboard refuses, the text is selected for the person to copy. **Share via…** appears where `navigator.share` exists. Embedding works because the server sends no `X-Frame-Options` or `frame-ancestors`; inside the frame, the app is the same, username prompt included.

`Board` captures and sends thumbnails (an effect on the items' fingerprint and the stored one; see [Canvas internals](canvas.md#thumbnails)). `CanvasName`, in the board's header, shows the name, **Locked** on a locked canvas, and the canvas's `CanvasMenu` (**⋯**, opening to the right). **Rename…** there edits the name in place (Enter or leaving the box saves, Escape cancels). The header has no separate **Share** button.

## Board state

| State | Meaning |
|---|---|
| `selectedId` | The thread open in the panel. Shown as the panel's thread view, and its pin is highlighted |
| `draft` | The new comment box: world point, item under it, and zoom at the time of the click |
| `filter` | `open`, `resolved` or `all`. Applies to the list and to which pins are shown |
| `showComments` | Panel visible. Defaults to open on screens at least 768 px wide (`wide`, from `useMediaQuery(WIDE)`). Narrower, the panel covers the canvas: see [Phones and touch screens](#phones-and-touch-screens) |
| `view` | `panel` or `pinned`: where the open thread is shown. Saved in `localStorage` (`canvas-comments:view`). Pinned applies only on screens at least 768 px wide (`wide`), and only to threads with an anchor; then `popover` is the open thread. In Pinned view the side panel isn't rendered: a floating `section` at the top right of the canvas holds the title and `FilterTabs`, and `listOpen` unrolls `CommentsPanel` (with `headerless`) under it. Selecting a thread with a pin rolls it up; the list marks the open thread (`activeId`). The header's **Hide comments** button is hidden |
| `moving` | The thread being moved with **Move**, or null. The next click on the canvas places its pin (`moveThread()`, with the item and zoom there) instead of opening a new comment box; a fixed-width bar says so, with an × to cancel. Escape cancels first |
| `showHistory` | The **History** panel is open |
| `playback` | Comment playback, or null when stopped: the comment shown (`commentId`, `createdAt`), `playing`, `ended`, and `run`, a counter that restarts the countdown |

## Phones and touch screens

`media.ts` has `useMediaQuery()` (`useSyncExternalStore` on `matchMedia`) and the two queries the components share: `WIDE` (at least 768 px) and `TOUCH` (`(hover: none) and (pointer: coarse)`, a touch screen as the main input).

- **Comments panel:** narrower than `WIDE` it's absolutely placed over the canvas, at `z-30`, above the canvas's own controls (`z-10`). The header's **Hide comments** / **Comments (n)** button is hidden there (`max-md:hidden`); instead a **Comments n** button sits at the bottom right of the canvas while the panel is closed. `Board` passes `onClose` to `CommentsPanel`, which shows an × (`CloseButton`) in the list's header and the thread view's; Escape closes it too, after anything else Escape closes. **Show on canvas** closes it (`showOnCanvasAndClose`).
- **Header:** the `compact` variant (`@custom-variant` in `styles.css`: narrower than 640 px, or 500 px high or less, which is a phone in landscape) leaves out **Shortcuts**, the "n online" text (screen readers still get it), the person's own avatar and the theme's label, so the header is two rows in portrait and one in landscape.
- **Map:** shown by default only at least 640 px wide and 501 px high.
- **Page zoom:** `fixPageZoom()` adds `maximum-scale=1` to the viewport `<meta>` while a canvas page is open, and puts it back on leaving. The canvas zooms itself; without this, iOS Safari zooms the page into a focused text box under 16 px (a sticky note, the diagram editor), leaving the canvas's controls off screen. The dashboard can still be zoomed.
- **Wording:** "Click anywhere on the canvas" reads "Tap" on touch screens (CSS on the same media query, no re-render).
- **Input:** one finger pans, two pinch (see [Canvas internals](canvas.md#input)); tooltips and pin previews don't open on touch.

## Main interactions

| User does | What happens |
|---|---|
| Clicks the canvas with no box open | `draft` is set and the thread selection cleared. The box opens; the canvas moves only if needed to show all of it (`revealRect`) |
| Clicks the canvas with a box open | The box closes |
| Presses Enter in the box | `createThread()` sends `thread.create` with the anchor and the box closes. When the server has saved it, the promise resolves with the thread, which is selected (and, in Panel view, the panel opens). If it's refused, the error banner shows why |
| Clicks a pin | Panel view: selects the thread and opens the panel. Pinned view: opens the card, or closes it if it's already open. The canvas doesn't move, unless needed to show the card |
| Clicks the canvas with a thread card open | The card closes; the next click adds a comment |
| Clicks a thread in the list | Selects it, and `canvas.focus(x, y, zoom)` moves to its pin at the saved zoom |
| Selects **Show on canvas** | Same move as from the list |
| Drags a pin they may move | The pin follows; on release, `moveThread()` sends `thread.move` (see [Canvas internals](canvas.md#pins)). The thread doesn't open |
| Selects **Move** in a thread | `moving` is set; the next click on the canvas moves the thread there |
| Presses Escape (not typing) | Stops moving, or else closes the box, or else stops playback, or else deselects the thread |
| Selects **Play comments** | Playback starts at the oldest comment (see below) |
| Clicks a pin, a thread in the list, or the canvas during playback | Playback pauses |

## Comment playback

`playback.ts` holds the logic; `PlaybackBar.tsx` the controls.

- **Order:** `playbackSteps(threads)` flattens every non-deleted comment of the threads matching the list filter, sorted by `createdAt` (then `id`). It's recomputed whenever threads arrive, so live comments join in time order.
- **Position:** `positionOf(steps, state)` finds the current comment by id. If it has gone (deleted, or filtered out), it returns the first later comment with `exact: false`, so **Next** goes to it instead of skipping it.
- **Showing a step:** `showStep()` in `App.tsx` selects the thread, opens the panel, and calls `showOnCanvas()` (the same `canvas.focus(x, y, zoom)` as the list) only when the thread is different from the one open. `ThreadCard` gets `highlightId`, which highlights that comment and scrolls it into view in the panel.
- **Timing:** the countdown ring is an SVG circle with a CSS animation (`playback-countdown` in `styles.css`) lasting `PLAYBACK_STEP_MS` (3000). Its `animationend` event moves to the next comment, so there is no JavaScript timer: the ring and the jump can't drift apart, and pausing is `animation-play-state: paused`. Each step changes `run`, which is the circle's `key`, so the animation restarts.
- **The end:** when the last countdown finishes, `ended` is set and the button becomes **Replay**.
- **Keys:** Space, ← and → are handled in the same window `keydown` listener as Escape, only while playback is showing and not while typing.

## `useRealtime`

`src/client/useRealtime.ts` owns the WebSocket. It returns the connection status, the sorted threads, who's online, the last error, `send()`, `notify()`, `createThread()` and `resolveThreads()`.

- `hello` names the canvas (`canvasId`), or none on the index. The canvas is fixed for the hook's life: each page has its own connection, and `Board` is keyed by the canvas id, so moving to another canvas closes the connection and opens a new one with fresh state (no open thread, draft or playback carried over).
- `canvas` is set by `snapshot` and kept up to date by `canvas.upsert` (renames). `canvases` is the index's list, replaced by each `canvases` message. `notFound` is set by an `error` with `code: "canvas-not-found"`, which shows no banner.
- `moveThread(threadId, anchor)` and `getHistory()` are requests too, answered by `thread.upsert` and `history`. `historyAdded` collects the `history.add` entries received on this connection (the latest 500), for `HistoryPanel`. `getPerson(name)` sends `person.get` and resolves with `{ online, entries }`, for `PersonPanel`.
- `createCanvas(name, template)` works like `createThread`: a request answered by `canvas.upsert`. `CanvasIndex` navigates to the new canvas once it resolves. The New canvas form has no name field: it always sends "Untitled" (`NEW_CANVAS_NAME`), and the owner renames it on the canvas. `renameCanvas(canvasId, name)`, `lockCanvas(canvasId, locked)` and `deleteCanvas(canvasId)` are plain `send`s. `deletedBy` is set by `canvas.remove`; `Board` then shows "Canvas deleted". The owner's own delete goes straight to the list.
- **Read-only:** `Board` works out `readOnly` (locked, and you're not the owner). It passes `disabled` to the panel, cards and pins, `canComment={false}` to `InfiniteCanvas` (no C key or crosshair), hides the toolbar, and `lockedBy` (the owner) to `ThreadCard`, which shows a note instead of the comment box. The server enforces the lock; this only keeps the UI from offering what would be refused.
- Threads are kept in a `Map` keyed by id. `snapshot` replaces it, `thread.upsert` replaces one entry, and `thread.remove` deletes one and records who deleted it in `removedBy` (thread id → name), which the comments list uses to tell your deletions from other people's.
- `send()` returns `false`, and shows "Not connected. Reconnecting…", if the socket isn't open. Callers use the return value to keep the user's text when sending fails.
- **Connection:** `status` is `open` only once the page's state has arrived after `hello` (`snapshot`, `canvases`, or "canvas not found"); `connecting` while opening, `closed` while waiting to retry, and `offline` while `useOnline()` says the browser has no network. `disconnectedAt` is when the connection was lost, while it still is; `resynced` (`{ at, lostFor }`) when the page last caught up after a loss; `needsReload` when three connections in a row opened but never got the state; `reconnect()` tries at once. Pings, wake-ups and backoff are in `connection.ts`; see [Keeping connections healthy](realtime-protocol.md#keeping-connections-healthy).
- `createThread(body, anchor)` sends `thread.create` with a `requestId` and returns a promise of the saved thread, or `null` if not connected. `resolveThreads(threadIds)` does the same with `threads.resolve`, in batches of `LIMITS.batchMax`, and returns a promise of the threads the server changed. Both go through `request()`. Waiting requests are in a ref, by id, and are rejected when the connection closes. See [Request ids](realtime-protocol.md#request-ids).
- `threads.upsert` replaces all its threads in one state update, so resolving 100 threads re-renders once.
- `request(msg)` sends any change with a request id and resolves with the server's answer (see [Request ids](realtime-protocol.md#request-ids)). `now()` returns the threads and canvas as the latest message left them: a ref updated in the message handler, before React re-renders, so [undo](#undo-and-redo) can work out each step against the very latest state.
- `widgets` is the canvas's widgets, set by `snapshot` and kept up to date by `widget.upsert` and `widget.remove`. `feeds` is a `FeedStore` (`feeds.ts`), outside React state: `feed.snapshot` replaces a feed, `feed.batch` adds to it, and a new canvas `snapshot` clears it. See [Live data](live-data.md#on-the-client).
- `cursors` is a `CursorStore` filled by the `cursors`, `cursor` and `cursors.move` messages (`moveAll()` applies a batch as one change, so 50 robots re-render the cursor layer once per tick); `moveCursor(at)` shares your pointer through that connection's `cursorSender()`. See [Cursors](realtime-protocol.md#cursors).

## Undo and redo

Each person can undo and redo their own changes on a canvas, after [Figma's multiplayer undo](https://www.figma.com/blog/how-figmas-multiplayer-technology-works/). The rules are pure functions in `src/client/undo.ts` (tested in `undo.test.ts`); `useUndo()` in `useUndo.ts` keeps the lists for one canvas page; `UndoButtons.tsx` has the buttons and the notice.

- **Your own changes only:** `Board` sends its changes through `useUndo()` instead of `useRealtime` (`changes.send`, `changes.createThread`, `moveThread`, `resolveThreads`, `renameCanvas`, `lockCanvas`, `createNote`, `updateNote`, `deleteNote`, `createDiagram`, `updateDiagram`, `deleteDiagram`, `createWidget`, `updateWidget`, `deleteWidget`). Undoable changes go as requests: once the server has made one, `undoFor()` (or `addedStep()` for a new thread or reply, which needs the new comment's id from the answer) puts the step that undoes it on the undo list, and the redo list is cleared. A refused change adds nothing.
- **A step says what something should become:** delete or restore a comment, set a comment's text, set a like, set threads resolved or open, set a pin's anchor, set the canvas's name or lock, set some of a note's fields (`note`), delete or restore a note (`noteDelete`, `noteRestore`), the same for diagrams (`diagram`, `diagramDelete`, `diagramRestore`) and widgets (`widget`, `widgetDelete`, `widgetRestore`; a widget's `feedId`, `view` and `key` always together), with `x` with `y` and `w` with `h` sent together. `messageFor()` turns a step into the message for the canvas as it is **now**; "unchanged" when someone else already made it so (the step is dropped, with a notice). A step about a thread that has gone is still sent, so the server's error says why.
- **The reverse is worked out at the time:** undoing a step puts `inverse(step, now)` on the redo list, taken from the state just before applying it, and redoing does the same the other way. So undoing a lot and redoing back to the present leaves the canvas as it was, keeping changes others made in between (Figma's rule).
- **Deletes:** undoing a delete sends `comment.restore`; the server keeps deleted comments for a day (see [Data model](data-model.md#deleted-comments)). Undoing a new thread or reply deletes your comment, so a thread with others' replies keeps them, with yours as a placeholder.
- **Typing in a note is one step:** `NoteEditor` saves the text as you type (0.7 s after the last key, and when you leave the note), each save with the editing session as `merge` key. `pushEntry()` drops an entry whose key matches the last one, so the first (back to the text before) covers them all. A note you add opens for writing with the same key as its creation, so undoing a new note you wrote in removes it with its text, and redo brings both back.
- **A diagram editing session is one step**, the same way: every save from one opening of the editor has its session as `merge` key.
- **One at a time:** undo and redo run in a promise queue, each waiting for the server's answer, and read `rt.now()`, so pressing ⌘Z quickly works through the list in order. A failed step is dropped; the error banner says why.
- **Lists:** up to `LIMITS.undoMax` (100) steps each way, in a ref, for the page's life: reloading or moving to another canvas starts empty. Labels ("reply", "resolve all") come from what you did, for the buttons' names and the notice.
- **Tool keys:** `onToolKey` in `App` listens in the capture phase, before `InfiniteCanvas`: V, N (again: a note in the centre), D (again: a diagram in the centre), C (sets the tool, then lets the canvas add a comment in the centre), 1–6 (a note colour, only with the note tool or a note selected; otherwise 1 still fits), Delete/Backspace, Enter and Escape for the selected note or diagram. Only one of a note and a diagram is selected at a time. It calls `preventDefault()` on keys it uses, and the canvas's listener and `App`'s Escape handling skip those. The tool is kept in a ref as well as state, so C can change it and the canvas's click in the same key press uses the new one.
- **Keys:** `App`'s key listener handles ⌘Z / Ctrl+Z (undo) and ⇧⌘Z / Ctrl+Shift+Z / Ctrl+Y (redo), except in text boxes, where the browser undoes typing.
- **Not undoable:** creating or deleting a canvas, and thumbnails.

## Components

| Component | Notes |
|---|---|
| `Composer` | Text box for new comments, replies and edits. The "Enter to send · Shift + Enter for a new line" hint is the field's helper text, linked with `aria-describedby`. Enter submits, Shift+Enter adds a new line, Escape cancels; Enter is ignored while an IME is composing. On touch screens (`useMediaQuery(TOUCH)`) on-screen keyboards have no Shift + Enter, so Enter adds a line (`enterKeyHint="enter"`), the hint is left out, and a **Send** (or **Save**) submit button is shown, with **Cancel** whenever `onCancel` is set, since there's no Escape key either. `initialValue` for edits; `action` changes the hint ("send" or "save"). A **Cancel** button shows when `onCancel` is set, except with `cancelButton={false}` (the new comment box, which Escape closes; a click elsewhere on the canvas moves it, keeping its text). Text is 14 px with a fine pointer (mouse, trackpad) and 16 px on touch screens, because iOS Safari zooms the page into text boxes under 16 px. Auto-focus uses `preventScroll` (see [Canvas internals](canvas.md#input)) |
| `ThreadCard` | Builds a parent → children map from the flat comment list and renders it recursively. Indents 20 px per level for the first 4 levels, less after that. Edit and Delete appear only on your own comments. `highlightId` highlights one comment for playback. Resolve, reopen and move events (`EventView`) go between the top-level comments by time, using `timeline()` |
| `TypingIndicator`, `TypingDots` (`typing.tsx`) | "Ann is typing…" with pulsing dots, and `useTypingSignal()`, which throttles the `typing` messages. See [Realtime protocol](realtime-protocol.md#typing-indicators) |
| `ThreadPopover` (`CommentsPanel.tsx`) | The open thread as a card beside its pin, passed to `InfiniteCanvas` as `anchored`. It renders `ThreadView` with `variant="card"`: a close button instead of the back link, and `ThreadCard` with `plain` (no border of its own). `data-thread-card` lets Escape in its empty comment box close it |
| `FilterTabs` (`CommentsPanel.tsx`) | Open / Resolved / All tabs with counts. Used by the list header and by the rolled-up panel |
| `ResolveAll` (`CommentsPanel.tsx`) | **Resolve all (N)** beside the list hint, shown while threads are open, whatever the filter. Asks with `ConfirmDialog` (`danger={false}`), calls `onResolveAll` (`resolveThreads` from `App`) with every open thread's id, shows "Resolving…", then "Resolved N threads." in a `status` region. A refusal shows in the error banner |
| `UndoButtons`, `UndoNoticeBar` (`UndoButtons.tsx`) | Undo and redo at the top left of the canvas, named after the next step ("Undo reply") with the keys in the title; disabled when there's nothing to undo or redo, offline, or read-only. The notice ("Undid “reply”.") shows for 4 s in a `status` region that's always rendered, so screen readers announce each one. See [Undo and redo](#undo-and-redo) |
| `ConfirmDialog` | Modal confirmation on the native `<dialog>` (`showModal()`), so the browser traps focus, dims the page and handles Escape. Cancel is focused first. It stops `keydown` from reaching the window listeners (Escape closing the thread, canvas and playback keys). A click on the backdrop cancels. `danger` (default true) makes the confirm button red. Used for deleting a comment and for **Resolve all**; `deleteOutcome()` in `ThreadCard.tsx` words what will happen, mirroring `deleteComment()` in `threads.ts` |
| `ConnectionBanner` (`App` and `CanvasIndex`) | Says when the connection has been lost for 3 s or more: "You're offline (since 14:05). You can keep reading and writing; sending works again when you're back online.", or "Can't reach the server (since 14:05). Trying again…" with **Try now**; then "You're back online. Everything is up to date." for 4 s. Shorter drops, such as a deploy's restart, show nothing. When `needsReload`, says the page can't get back in sync, with **Reload** (an `alert`). Fixed below the top bar in an always-rendered region, so it moves nothing and is announced. Its timers change state only from callbacks, not during the effect |
| `UpdateNotice` (`main.tsx`, beside `App`) | "A new version of Canvas Comments is available", with **Reload** and an × (tooltip "Later"), when `useUpdateAvailable()` (`appVersion.ts`) says so. `useRealtime` passes every `version` message to `appVersion.note()`: the first is the page's own, and a different one later (the server restarted with another build, so every page reconnects at once) shows the notice. The × hides it until the page reloads. The same message carries the server's release, which `appVersion` keeps while the version is the page's own; `useRelease()` gives it to `ReleaseLine` at the foot of the dashboard (**Canvas Comments v1.16.0**, linking to the release notes; the commit until the release exists; "development build" locally). Fixed above the bottom controls in an always-rendered `status` region, so it moves nothing and is announced. Nothing reloads by itself: a reload would lose unsent text |
| `HistoryPanel` | **History** in the header: the canvas's history in a native `<dialog>` on the right. Each time it opens it fetches `getHistory()` (`history.get`), then adds `historyAdded`, the `history.add` entries `useRealtime` has received, deduplicated by id. Grouped by day, with a note where recorded history ends and rebuilt entries begin. A thread's quoted words are a button while the thread exists: it closes the panel, switches the filter to **All** if needed, and selects the thread |
| `PersonPanel` | A person's activity, in a `<dialog>` on the right like `HistoryPanel`, whose `HistoryItem` it reuses. Opened by `PersonButton`, which renders a name (or an avatar) as a button when a `PersonContext` provider is above it (`Board` and `CanvasIndex`; elsewhere it's plain text). The button stops the click, so a name inside a dashboard card or a thread opens only the panel, and sits above the card's stretched link (`relative z-[1]`). On a canvas it gets `here` (the canvas, `historyAdded` filtered to the person, the thread ids and a handler that opens a thread); on the dashboard `here` is null and each entry names its canvas as a link. Fetches each time it opens or shows someone else; the answer is kept with its name, so a different name shows **Loading…** without setting state in the effect |
| `ShareDialog`, `shareCanvas()` (`Share.tsx`) | See [Pages and addresses](#pages-and-addresses) |
| `ShortcutsDialog` | The keyboard shortcuts in a modal on the native `<dialog>`, opened by **Shortcuts** in the header or the `?` key (handled in `App`'s key listener). The list is `GROUPS` in the file: keep it in step with `user-guide/shortcuts.md` and the key handlers in `App.tsx`, `InfiniteCanvas.tsx` and `Composer.tsx`. Like `ConfirmDialog`, it stops `keydown` from reaching the window listeners |
| `PlaybackBar` | Previous, play/pause with the countdown ring, next, the author and position, and stop. The author, visually hidden comment text and position are in an `aria-live` region. It takes the toolbar's place at the bottom centre while playing; **Play comments** (`PlayButton` in `CommentsPanel.tsx`) is beside the filter tabs in the list's header and the rolled-up panel, always shown (disabled with nothing to play) so the header doesn't shift |
| `CanvasToolbar` | The canvas's tools: **Select** (V), **Sticky note** (N), **Diagram** (D), **Widget** (W), **Comment** (C), the six note colours (with a diagram selected, **Edit diagram** and **Download .mmd** in the same fixed width; with a widget selected, or the widget tool chosen, a feed menu: the selected widget's feed or new widgets') (a `radiogroup`: the selected note's colour, or new notes' when none is selected) and **Delete note** (**Delete diagram**, **Delete widget**). Always the same width, so selecting a note moves nothing. **Sticky note** and **Comment** can be dragged onto the canvas: the button captures the pointer, a preview (`pointer-events: none`) follows it, and the drop calls `onPlace` with the client point; `placeFromToolbar` in `App` accepts it only if `elementFromPoint()` is inside the canvas region (not the panel, a card, the map or the controls), and turns it into a world point with the handle's `pointAt()`. The click that ends a drag is ignored. From the keyboard (a click with `detail === 0`), they add a note or open the new comment box in the centre of the view: this replaced the **+** button. At the bottom centre when the canvas is at least 57rem wide (a container query on `main`, to clear the zoom controls), otherwise at the top, where **Arrange** opens its menu downwards. Below 34rem (one row is 504 px) it wraps into two rows, the tools then the colours. Hidden while playing and on a read-only canvas |
| `DiagramsLayer`, `DiagramView` (`canvas/Diagrams.tsx`) | Mermaid diagrams, in the items layer before the notes. `DiagramView` is memoised and handles its pointer like `NoteView` (drag, select, comment, double-click to edit). `useDrawn()` draws the text with `drawDiagram()` (`canvas/mermaid.ts`) and keeps the last drawing until the new one is ready, so nothing jumps; `DrawnDiagram` shows it, a **Drawing…** placeholder (`data-loading`, which the thumbnail capture waits for) or Mermaid's error |
| `DiagramEditor` | The editor, a modal on the native `<dialog>`: the text on the left, the preview on the right (stacked on narrow windows). Keyed by the editing session. The text is saved 0.7 s after the last key and on closing, with the session as undo `merge` key, and with the frame's size for its drawing (`frameSize()`: the drawing plus 16 padding, scaled to fit 1,600); text that doesn't draw keeps the old size. The preview redraws 0.25 s after the last key. **Download .mmd** saves the text as a file named by its title. **Start from a sample…** (`SamplePicker`) is a menu, not a `<select>` (options can't hold pictures): a grid of the samples in `samples/mermaid/` except the invalid one, each with its thumbnail from `public/samples/mermaid/` (`npm run sample-previews`). The samples come through `import.meta.glob` with `?raw`, so each is its own small chunk, fetched when chosen; choosing one replaces the text as an edit (one undo step with the session). Opening it focuses the first sample; Escape closes it (and is stopped there, so the editor stays open), as does a press outside. A copy button (`CopyButton`, `navigator.clipboard.writeText()`) sits at the text panel's top right, shown while the panel is hovered or has the focus (`group-hover`, `group-focus-within`), and shows a tick for 1.5 s after copying, announced through an `aria-live` region. The dialog also closes on its `close` event, since Chrome can close a modal on a second Escape without a `cancel` event |
| `WidgetsLayer`, `WidgetFrame` (`canvas/Widgets.tsx`) | Live data widgets, in the items layer before the diagrams. `WidgetFrame` is memoised; a drag on it moves the widget, the corner handle resizes it when selected. Its header names the feed and, when you can edit, has **Show as** (the views that fit the feed) and **Which one** (a key, or **All** for charts), and shows **Live**, **Waiting** or **Paused**. The map and chart draw on a `<canvas>` with `widgetDraw.ts` once per animation frame (`useDrawing()`), and register a thumbnail snapshot. See [Live data](live-data.md#on-the-client) |
| `NotesLayer`, `NoteView`, `NoteEditor` (`canvas/Notes.tsx`) | Sticky notes, in the canvas's items layer (so thumbnails show them). `NoteView` is memoised; it handles its own pointer (`data-no-pan`): a drag moves the note (shown at the pointer, then held there until the server answers), a click selects it, or comments on it with the comment tool, and a double-click edits. It reads world coordinates from `WorldContext` (`canvas/world.ts`), which `InfiniteCanvas` fills from its camera ref. `NoteEditor` is keyed by the editing session and keeps the text in its own state while editing. Text shrinks as it grows (`fontSize()`) so 400 characters fit |
| `CommentsPanel` | `ListView` (filter tabs with counts, summaries) or `ThreadView` (back link, **Move** for those who may move it, Resolve/Reopen, status, **Show on canvas**, `ThreadCard`), keyed by thread id (see [Layout shift](#layout-shift)) |
| `CommentPins` | Pins and the new comment box, in world space. Open pins use the thread starter's avatar colour and initials |
| `RemoteCursors` | Other people's mouse pointers with their names, in their avatar colours. See [Canvas internals](canvas.md#other-peoples-cursors) |
| `Avatar` (`avatar.tsx`) | Coloured circle with initials. Colour from `AvatarContext` (or `fallbackColor`), letters in white or dark grey, whichever has more WCAG contrast (`textColorFor`) |
| `UsernameGate` | Sign-in links (when set up), name, avatar colour (12 presets, each at least 4.5:1 contrast, plus a custom colour picker), and a live preview |

## Re-rendering

Fast-changing state stays out of React, and components re-render only when their own data changes.

- **Camera and drag:** in refs and written straight to the DOM by `InfiniteCanvas`. See [Canvas internals](canvas.md#rendering).
- **Comment text:** in each `Composer`'s own state. A keystroke re-renders that box only.
- **Live data:** feed batches arrive up to four times a second per feed, so they don't touch React state either: `useRealtime` puts them in a `FeedStore` (`feeds.ts`), and each widget's view subscribes to its own feed. Map and chart draw on their canvas outside React; tables and numbers re-render only their own view.
- **Other people's cursors:** up to 20 messages a second per person, so they never touch React state in `useRealtime`. They go into a `CursorStore` (`cursors.ts`), which only `RemoteCursors` subscribes to (`useSyncExternalStore`), so a cursor moving re-renders that layer and its `CursorAt` entries, not `Board`, the pins or the panel. `onCursor={rt.moveCursor}` is a stable callback.
- **Your own typing:** the server sends the typing list to everyone, including whoever is typing. `othersTyping()` (`typingState.ts`) drops your own name in `useRealtime` and keeps the previous state when nothing else changed, so starting and stopping typing doesn't re-render the board. Unchanged threads keep their typing array, and threads without typing share `NOT_TYPING`.
- **Memoised components:** `PinAt` (one pin), `ThreadSummary` (one list entry), `ThreadCard` and `CommentView` (`memo`), and `ItemsLayer` (the canvas items). Their props are kept stable for it:
  - A `thread.upsert` replaces one thread in `useRealtime`'s map; the others keep their objects.
  - Callbacks passed to them are stable: `selectPin` and `selectFromList` in `App` use `useCallback`, reading the latest threads from a ref instead of depending on them. They take the thread id, so each item calls `onSelect(thread.id)` itself rather than getting its own closure.
  - `ThreadCard` builds its context for `CommentView` with `useMemo`, without the typing list.

**Measuring:** `npm run profile:renders` (after `npm run build`) builds an unminified client, seeds 100 threads with `npm run seed`, and counts component renders through React's DevTools hook in Chrome, with a second user making changes. Same data, before and after this work (83 pins shown):

| Interaction | Before | After |
|---|---|---|
| Pan: 60-step drag | `InfiniteCanvas` 2 (cursor) | **nothing** |
| Zoom: 30 Ctrl + wheel steps | `InfiniteCanvas` 3, `ItemsLayer` 1, `Model3D` 2 | the same: once when the zoom settles, to redraw the 3D models sharply |
| Type a reply: 40 keys, then stop | `Board` 2, `Pin` 166, `CommentView` 26, `Composer` 43 | **`Composer` 41** only |
| Type a new comment: 40 keys | `Composer` 40 | `Composer` 40 |
| Someone else likes a comment | `Board` 1, `Pin` 83, `CommentView` 13 | `Board` 1, **`Pin` 1** |
| Someone else types, then stops | `Board` 2, `Pin` 166, `CommentView` 26 | `Board` 2, **`Pin` 2** |

Sticky notes changed none of these counts (`NoteView` is memoised, and the notes' handlers are stable).

`Board`, `InfiniteCanvas` and the panel still re-render for another user's change, but they are thin: the work is in the pins and comments, which now skip. To see why something re-rendered, use the React DevTools Profiler with "Record why each component rendered" in a development build (`npm run dev`).

## Layout shift

Content that changes without a click or key press, such as playback moving on or another user typing, must not move what is already on screen. Chrome counts that movement as Cumulative Layout Shift (CLS), and DevTools keeps counting for the whole visit, not only during loading. New elements and `transform` changes don't count, so the canvas camera and pins are never a problem.

- **Playback in the panel:** `CommentsPanel` keys `ThreadView` by thread id. Moving to another thread replaces the view, rather than moving its composer and buttons to new heights.
- **Playback bar:** the author and position area has a fixed width. The bar is centred, so a width that followed the text would move every button at each step.
- **Someone typing:** in a list entry (`ThreadSummary`), "is typing…" replaces the replies line instead of adding a line. In `ThreadCard`, `TypingIndicator` keeps its height (`min-h-4`) when empty.
- **Someone else's new, reopened or resolved thread:** the list is newest first, so a new thread would push every entry down, a thread reopened under **Open** (or resolved under **Resolved**) would appear in the middle, and one resolved under **Open** (or reopened under **Resolved**), or deleted, would vanish and pull the entries below it up. `useNewArrivals()` (`newArrivals.ts`) keeps the last version of each thread the list showed (`Known`: id → thread, so a deleted one can still be drawn): everything there when it appeared, or the first threads to arrive (the snapshot). `pendingChanges()` returns the threads whose place in the filtered list changed since then, unless I made the change (I started it, `resolvedBy` is me, the last `reopened` event is mine, or `removedBy` names me): each a `Pending` with what happened (`change`: new, reopened, resolved, deleted), whether it's `leaving`, and the version to show. A thread known but gone is deleted; if it isn't known who deleted it (removed while offline), it's held too. `syncKnown()` takes the current version of every other thread and forgets deleted ones, so known always says what the list shows; it returns the same map when nothing changed. Both are set during render rather than in an effect. `ListView` leaves joining threads out, keeps leaving ones in place (`ThreadSummary` with `leaving`, at 60% opacity), puts deleted ones back in date order (`ThreadSummary` with `deleted`: a **Deleted** label, and disabled, since there's nothing to open), and shows `waitingLabel()`: "↑ N new comments", "1 reopened thread", "1 new comment · 1 resolved", "1 deleted thread" (the arrow only when all are new). Selecting it applies them all; focus goes to the newest joining thread, or else to the entry after the first one that left. The button is in a sticky, zero-height row (`h-0 -mb-3`, cancelling the list's gap) over the entries, so it appearing moves nothing. Selecting it calls `reveal()` inside `flushSync`, then focuses and scrolls to the newest entry. Your own threads are never held; pins aren't held either, since they're placed with transforms.

Measured in Chrome on a production build, 1440 × 900, Panel view, with 104 threads, before → after:

| Scenario | Before | After |
|---|---|---|
| Load | 0.001 | 0.001 |
| Playback, 20 s | 0.089 | 0.000 |
| Someone types in a listed thread | grows the entry | 0.000 |
| Someone adds a thread (held behind "N new comments") | 0.013 | 0.000 |
| Zoom and scroll with the wheel | 0.000 | 0.000 |

To find a shift, open the DevTools **Performance** panel. Its live CLS value lists the shifted elements in **Layout shifts**.

## Accessibility

- **Labels.** Every text box has an accessible name: `Composer` takes `label` (default: its placeholder without the "…"), and its hint is linked with `aria-describedby`. The username field is `required` and described by the hints around it. Icon-only buttons have `aria-label`; their glyphs are `aria-hidden`.
- **State.** Toggle buttons use `aria-pressed` (like, the filter buttons, the Panel/Pinned switch, the selected pin); buttons that open something use `aria-expanded` (reply, edit, the comments panel). The filters are a `group` of pressed buttons, not tabs, because they filter one list.
- **Focus.** `ThreadView` is a focusable, named `group` ("Thread by Ann, resolved") and takes focus when a thread opens (`focusOnOpen`, off during playback so the playback controls keep it). Closing a thread calls `restoreFocus()`, which returns focus to its list entry (`data-thread-entry`) or pin (`data-pin`), but only if focus was lost to the page. Starting playback moves focus to the bar's play/pause button, because the **Play comments** button that had it is removed.
- **Announcements.** The connection status is a `status` region; the playback bar's live region reads each comment's author and text; the avatar colour picker announces the colour chosen. The online count includes the names in visually hidden text.
- **Canvas.** See [Canvas internals](canvas.md#input) for the region role and the `c` key.
- **Closing.** Every panel, dialog and open thread closes with `CloseButton` (`src/client/CloseButton.tsx`): an × at the top right, named for what it closes ("Close history"), with a "Close · Esc" tooltip (`tip` changes the word: "Cancel moving", "Later"). Escape closes them too. The same × closes the New canvas form, the name screen (when changing your name), the bar shown while moving a thread, and the update notice. There are no **Close**, **Done** or close-only **Cancel** buttons. Two keep **Cancel**: confirmations (**Delete** or **Cancel**), and the reply and edit boxes in a thread, where it sits beside **Send** or **Save**.
- **Tooltips.** `Tooltip` (`src/client/Tooltip.tsx`) wraps one control and shows its name, shortcut keys (as `<kbd>`) and an optional hint: after the mouse rests on it for 400 ms, or at once when it gets keyboard focus (`:focus-visible`); never on touch. Escape, a press or leaving hides it. It's rendered in `document.body` with fixed positioning, so containers with `overflow: hidden` (the canvas controls) don't clip it, and kept inside the window. Inside an open modal `<dialog>` it's rendered in the dialog instead, since a modal sits in the browser's top layer, above everything in `body`. It's `aria-hidden`: screen readers read the control's own `aria-label`, so give the control the same words. Use it instead of `title` on controls: the canvas toolbar, the canvas controls, **Undo** and **Redo**, **Play comments**, every item in the top bar of the canvas page and the dashboard, and `PersonButton` (a person's name or avatar: "Ann · Show their activity"). `Avatar` takes `titled={false}` where a formatted tooltip or the name beside it already says who it is.

## Mouse cursors

The cursor shows what a click or drag will do:

| Where | Cursor |
|---|---|
| Canvas, **Select** tool | `grab` |
| Canvas, **Comment** or **Sticky note** tool, or choosing where to move a thread | `crosshair` (`crosshair` prop of `InfiniteCanvas`) |
| A note | `grab`; `crosshair` with the **Comment** tool; `default` while it's being written in or on a read-only canvas |
| Pins, the map, buttons | `pointer` |
| Panning, dragging a note, a pin or on the map | `grabbing` |
| Dragging a tool from the toolbar | `grabbing` over the canvas, `no-drop` elsewhere (`overCanvas()` in `CanvasToolbar.tsx`, the same test the drop uses) |

During a drag the cursor is set for the whole page with `useDragCursor()` (`src/client/dragCursor.ts`): it sets `data-drag-cursor` on `<html>`, and a rule in `styles.css` makes every element inherit it. So the cursor stays the same when the pointer leaves the element the drag started on, and doesn't change over buttons or text on the way. The hook clears it if its component unmounts mid-drag (a note deleted by someone else while you drag it).

## Styling

- **Tailwind CSS v4**, through the `@tailwindcss/vite` plugin.
- **Colour tokens** live in `src/client/styles.css`. CSS variables (`--bg`, `--card`, `--text`, `--muted`, `--border`, `--accent`, `--danger`, `--like`, `--up` and `--down` for a widget's rises and falls) are mapped to Tailwind colours with `@theme inline`, so classes like `bg-card` and `text-muted` work. Dark mode changes only the variables: `:root[data-theme="dark"]` holds the dark values, and Tailwind's `dark:` variant follows the same attribute (`@custom-variant dark`). `theme.tsx` keeps the choice (`ThemeButton` in both headers: System, Light or Dark, one click to the next) in `localStorage` (`canvas-comments:theme`; none for System), follows the browser's setting while it's System, and sets `data-theme` on `<html>`. A small script in `index.html` sets it before the first paint, so a saved dark theme doesn't flash light on load; keep it in step with `theme.tsx`. Code that reads the colours (the minimap) listens with `subscribeTheme()`.
- **Repeated class lists**, for buttons, link buttons and fields, are in `src/client/ui.ts`.
