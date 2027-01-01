# Decisions

The main product and technical choices behind Canvas Comments, why we made them, and when to revisit them. The [README](README.md) covers how to run and deploy the app; this file covers the reasons behind it.

Each entry says what we chose, why, what it costs, and what would make us change it.

## Product

### 1. Threads first, then pinned to the canvas

**Decision:** We built comment threads as a plain list first, then added the canvas (decision 14) and pinned threads to it (decision 15). Every thread has had an `anchor` field from the start, so pinning needed no change to how threads are stored. Since decision 24, every thread must have one.

**Why:** The hard parts of comments are realtime sync, nesting and deletion, and none of them depend on the canvas. Having the anchor in the data model from the start means the canvas can use it without migrating existing data.

**Cost:** Threads created before pinning had no position. They were shown as "Not on the canvas" until decision 24 gave them one.

### 2. Usernames without accounts

**Decision:** You pick any username, and it is saved in your browser. There are no passwords, and anyone can use any name.

**Why:** It is the quickest way to get several people commenting in a demo.

**Cost:** "Only the author can delete" is not a security rule, because anyone can type the same username. The README lists this under Limitations.

**Revisit when:** The app is used beyond demos. Real sign-in is the first thing to add.

### 3. Comments nest without limit

**Decision:** You can reply to any comment, so threads can nest as deep as people reply. After 4 levels, each further level adds less indent, so deep threads take up less width on narrow screens.

**Why:** Replies to a specific comment were a requirement. Limiting the indent rather than the depth avoids awkward rules about where a reply is allowed.

### 4. Deleted comments with replies become placeholders

**Decision:** Deleting a comment that has replies replaces it with a "Comment deleted" placeholder, so the replies keep their context. A comment without replies is removed completely, along with any placeholders that no longer have replies. When a thread's last comment goes, the thread goes too.

**Why:** Removing a parent would leave its replies without context. Keeping every deleted comment would fill threads with placeholders. This rule gives neither.

**Cost:** A deleted comment's text and likes are discarded, so deletion can't be undone.

### 5. Enter sends a comment

**Decision:** Pressing Enter in a comment box sends it, and Shift + Enter adds a new line. There is no send button. Enter is ignored while an input method (for example, for Japanese or Chinese) is still composing text.

**Why:** Comments are short, so sending with one key is faster than reaching for a button. This matches common chat apps.

**Cost:** On a phone's on-screen keyboard there is usually no Shift + Return, so comments sent from a phone are a single paragraph.

### 6. Likes are a list of usernames

**Decision:** Each comment stores the usernames that liked it, and liking again removes your like. Hovering over the like count shows who liked it.

**Why:** Storing names makes the toggle and the "who liked this" list straightforward. A plain count can't do either.

## Technical

### 7. One service for client, API and realtime

**Decision:** A single Node process serves the built React app, the `/ws` WebSocket connection and a small read-only API (`/api/threads`, `/healthz`).

**Why:** There is one thing to deploy and no cross-origin setup. In development, Vite forwards `/ws` and `/api` to the server, so the code is the same in both.

### 8. WebSockets, with the server as the only source of truth

**Decision:** All changes are sent over the WebSocket connection. After any change, the server sends every connected client the whole updated thread (`thread.upsert`) rather than just what changed. The client doesn't show a change until the server confirms it, and it disables posting while disconnected.

**Why:** Sending whole threads makes it impossible for clients to drift out of sync. Waiting for the server avoids having to undo changes it rejects. With threads of demo size, the extra data sent is negligible.

**Cost:** Each action takes one round trip before it appears. Very large threads would send more data than necessary.

**Revisit when:** Threads grow large, or the delay becomes noticeable. At that point, send only the changes and show them before the server confirms.

**Supporting details:**
- The server checks and cleans all input: length limits and control characters.
- Errors go only to the client that caused them.
- The server pings each connection every 30 seconds and drops any that stop answering.
- The client reconnects with an increasing delay, up to 10 seconds.

### 9. One JSON file per thread, all threads in memory

**Decision:** All threads are loaded into memory when the server starts. Each thread is saved to its own file, `<DATA_DIR>/threads/<id>.json`. A write goes to a temporary file first and is then renamed into place, and writes to the same thread are queued so they happen in order. On shutdown, the server waits for pending writes to finish.

**Why:** There is no database to run, the files are easy to read and fix by hand, and a crash can't leave a half-written file. One file per thread keeps each write small.

**Cost:** The app can only run as one instance, and all data has to fit in memory. Nothing in the files records a schema version.

**Revisit when:** The app needs more than one instance, search, or more data than fits in memory. Then move to a database. Postgres is the natural choice on Railway.

### 10. Railway, one instance, with a volume

**Decision:** The app is hosted on Railway as a single instance, with a volume mounted at `/data`. The server finds the volume automatically from `RAILWAY_VOLUME_MOUNT_PATH`. The build command, start command and health check are in the service's settings in Railway (in `railway.json` until December 2026, when Railway was about to stop reading it).

**Why:** It is cheap and quick to set up, and the volume keeps comments across deploys. A single instance is a requirement of decision 9.

**Cost:** Restarting the app briefly disconnects everyone, and clients reconnect on their own.

### 11. Railway deploys from GitHub after CI passes

**Decision:** GitHub Actions runs a typecheck and a build on every push and pull request (`.github/workflows/ci.yml`). Railway deploys `main` itself, using its GitHub connection with **Wait for CI** turned on.

**Why:** We first deployed from GitHub Actions with `railway up`. That needs a Railway project token, and our Railway account can't create one until it is verified. Railway's own GitHub deploys need no token stored in GitHub and give the same protection: a broken build is never deployed.

**Revisit when:** We need deploy steps that Railway can't run, such as preview environments controlled from Actions or extra steps after a deploy. Verify the account, create a project token and bring back a deploy job.

### 12. Tailwind CSS v4, with colours in CSS variables

**Decision:** The app is styled with Tailwind classes. Colours are defined as CSS variables (`--bg`, `--card`, `--accent` and so on), and Tailwind classes such as `bg-card` and `text-muted` refer to them. Dark mode swaps the variable values when the system is in dark mode, so components need no dark-mode classes. Repeated class lists for buttons and fields are kept in `src/client/ui.ts`.

**Why:** Styles sit next to the markup they apply to, and the colour palette is defined once. The move from hand-written CSS kept the existing look exactly.

**Revisit when:** The app gets a design system or a manual dark-mode switch. A manual switch would need Tailwind's class-based `dark:` mode instead of following the system setting.

### 13. TypeScript types shared by client and server

**Decision:** The message types and limits live in `src/shared/protocol.ts` and are used by both sides. The client and server have separate TypeScript configs (`tsconfig.json`, which Vite builds, and `tsconfig.server.json`, which builds to `dist/node`), both in strict mode.

**Why:** If a message type changes, both sides fail to compile until they are updated, instead of failing while the app is running.

### 14. Infinite canvas without a canvas library

**Decision:** The canvas is built directly in React and the DOM. One layer holds all items and is moved and scaled with a single CSS transform. Pan and zoom update that transform directly, without re-rendering React. The 3D models use three.js, loaded separately so the rest of the app loads first.

**Why:**
- With a handful of items, DOM elements are fast enough. They also keep text, images and interactive components such as the checklist working normally, with no canvas library to learn.
- Updating the transform directly keeps panning smooth.
- The layer stays on the GPU, so moving it doesn't repaint anything. When the zoom stops changing, it is redrawn once so text stays sharp at high zoom, and the 3D models redraw at a matching resolution (see decision 20).
- Zoom stays fixed on the point under the pointer, or between two fingers when pinching. Trackpads, mouse wheels, touch and Safari's own pinch events are all handled.

**Cost:** Every item stays in the page even when off screen, and each 3D model uses its own WebGL context. Browsers allow only about 16 of those.

**Revisit when:** The canvas holds hundreds of items or many 3D models. Then render only the items in view, and draw all 3D models into one shared WebGL view.

### 15. Comments are pins on the canvas

**Decision:**
- **Adding:** a click on the canvas (a press that moves less than 4 pixels) opens a new comment box at that point. A drag still pans. A click while the box is open closes it, so clicking away never leaves a stray box.
- **Position:** each pin is saved in canvas coordinates, not screen coordinates, with the ID of the item under it, if any, and the commenter's zoom level.
- **Size:** pins stay the same size on screen at every zoom.
- **Viewing:** clicking a pin opens its thread in the side panel, without moving the canvas. Clicking a thread in the list, or **Show on canvas**, centres the pin at the zoom the commenter used when they placed it.
- **New comment box:** the canvas stays still, unless part of the box would be hidden; then it pans just enough to show it. The comments panel stays open. (It used to centre the box, which moved the canvas on every click.)

**Why:**
- Canvas coordinates keep pins on their spot however anyone pans or zooms.
- Recording the item lets pins follow items later, once items can move.
- Saving the zoom shows readers the level of detail the commenter was looking at. A comment on a small detail opens zoomed in, and a comment about the layout opens zoomed out. We save only the zoom, not the whole view, because screens differ in size: centring the pin at the commenter's zoom works on any screen. A pin click leaves the view alone, because the reader is already looking at it.
- Pins placed before zoom was saved have no zoom, so navigating to them keeps the current zoom.
- Pins of a fixed size stay readable and clickable at 10% zoom, and don't cover content at 6400%.
- Centring the box means it never opens under the panel or off the edge.

**Cost:** Pins don't move with items yet, because items can't move. The text box in the new comment box is focused without letting the browser scroll, and the canvas undoes any scrolling the browser does on its own. Otherwise the browser would shift the canvas to show the box and break the click positions.

### 16. Resolving is per thread, and anyone can do it

**Decision:**
- Threads, not single comments, are open or resolved. The server records who resolved a thread and when.
- Anyone can resolve or reopen a thread. Replying to a resolved thread doesn't reopen it.
- The list filters by Open, Resolved or All, and the canvas shows only the pins that match the filter, plus the open thread.

**Why:** This matches how design review tools work: a thread is a conversation about one spot, and resolving closes the conversation. There are no roles in this demo (decision 2), so limiting who can resolve would be meaningless.

**Revisit when:** Sign-in exists. Then consider limiting resolving to the thread's author or to editors.

### 17. Only the author can edit a comment

**Decision:** The author can change a comment's text. The server records when it was edited, and everyone sees "(edited)" next to the time. Editing uses the same box as replying: Enter saves and Escape cancels. The server keeps no history of earlier text.

**Why:** It is the smallest version that is still honest, because readers can see a comment changed.

**Cost:** As with deleting, anyone using the same username can edit (decision 2).

### 18. Documentation lives in the repo and ships with the app

**Decision:** The documentation is a Docusaurus site in `docs-site/`, with two sections: a user guide for people using the app, and technical docs for developers. The app's own server serves the built site at `/docs/`, so it deploys with every release. CI builds it, and broken links fail the build. `AGENTS.md` requires every behaviour change to update the docs in the same commit.

**Why:** Docs next to the code get reviewed and changed with it. Serving them from the app needs no second host or GitHub Pages, which a private repository would complicate. The build failing on broken links catches pages that drift apart.

**Cost:**
- Railway and CI also install the docs site's dependencies, which adds build time.
- The technical docs are public along with the app.

**Revisit when:** The repository or the technical docs need to be private. Then serve only the user guide publicly, or host the docs separately behind sign-in.

### 19. Avatars: a chosen colour per username, with initials

**Decision:** Users pick an avatar colour when choosing their username: 12 presets or any custom colour. The avatar shows 1 or 2 initials: the first letter of a single name, or the first letters of the first and last names. The server stores one colour per username in `avatars.json` and sends the full map to every client, so everyone sees the same colours. The letters are white or dark grey, whichever has more WCAG contrast with the background. Names without a chosen colour get a stable one from a hash of the name.

**Why:**
- Colour is the fastest visual cue for telling people apart, and initials confirm who it is.
- Storing the colour per name rather than per comment means a change applies everywhere, including to old comments and pins.
- Calculating the letter colour keeps custom colours readable.
- Every preset has at least 4.5:1 contrast.

**Cost:** Without accounts, two people using the same name share one colour, and the most recent choice wins. The map grows with every name ever used.

**Revisit when:** Sign-in exists. Then attach the avatar to the account, and consider uploaded pictures.

### 20. Canvas frames do the minimum, and a benchmark checks it

**Decision:** Each animation frame writes only the transforms that changed: the world and the dot grid when panning, plus the pins' `--zoom` when zooming. Input events are batched into one write per frame. The grid is its own layer, the world and every pin keep their GPU layers all the time, and they are redrawn only once the zoom settles. 3D models resize their drawing buffers in steps of √2. `npm run bench:canvas` measures the result in Chrome.

**Why:**
- The canvas already ran at 60 frames per second, but it repainted on every pan frame and redid most of its raster work on every zoom frame. Slower devices and more content would show that first.
- Measured with a 4× slower CPU: panning and animated navigation went from hundreds of repaints to none, and pinch-zoom raster time fell from 84 ms to 20 ms. Full results are in the technical docs (Canvas internals, Performance).
- The camera maths (`interpolate`) was already right; the cost was in the work each frame did, not the path.
- A repeatable benchmark makes future canvas changes comparable, instead of judged by feel.

**Cost:** Keeping layers on the GPU uses more video memory. That is fine with a few items and 40 pins, but not with thousands. The benchmark needs Google Chrome and measures only Chrome.

**Revisit when:** Pins number in the hundreds (then give them one shared layer), or the benchmark shows long frames.

### 21. Comment playback steps through comments, not threads

**Decision:** **Play comments** shows every comment in the list one at a time, oldest first, for 3 seconds each. When the next comment is in another thread, the canvas moves to that pin at its saved zoom. It follows the list filter, and pauses when the user picks something else to look at. The countdown ring's CSS animation drives the timing.

**Why:**
- Conversations happen across pins: a reply to an old thread can come after a new thread. Playing comment by comment, in time order, retells the discussion as it happened, which playing thread by thread wouldn't.
- Moving only when the thread changes keeps the view still while a thread's replies play, and reuses the saved zoom (decision 15's anchor), so each pin is seen as its author saw it.
- Using the list filter means "play the open comments" needs no extra setting.
- Advancing on the animation's end event keeps the ring and the jump in step, and pausing is one CSS property.

**Cost:** The step length is fixed at 3 seconds, whatever the comment's length. Playback is per viewer: it isn't shared with others watching at the same time.

**Revisit when:** Comments are often long (then scale the time with the text), or people want to present playback to others (then broadcast the position).

### 22. "Is typing" is a signal that expires, not stored data

**Decision:** While someone writes a reply, the client sends `typing` with the thread ID at most every 2 seconds, and `null` when they stop. The server keeps this in memory with a 5-second expiry per connection, clears it when the comment arrives or the connection closes, and broadcasts the full state only when it changes. Others see it in the thread, the list and on the pin.

**Why:**
- It only matters for a few seconds, so storing it would add writes for nothing.
- The expiry means a crashed tab or a lost connection can't leave "is typing" showing for ever, with no clean-up job.
- Clearing on `comment.add` on the server makes the indicator and the new comment change in the same moment, whatever order the client's messages arrive in.
- Sending the whole state (like `presence`) keeps clients simple and correct after reconnecting.
- Only the fact of typing is shared, never the text.

**Cost:** One small message every 2 seconds per typist, and a broadcast whenever someone starts or stops. Fine for a small team.

**Revisit when:** Many people use one board at once (then send typing only to people viewing that thread), or the app runs on more than one instance (then it needs a shared channel, like everything else realtime).

### 23. Threads can open beside their pin, as an option

**Decision:** A **Threads in: Panel / Pinned** switch. Pinned opens the thread in a card beside its pin, which follows the pin in screen space, and rolls the side panel up into a bar of filters over the canvas, with the list one click away. Panel is the default; the choice is saved per browser. Narrow screens always use the panel.

**Why:**
- In the panel, the conversation is away from what it's about. Beside the pin, both are in view.
- Some people prefer a fixed panel (long threads, small canvas area), so it's a choice, not a replacement. Panel stays the default so nothing changes for existing users.
- The card is in a screen-space layer, not in the world: text stays sharp at every zoom, it costs one transform per frame, and events on it don't pan or zoom the canvas.
- When it opens, the canvas pans only as much as needed, and adjusts a navigation already under way, so opening a thread from the list is one movement.
- With the conversation beside the pin, a full-height panel only takes canvas space. Rolled up, it keeps what is still needed: the filters (which also choose the pins shown) and, on demand, the list.

**Cost:** The card can cover nearby pins and items. It goes off screen with its pin rather than sticking to the edge. Two places render a thread (panel and card), sharing `ThreadView`.

**Revisit when:** Cards often cover what they discuss (then let them be dragged aside, with a line to the pin), or people want several threads open at once.

### 24. Every thread has a position

**Decision:** A thread must have an anchor: the server refuses `thread.create` without one. Threads saved before this are given a position when the server loads them, in a column just left of the canvas items at 100%, and the position is saved.

**Why:**
- Comments are about places on the canvas. A thread without a position has no context, and every view had to handle it as a special case (the list label, the pinned card, playback, navigation).
- Placing old threads keeps their comments, unlike deleting them, and needs no separate migration step: it happens once, on load, and is logged.

**Cost:** Old threads sit at an arbitrary spot, not where they were meant to be. With no other client creating threads, nothing else changes.

**Revisit when:** Comments can be made from somewhere other than the canvas (for example email replies that start a thread); they would need a default position too.

### 25. Test content is generated into the data folder, for development

**Decision:** `npm run seed` generates users, threads and replies with a fixed seed and writes them straight into the local data folder, using the server's `ThreadStore`. It refuses to run on Railway. There is no admin page.

**Why:**
- The aim is to see how the app looks and performs with a lot of content, which is a development task, not a feature for users.
- Writing files directly lets timestamps be spread over days, so lists and playback behave as with real use. Going through the WebSocket API would stamp everything "now".
- A fixed seed makes runs repeatable, so before/after comparisons use the same content.
- No admin page means nothing to protect on the hosted app, which has no sign-in.

**Cost:** The server must be restarted to load the content. The text is repetitive, from a fixed set of phrases.

**Revisit when:** Content needs generating on the hosted app (for a demo), or tests need it (then call `generate()` from the tests).

### 26. The canvas is a labelled region, with a keyboard way to comment

**Decision:** The canvas viewport is `role="region"` named "Canvas", not `role="application"`. The **C** key and an **Add comment** button start a comment at the centre of the view. Opening a thread moves focus to it, and closing it returns focus to where it was opened from.

**Why:**
- `role="application"` turns off a screen reader's browse mode, so pins and items inside the canvas could not be read.
- Adding a comment needed a click at a spot; without a mouse there was no way to start a thread.
- Threads open away from what was clicked (a list entry replaced by the thread, or a card beside a pin), so without moving focus a screen reader user would not know anything had opened.

**Cost:** Keyboard users choose a spot by moving the view first; there is no cursor to place a pin precisely.

**Revisit when:** Precise placement without a mouse is needed: add a movable keyboard cursor on the canvas.

### 27. Unit tests with Vitest, lint with oxlint

**Decision:** Plain logic has unit tests (`*.test.ts` next to the code, run by Vitest in Node): the comment rules, saving and loading files, and playback order. Lint is oxlint with the React hooks rules as errors. CI runs both before the build.

**Why:**
- The comment rules decide what happens to people's comments (especially deletion), and they are plain functions: cheap to test thoroughly.
- ESLint's TypeScript support (typescript-eslint) only works with TypeScript up to 6.0, and this project uses TypeScript 7. oxlint parses TypeScript itself, so it doesn't depend on the TypeScript version, and it includes the React hooks rules. It is also fast enough to run on every save.
- Turning on the hooks rules found three places that read or wrote a ref during render, and several effects that left dependencies out. They now use `useEffectEvent`, which says what they mean.
- Vitest uses the same transform as Vite, so tests need no extra build setup.

**Cost:** oxlint has fewer rules and plugins than ESLint, and no type-aware rules. The UI is still checked by hand.

**Revisit when:** typescript-eslint supports TypeScript 7 and a type-aware rule is wanted; or UI tests are needed (see below).

### 28. Resolving and reopening are events in the thread, not comments

**Decision:** Each resolve or reopen adds a `ThreadEvent` (`type`, `by`, `at`) to `thread.events`, shown as a line in the conversation. Events are kept apart from `comments`.

**Why:**
- Readers of a thread need to know it was resolved, by whom, and whether the discussion carried on afterwards; `resolvedBy` only says who resolved it last.
- As comments, they would need exceptions in every comment rule: no replies, likes, edits or deletion, not counted as replies, skipped by playback.
- Older resolved threads get their current resolution as one event on load, so their history isn't empty.

**Cost:** Resolving and reopening repeatedly adds a line each time; there is no undo that removes one.

**Revisit when:** There are more kinds of thread activity (moved, assigned): add types to `ThreadEvent`.

### 29. Rate limits per IP address before making the repository public

**Decision:** Each visitor (IP address) may have 10 connections open, create 5 threads a minute (bursts of 5), and make 30 other changes a minute (bursts of 30). Token buckets in memory, in `src/server/rateLimit.ts`. The canvas holds at most 2000 threads, and a thread 500 comments.

**Why:**
- Making the repository public publishes the demo's URL, and the demo has no sign-in. Without limits, one script could flood the canvas for everyone or fill the volume.
- Per address, not per connection: one person can open any number of connections.
- In memory, like everything else: there is one instance, and losing the counts on restart is harmless.
- On Railway the address is `X-Real-IP`, the client-IP header Railway documents. A first version used `X-Forwarded-For` and detected Railway with `RAILWAY_ENVIRONMENT`, which Railway doesn't set, so the live limit didn't apply; checking it on the live site caught this.

**Cost:** People behind one address (an office network) share the limits. A comment refused by the limit is not kept in the box, so its text is lost. Someone with many addresses can still get past them.

**Revisit when:** Real users share an address and hit the limits; or abuse continues despite them, which means sign-in is needed.

### 30. Memoised pins, entries and comments; your own typing kept out of React state

**Decision:** Pins, list entries, thread cards and comments are memoised, with stable props (callbacks that take an id, shared empty arrays, unchanged threads keeping their objects). `useRealtime` drops your own name from the typing list and keeps the previous state when nothing else changed. Drag state is a DOM attribute. `npm run profile:renders` counts component renders per interaction.

**Why:**
- Typing a reply re-rendered the whole board twice (when typing started and stopped): the server sends the typing list to everyone, including whoever is typing, and the app filtered out its own name only after storing it. Each time, every pin (83 in the test) and every comment in the thread re-rendered.
- A change to one thread, by anyone, re-rendered every pin.
- Panning already moved the view with one transform without re-rendering pins or items; only the drag cursor went through React state.
- Counting renders in a script makes the result repeatable and comparable, like the canvas benchmark, instead of a one-off Profiler recording.

**Cost:** Memoisation only works while props stay stable, which is easy to break with an inline closure or `[]`. AGENTS.md lists the rules, and the profile script shows a regression.

**Revisit when:** The board itself becomes expensive to re-render for other people's changes (for example with many more panels): move threads into an external store read with `useSyncExternalStore`, so only subscribers update.

### 31. Pins placed with a transform, not `left` and `top`

**Decision:** Each pin's world position is in its transform, `translate(x, y) scale(calc(1 / var(--zoom)))`, not in `left` and `top`.

**Why:** Chrome snaps layout positions to whole pixels in the element's own coordinates, here world pixels, and the world is then scaled by the zoom. A pin placed at a fractional point was drawn up to half a world pixel away: up to 32 px on screen at 64×, so at high zoom pins visibly missed the spot that was clicked. Transforms keep fractional positions. Rounding anchors to whole world pixels instead would put the same error into the saved data.

**Cost:** None measured: the canvas benchmark is unchanged (every frame within 16.7 ms at p95, no paints while panning).

### 32. Request ids to wait for your own new thread

**Decision:** `thread.create` can carry a `requestId` chosen by the client. The server echoes it to the sender only, on the `thread.upsert` or the `error`, and `useRealtime.createThread()` returns a promise of the saved thread.

**Why:** Updates are broadcast without saying whose request they answer. The app used to open a new thread by looking for one with the same position and author to arrive, which could pick the wrong thread (two tabs with the same name clicking the same spot), and a refusal left nothing to wait on. Echoing an id on the existing messages needs no new message type, and other clients see exactly what they did before.

**Cost:** The sender gets its own copy of the upsert, so the server serialises the thread twice. Promises waiting when the connection drops are rejected, even if the thread was saved; the reconnect snapshot still shows it.

**Revisit when:** Other actions need to wait for the server (replies, edits): give their messages the same optional `requestId`. (Decision 33 did this for `threads.resolve`.)

### 33. Resolve all as one batch message

**Decision:** **Resolve all** sends one `threads.resolve` with every open thread's id, not one `thread.resolve` per thread. The server resolves those still open, skips the rest, and answers with one `threads.upsert`. It counts as one action for the rate limit.

**Why:** One message per thread would reach the limit of 30 actions after 30 threads, so resolving 100 would take minutes or need a larger limit for everyone. It would also send 100 broadcasts, each re-rendering every client. As one request, the server applies every change before any other message, with one timestamp, and a thread resolved or deleted by someone else in the meantime doesn't fail the rest.

**Cost:** One message can change up to 500 threads (`LIMITS.batchMax`), so the rate limit protects less against someone resolving everything over and over; anyone can already resolve any thread, and reopening is one click per thread. The writes are separate files, so a disk failure part-way could save some and not others, as with any server error.

**Revisit when:** Other bulk actions are needed (reopen, delete): use the same message shape, or a general batch message, rather than one per action.

### 34. Other people's new threads wait behind a "new comments" button

**Decision:** While the comments list is showing, threads that other people add aren't inserted at the top. A floating "↑ N new comments" button appears; selecting it adds them and scrolls to the newest. Your own threads and all pins appear straight away. Threads someone else reopens under **Open**, or resolves under **Resolved**, wait behind the same button ("1 reopened thread"), since they would appear in the middle of the list. Threads leaving the list the other way stay in place, faded, until the button is selected ("1 resolved thread"). So do threads someone else deletes ("1 deleted thread"): the list keeps the last version it showed, and `thread.remove` says who deleted it, so your own deletions still go at once.

**Why:** The list is newest first, so each arrival pushed every entry down: you could click the wrong thread, and Chrome counted it as layout shift (0.013 per thread at 1440 × 900). Holding them back is the common pattern in feeds, and keeps the list still until you choose.

**Cost:** New threads aren't in the list until you ask, although their pins, the filter counts and **Resolve all** include them. The list forgets what it held when it's replaced (opening a thread, in Panel view), and shows everything when it comes back.

**Revisit when:** The list grows long enough that keeping a copy of every thread it showed costs noticeable memory; then keep only what deleted threads need to be drawn.

### 35. Canvases are rooms on one connection, with one folder of files each

**Decision:** Every thread belongs to a canvas (`canvasId`). A WebSocket connection says which canvas it shows in `hello`, or none for the list of canvases, and the server sends it only that canvas's threads, presence and typing. Canvases are saved like threads, one JSON file each in `data/canvases/`. Threads saved before canvases existed belong to a default canvas, `demo`, created on first start. A canvas is either blank or has the demo items (`template`), and can be created and renamed but not deleted. The list of canvases shows thread counts, last activity and who has each one open, and updates live.

**Why:** Sending every thread to everyone would leak other canvases' comments into each client and grow with every canvas. A room per connection keeps the existing messages unchanged: a canvas client sees exactly what the whole app saw before. Defaulting `canvasId` in `upgrade()` needs no migration of the files on the volume. No delete means no comments can be lost while there are no accounts to decide who may delete.

**Cost:** Moving between canvases opens a new connection and receives a full `snapshot`. The thread limit (2000) is shared by all canvases. Anyone can rename any canvas. The list of canvases is recomputed from every thread on each change, which is fine at these limits.

In the client, each page has its own connection: the index at `/`, or one canvas at `/c/<id>`, with a small router of our own (`route.tsx`). The list of canvases is in creation order, oldest first.

**Also:** a new connection per page is simpler than moving one connection between canvases: no state from the last canvas can leak into the next, at the cost of a reconnect (a few milliseconds) on each move. The list isn't sorted by activity because every comment anywhere would reorder it under people's pointers; new canvases only add to the end. A router library wasn't needed for two kinds of page.

**Revisit when:** Canvases need deleting or owners (with sign-in), the thread limit should be per canvas, or recomputing the list shows up in profiles; then keep the counts up to date as threads change.

### 36. A canvas's creator owns it, by name, and can lock or delete it

**Decision:** The person who creates a canvas (`createdBy`) is its owner. Only they can lock it (read-only for everyone else, enforced by the server for every change) or delete it, with all its threads. The default canvas has no owner. A locked canvas stays open to everyone for reading and playback.

**Why:** It matches how comments already work: only a comment's author can edit or delete it, matched by name. Locking lets a review be frozen without hiding it, and deleting needed someone in charge, since anyone deleting anyone's canvas would make losing comments too easy.

**Cost:** Without sign-in, ownership is only as strong as names are: anyone who picks the owner's name can lock, unlock or delete. Deleting can't be undone, and there's no backup of the volume.

**Revisit when:** Sign-in is added: then the owner is an account, and ownership could be shared or handed over. If deletions happen by mistake, keep deleted canvases for a while instead of removing their files.

### 37. Thumbnails are captured in the browser, when the items change and then stay still

**Decision:** A canvas's thumbnail is a real picture of its items (no comments), captured in the browser of someone who has the canvas open, with `modern-screenshot`, and sent to the server, which keeps one image per canvas. It's tagged with a fingerprint of the items; a browser captures only when the stored fingerprint differs, and only after the items have stayed the same for 1.5 seconds (5 seconds until December 2026), or at once when the person leaves the canvas in the app or hides its tab. The fingerprint covers everything the picture shows: each item's position, size, text, colour and source, and the notes' and diagrams' layer order.

**Why:** Only a browser can draw the items as they really look, 3D models included; drawing them on the server would need a headless browser on Railway. The fingerprint and the wait answer "only when the items change, but not continuously": continuous moving restarts the wait, so there's one capture when it stops, and once a canvas has a thumbnail for its current items nobody captures it again. A schematic drawn from item data would need nothing stored, but wouldn't look like the canvas.

**Cost:** A thumbnail can lag: items changed just before the tab is closed, or before the browser's Back button, may keep the old picture until someone opens the canvas again. Leaving with the app's own links waits up to a second for the capture. It shows the items as the capturing browser drew them, in its theme. Anyone who can change a canvas could send any picture as its thumbnail, as they could write any comment. A 24 kB library, loaded only when capturing.

**Revisit when:** Items become editable and saved on the server: capture when an edit is saved (the fingerprint can then come from the saved items), and consider capturing when someone leaves the canvas. If thumbnails are misused, check them on the server or make them the owner's only.

### 38. Link previews come from the server; canvas types are fixed item sets

**Decision:** For `/c/<id>`, the server adds the canvas's name, comment counts and thumbnail to `index.html` as Open Graph and Twitter tags (`pageMeta.ts`). The thumbnail is the same WebP the list uses. Canvas types (`blank`, `demo`, `shapes`, `planets`, `ceramics`) are fixed sets of items in the client (`TEMPLATE_ITEMS`); a canvas stores only its type.

**Why:** Slack and similar apps read a page's HTML without running JavaScript, so the client can't set these tags; the server already knows every canvas. Reusing the thumbnail needs no second image. Fixed sets keep the protocol unchanged (a template name) and need no stored items, which don't exist yet.

**Cost:** Slack shows WebP previews, but some apps only show PNG or JPEG, and would show no image. Apps cache previews, so they can be out of date. The link uses the address the visitor reached (Host and `X-Forwarded-Proto`). Changing a set's items changes what existing canvases of that type show.

**Revisit when:** Previews matter in apps without WebP: capture a JPEG as well, at 1200 × 630. Items become editable: store them per canvas, starting from the type's set.

### 39. The dashboard keeps its order while open; type previews double as thumbnails

**Decision:** The list of canvases is a dashboard at `/dashboard` (`/` redirects there): a strip of canvas types with pictures, filter by owner, sort by last activity (the default), name or date, and a list or grid. The order is sorted when the page loads or the sort or filter changes, and then kept: canvases don't move as they get busier, and new ones go at the end. Each canvas type's picture is made in advance from a real canvas (`npm run template-previews`) and committed; the server gives it to any canvas without a thumbnail, at startup and when a canvas is created.

**Why:** "Most recently active first" is what people want to find, but sorting live would move rows under the pointer every time anyone commented, which the app avoids everywhere else (decision 34). A canvas's items are its type's, so the type's picture is the canvas's picture: it gives every existing canvas a thumbnail and link preview on the next deploy without anyone opening them, including locked canvases, which only their owner could capture. Doing it at startup needs no access to production and runs once, since afterwards each canvas has one.

**Cost:** The order can be out of date until the person re-sorts or reloads. The pictures must be regenerated when a type's items change; if they aren't, browsers notice the fingerprints differ and capture the canvas, so it corrects itself, but new canvases and the form show the old picture until then.

**Revisit when:** Items become editable: a canvas's thumbnail can then no longer come from its type, except as the starting picture.

### 40. Share uses the system share sheet on touch devices, and any site may embed a canvas

**Decision:** **Share** on a canvas opens the system share sheet (`navigator.share`) on touch-first devices, and a dialog with the link and `<iframe>` embed code elsewhere, which also offers the share sheet where the browser has one. The server doesn't restrict framing, so any site can embed a canvas; the embedded app is the full app.

**Why:** On phones, people expect the share sheet and its apps; a dialog with a copy button is the wrong tool there, and embed code is rarely wanted. On computers, copying is the common case, and the share sheet is less consistent across browsers. The full app in a frame needed no separate embed view.

**Cost:** Other sites can frame the app, so a page could overlay it to trick clicks (clickjacking); the app has no accounts or destructive actions beyond deleting one's own comments and canvases, which ask to confirm. Embedded viewers choose a name, and browsers that partition third-party storage ask them again per site.

**Revisit when:** Sign-in is added, or embeds need a lighter, read-only view: add `frame-ancestors` for allowed sites and an embed mode without the header.

### 41. History is an append-only log per canvas, with the time before rebuilt from threads

**Decision:** The server records every change to a canvas and its threads (except likes and thumbnails) in an append-only JSON-lines file per canvas, and sends it on request; the **History** panel adds new entries live. For the time before recording began, it rebuilds what threads keep: starts, replies, edits, resolves, reopens and moves.

**Why:** Most changes leave no trace in the current state: a rename overwrites the name, a deleted thread is gone. Only a log can show them. One file per canvas, appended to, is cheap to write, keeps deleting a canvas simple, and matches the one-file-per-thing storage. Rebuilding the past means existing canvases don't start with an empty history.

**Cost:** The log grows with activity: it's cut back to the latest 500 entries when it reaches 2,000, so very old changes go. Entries quote a comment's first words, so a deleted comment's start stays in the history; edits keep the new words, not the old. Rebuilt history misses what left no trace.

**Revisit when:** History must be complete or kept (an audit trail): keep the full log, with paging. Deleted text must really disappear: drop quotes from entries when their comment is deleted.

### 42. A thread's starter or the canvas's owner can move it, by dragging its pin

**Decision:** `thread.move` changes a thread's anchor (position, item and zoom), allowed for its starter and the canvas's owner, and records a `moved` event shown in the conversation. On the canvas, those people can drag the pin; **Move** in the thread does the same by choosing a new spot, for keyboard and touch.

**Why:** Like editing a comment, a pin is its author's, and the owner can tidy up their canvas. Dragging is the direct way; a 4 px threshold keeps clicks working. Taking the zoom at the drop keeps "open at the zoom it was made at" meaningful.

**Cost:** Anyone using the starter's or owner's name can move pins, as with everything tied to names. Moves made before the event existed can't be told apart.

**Revisit when:** Sign-in is added, or people ask to move other people's pins.

### 43. Live cursors are shared in world coordinates, at most 20 times a second, and never stored

**Decision:** Each client sends its mouse pointer's position on the canvas (`cursor`), in world coordinates, at most every 50 ms; the server keeps the latest in memory and relays it to everyone else on the canvas, and sends the current ones to whoever joins. Clients draw them in the pins' layer and keep them outside React state.

**Why:** World coordinates put a cursor on the same spot of the canvas for everyone, whatever their pan and zoom. 20 updates a second with a 100 ms glide looks smooth, and is a few hundred bytes a second per person. Positions are signals, like typing: saving them or recording them in the history would add noise and disk writes for nothing. A store outside React state means a moving cursor re-renders one small layer, not the board.

**Cost:** Each person moving their mouse sends up to 20 messages a second to the server, and it relays them to everyone else on the canvas: with n people moving, about 20 × n × (n − 1) messages a second. Fine for the handful of people a canvas has; a busy canvas would need the server to batch them. Over the rate limit, positions are dropped without telling the sender.

**Revisit when:** Canvases regularly have more than about 20 people at once, or a second server instance is added (cursors live in one process's memory).

### 44. Robot users are run by the server, only while someone watches, and only move pointers and reply

**Decision:** A canvas can be created with 1 to 50 robot users (`robots`). They're always listed as online, on the dashboard too; the server runs them only while at least one person has the canvas open, when they move their pointers like people (curved, accelerating and decelerating moves between items and pins, overshoots, pauses, fidgets, short absences), sending all of a canvas's robot moves in each 50 ms tick as one `cursors.move` message. About once a minute per canvas, one goes to an open thread's pin, types for a few seconds and replies with a canned line for that kind of canvas, through the same rules as a person's reply. They never start threads, like, edit, delete, resolve or change the canvas, and stay quiet on locked canvases. The number is fixed at creation.

**Why:** Live cursors and typing are hard to show alone. Running robots on the server means every viewer sees the same robots doing the same things, with nothing to install, and clients need no special case. Running them only while watched costs nothing when nobody is looking. Canned lines, not generated ones, keep demos free, predictable and offline; at most one reply a minute, only in existing open threads, keeps a demo canvas from filling up.

**Cost:** Robots look like people in the online list; their names start with "Robot" so nobody is misled. Their replies are saved and recorded in the history like anyone's, so a demo canvas left open for an hour gains up to 60 of them; resolving a thread stops them replying there. Robot pointers cost each viewer one message per 50 ms tick, however many robots: with 50, measured at 20 messages and 13 KB a second, and 60 frames a second with no long tasks at 4× CPU slowdown, the same as with none. The item positions moved to `src/shared/canvasItems.ts` for every canvas type, so the server knows where items are; `items.test.ts` checks the client's items match them and the thumbnails' fingerprints.

**Revisit when:** People want to add or remove robots on an existing canvas (a `canvas.robots` message for the owner), want replies that respond to what was said (generated, e.g. by Claude), want robot replies removed in one go, or a canvas has so many viewers that robot messages matter.

### 45. The minimap is a canvas drawn only on change, with the view as a moved element

**Decision:** The map at the bottom left draws the items and pins on a small `<canvas>`, and shows the view as an element over it, moved with a transform from the camera's `render()`. Its frame (what it shows) is kept while the content and view still fit, so panning usually changes nothing but the rectangle's transform. Pressing animates the view there; dragging pans. It can be hidden (M or **Map**), and starts hidden on phones.

**Why:** Redrawing the map every frame measurably slowed panning (20–60% more main-thread time); drawing on change and moving one element keeps the canvas as fast as without the map. A canvas is simpler and cheaper than one element per item and pin, and the items are simple shapes, so a picture of them (like the thumbnails) isn't needed.

**Cost:** The map shows items as coloured blocks, not as they look. Pins are dots without initials. Other people's cursors aren't on it.

**Revisit when:** Canvases get many more items or pins (draw them in batches, or cache by zoom level), or people want to see where others are on the map.

### 46. A large canvas type, mostly 2D, to try canvases with hundreds of items

**Decision:** The **Ideas workshop** type has 311 items over about 5,200 × 3,200 world pixels: 304 sticky notes and checklists in eight coloured themes, an image and six 3D models. Its layout is generated (`workshopPlacements()`), and its texts are fixed, so its thumbnail fingerprint never changes. Busy thumbnails are made again at lower WebP qualities before falling back to JPEG, and a test fails when a type has no preview picture.

**Why:** It shows the minimap and the canvas at a realistic size. Each 3D model is a separate WebGL context, and Chrome keeps only about 16 alive, dropping the oldest, so hundreds of models would leave blank boxes. The workshop's first preview was larger than the 45 KB limit as WebP, so it silently got no preview: the quality steps and the test make sure every type gets one.

**Cost:** Panning and zooming it take 2–15× the main-thread time of the demo canvas, still at 60 frames per second with the CPU slowed 4×. The preview is blurrier than the others.

**Revisit when:** Canvases need many 3D models (render them all with one shared WebGL context, drawing each into its item, or show distant ones as still pictures), or many more items (skip items outside the view).

### 47. New canvases are called "Untitled"

**Decision:** The New canvas form has no name field. A new canvas is created as "Untitled" and opens at once; its owner renames it on the canvas page.

**Why:** Fewer steps to start a canvas, and the name is easier to choose once there's something on it.

**Cost:** The dashboard can fill up with canvases called "Untitled". Names don't have to be unique, so they're told apart by their thumbnails, owners and dates.

### 48. A theme button that cycles System, Light and Dark

**Decision:** A button in both headers steps through **System** (the browser's setting), **Light** and **Dark**. The choice is kept in `localStorage` per device; System saves nothing. The colours follow `data-theme` on `<html>`, set by a script in `index.html` before the first paint.

**Why:** Some people want the app darker or lighter than their device. One click to the next choice is quicker than a menu, and the label always says which is on. Setting the theme before React loads avoids a flash of the wrong one.

**Cost:** The script in `index.html` repeats the rule in `theme.tsx`. The choice isn't shared between devices, and the docs site has its own setting.

### 49. Undo and redo after Figma: your own changes, applied to the canvas as it is now, with deletes kept on the server

**Decision:** Each person can undo and redo their own changes on a canvas page: new comments and replies, edits, likes, deletes, resolving (one or all), moves, renames and locks. A step says what something should become; it's applied to the canvas as it is when undoing, and its reverse is worked out at that moment (Figma: "an undo operation modifies redo history at the time of the undo"). A step someone else already made happen is dropped with a notice. Deleted comments are kept on the server for 24 hours (`TrashStore`, `<DATA_DIR>/trash/`), and only whoever deleted one can restore it (`comment.restore`). Every change can carry a `requestId`, and every request gets exactly one answer, adding an `ok` message for changes that change nothing. The lists live in the page, 100 steps each way.

**Why:** Undoing only your own changes, against the current state, means undo never overwrites what others did, and undoing a lot then redoing back to the present leaves the canvas as it was. Figma keeps deleted objects in the deleting client's undo buffer; here comments have authors, so a client sending back "deleted" comments could invent comments in someone else's name. Keeping the copy on the server, restorable only by the deleter, means a restore can only bring back what was really there. Answers for every request let the page record a step only once the server has made the change, and work out the next step from the state that answer left.

**Trade-offs:** A deleted comment's text stays on the server for up to a day (only its deleter can get it back). Undo lists are lost on reload, so a delete can't be undone from another tab or after reloading, even though the server still has it. Undoing a new thread that others replied to leaves your comment as a placeholder, as deleting it would. Moving a pin back or putting text back overwrites what someone else set since (the latest change wins), as in Figma. Creating and deleting canvases aren't undoable.

**Revisit when:** people want to undo after reloading (keep the lists in `sessionStorage`), or deletes need to be undoable for longer or by others (moderation), or a step should merge with others (typing several edits as one).

### 50. A person's panel: this canvas's activity on a canvas, every canvas's on the dashboard

**Decision:** Selecting a name or avatar (a comment's author, a History entry, the online lists, a canvas's owner) opens a panel with whether that person is online and where, and what they did, built from the same history as **History** (`person.get`, `personHistory()`). On a canvas it shows only that canvas's activity; on the dashboard, every canvas's, each entry naming its canvas. Online state always covers every canvas. People are matched by name, exactly. Pointer labels on the canvas don't open it.

**Why:** On a canvas, the question is what this person did here; on the dashboard, what they've been doing anywhere. Reusing the history means no new storage, and the panel's lines match **History**'s. Online state is cheap and useful in both places. Pointer labels move and sit over the canvas, where a click should pan or comment.

**Trade-offs:** The dashboard's version reads every canvas's history log for each request (up to 100 files), and isn't live: reopen it to refresh. Names aren't accounts, so two people using the same name share a panel, as they share comments. Likes aren't in history, so they aren't here either. The latest 500 entries only.

**Revisit when:** there are accounts (match by user id), canvases or logs grow enough that reading all logs is slow (keep a per-person index), or people want to follow someone's activity live from the dashboard.
### 51. Telling open pages about a new version: the server sends it on connect, nothing polls

**Decision:** The server sends a `version` message (a hash of the built `index.html`) first on every WebSocket connection. A page keeps the first version it hears; when a reconnect brings a different one, it shows "A new version of Canvas Comments is available" with **Reload** and **Later**. It never reloads by itself. Like react-admin's [`CheckForApplicationUpdate`](https://marmelab.com/react-admin/CheckForApplicationUpdate.html), but without polling.

**Why:** Every deploy restarts the single server, which closes every connection, and every page reconnects within seconds. So the WebSocket already tells each page about a deploy at the moment it happens; polling `index.html` every few minutes, as react-admin does, would add requests and delay. Hashing `index.html` changes exactly when the client build does, since it names every hashed asset, so server-only deploys don't bother anyone. Reloading automatically would lose text being typed.

**Trade-offs:** Pages opened before this change don't know the message and need one more manual reload. A page that loads the old `index.html` from a cache and then connects to a new server takes the new version as its own and isn't told; `index.html` is served with `no-cache`, so browsers check it every time and this is rare (a stale back-forward cache, say). **Later** lasts until the next reload.

**Revisit when:** there's more than one server (versions could differ between them during a rollout), or a release must reach everyone (then reload after a delay, or refuse old clients by version).

### 52. A GitHub release for every Railway deploy, numbered by semver from branch names

**Decision:** Each successful Railway production deploy becomes a GitHub release. Railway's own deployment record on GitHub (`deployment_status`) runs `.github/workflows/release.yml`, which runs `scripts/release.mjs`: it tags the deployed commit with the next semantic version, from the PRs merged since the previous tag, and publishes notes made of their titles and `## Summary` sections. `feature/` branches bump the minor version, other branches the patch, and a `breaking` label the major. The server looks up its own tag from GitHub at startup, and the dashboard and `/healthz` show it. PRs #1–#25 were backfilled as v1.0.0–v1.16.0, one release per PR.

**Why:** A release means "this is live", and Railway's deployment record is the only signal that a deploy succeeded, so releasing on it (not on merge or on CI) ties each release to what Railway ran. Railway shows deployments by commit, and each release names its commit and deploy time, so the two can be matched. Branch names already say what a PR is, so the version needs no manual decision. PR descriptions are already written for every change, so reusing their summaries gives release notes for free. The build can't contain a tag that's created after it deploys, so the server asks GitHub for it.

**Trade-offs:** Semver's major version means little for a continuously deployed app; it's reserved for the `breaking` label. Quick successive merges share a release, because Railway deploys only the latest. The server makes an unauthenticated GitHub request a minute until its tag appears, for up to an hour (the rate limit is 60 an hour per address). Backfilled releases are dated when they were created; their notes give the real deploy time. A Railway redeploy of an already-released commit creates nothing.

**Revisit when:** there's a staging environment (release from it, then promote), PR summaries turn out too technical for release notes (add a "Release notes" section), or GitHub's rate limit bites (pass a token, or bake the version in at build time by tagging before the deploy).

### 53. The Functional Source License (FSL-1.1-MIT) in place of MIT

**Decision:** From v1.17.1 onwards, the code is licensed under the Functional Source License 1.1 with the MIT future licence, copyright Oliver Dell. Anyone may read, run, change and share it for any purpose except a competing commercial product or service; each version becomes MIT two years after it's released. `REVIEWERS.md` tags the version submitted as an assignment (`submitted`, commit `97057b0`).

**Why:** The project is a showcase and may become a commercial product. MIT would let anyone sell it as their own; a closed licence would put off the employers and reviewers it's meant to reach. FSL keeps the code open to read and learn from, protects a commercial route, and turns into MIT over time, which signals good faith.

**Cost:** Versions up to v1.17.1 were released under MIT and stay MIT for anyone who has them. FSL isn't an open source licence by the OSI's definition, so some people and companies won't contribute. This isn't legal advice: have it checked before selling the product.

### 54. Backups: Railway's volume snapshots, and a nightly encrypted export on GitHub

**Decision:** Railway's own scheduled volume backups are the first line, turned on in the dashboard. A second copy is made outside Railway every night: `.github/workflows/backup.yml` downloads every data file from `GET /api/export` (protected by `EXPORT_TOKEN`, and absent without it), encrypts the bundle with a passphrase and keeps it as a workflow artifact for 30 days. `scripts/restore-backup.mjs` writes a bundle back into a data folder.

**Why:** Until now the volume held the only copy. Volume snapshots restore quickly but live with the same provider and project; an export outside Railway survives a deleted project or account problem, and is a readable file that can be checked or moved to another host. Workflow artifacts cost nothing and need no other service. The repository is public, so its artifacts can be downloaded by anyone signed in to GitHub: the bundle is encrypted before it's stored.

**Cost:** Two secrets to keep (the token, in Railway and GitHub, and the passphrase), and a lost passphrase makes the copies useless. The export reads files while the server runs, after flushing pending writes, so a change in the same instant may be missed. Artifacts are kept 30 days, and the whole bundle is built in memory, which is fine at demo size but not for a large product.

**Update:** Railway's volume backups turned out to need its Pro plan, so on the current plan the nightly copy is the only backup. Its artifacts are now kept 90 days, the most GitHub allows for a public repository.

### 55. An AsyncAPI 3.0 document for the WebSocket API, kept by hand and checked by a test

**Decision:** `public/asyncapi.yaml` describes the WebSocket API in AsyncAPI 3.0, from the server's side: one channel (`/ws`), an operation per message, replies for requests, and schemas with the limits. It's served at `/asyncapi.yaml` with `Access-Control-Allow-Origin: *`, and the docs link to it in AsyncAPI Studio. `src/server/asyncapi.test.ts` fails when its message list and `protocol.ts` differ.

**Why:** It lets people and tools read and try the API without the source: AsyncAPI Studio renders it, and code generators and mock servers can use it. Writing it by hand keeps the descriptions readable; generating it from TypeScript types would need a build step and a dependency, and would lose the explanations of requests, replies and limits.

**Cost:** Two descriptions of one API. The test catches a missing or extra message, not a changed field, so field changes rely on the rule in `AGENTS.md`. Anyone can now read the full API easily; it was already public in the repository.

### 56. Robot users are named "🤖 Ada", and saved old names are renamed when loaded

**Decision:** Robot names start with a robot emoji instead of the word "Robot": "🤖 Ada", not "Robot Ada". Avatars skip the emoji and show the name's letter. Data saved with the old names (comments, likes, thread events, history) is renamed when it loads, and the files are saved again.

**Why:** The emoji tells robots from people at a glance and leaves the name short, so it fits in avatars' tooltips, typing lines and pointer labels. Renaming on load follows the way `upgrade()` handles every other old field, needs no separate migration step, and keeps a person's activity panel and History consistent: without it, a robot's old replies would show under a name no robot uses any more.

**Cost:** A real person who chose one of the 50 old robot names (say "Robot Ada") is renamed with the robots; names are honour-system, so there's no way to tell them apart. `currentName()` has to stay until no stored data could still hold an old name.

### 57. Reconnect and catch up, never reload by itself

**Decision:** A page left in the background for days, or on a laptop that slept, or without network, reconnects and catches up by itself. The client checks its connection with a `ping` every 25 s and whenever the tab, window, network or a frozen page comes back; an unanswered ping drops the connection at once. `navigator.onLine`, read with `useSyncExternalStore`, pauses retries while there's no network and reconnects the moment it's back. Each reconnect's `snapshot` replaces what's shown. A banner says when the connection has been lost for 3 s or more, and when it's back. The page asks for a reload only when it can't get back in sync (three connections that never get their state) or a new version is out.

**Why:** Browsers don't notice a dead connection for minutes, and throttle or freeze background tabs, so waiting for `close` left pages showing stale comments while saying **Live**. Pings can't come from the server alone: browsers answer WebSocket ping frames without telling the page. A fresh snapshot on every reconnect is simpler and safer than replaying missed changes, and the comments list already holds others' changes behind its button, so catching up moves nothing. Reloading would lose unsent text and undo, so it's the last resort.

**Cost:** A small message every 25 s per open tab, and a new message type. A change sent just before the connection dropped may or may not have been saved; the page says to check rather than guess. Changes can't be queued offline: posting waits until the connection is back, though the text stays.

### 58. Compressed JSON over the WebSocket, not a binary format

**Decision:** The server turns on WebSocket `permessage-deflate` for messages over 1 KB. Messages stay JSON.

**Why:** Measured on real data, compression shrinks messages about five times (a 105-thread snapshot from 185 KB to 37 KB; robots' pointer stream by 81%). A binary format (MessagePack) saves 17% on its own, because the data is mostly text, and 4% once compressed. Compression needs one server setting: browsers agree to it themselves, and the code, the AsyncAPI document, the tests and the developer tools all still see JSON. Binary would need a library on both sides and make messages unreadable when debugging.

**Cost:** Some server CPU, and memory for each connection's compression context. Fine at this app's scale; `ws` can drop the context (`serverNoContextTakeover`) or lower its window if memory ever matters. Messages under 1 KB aren't compressed.

### 59. Sticky notes anyone can change, stored per canvas on the server

**Decision:** Sticky notes are the first content people add to a canvas. Anyone who can comment can add, write on, recolour, move or delete any note; on a locked canvas, only the owner. A canvas's notes are one file (`notes/<canvasId>.json`), and every change is a message the server checks, saves, broadcasts (`note.upsert`, `note.remove`) and records in History. Text is saved as it's typed, and one editing session is one undo step. Deleted notes are kept a day so undo can bring them back. Comments pinned to a note move with it. A toolbar picks the tool (Select V, Sticky note N, Comment C) and the colour (1–6); Comment stays the default, so clicking still comments. **Sticky note** and **Comment** can also be dragged from the toolbar onto the canvas. The **+** (Add comment) button at the top left is gone: choosing **Comment** or **Sticky note** in the toolbar with Enter adds one in the centre of the view, as **+** did, and C and N still work. The mouse cursor shows what a click or drag will do (a hand, a closed hand while dragging, a crosshair to add, and "not allowed" where a dragged tool can't be dropped), and the toolbar and canvas controls have formatted tooltips with each control's name and shortcut key, instead of the browser's plain `title` text.

**Why:** A note is shared material, like a whiteboard, not something one person says, so restricting it to its author (as with comments) would get in the way. History and per-person undo make changes accountable and reversible. Notes are few and small, so one file per canvas keeps them together and loads fast. Last write wins, as for everything else; for short text that's rarely noticed, and the server stays the source of truth.

**Cost:** Two people writing in the same note at once overwrite each other's text (no merging, unlike a collaborative editor). Fixed size: no resizing yet. Notes aren't on the robots' list of things to do.

### 60. Prettier formats the code, checked in CI

**Decision:** [Prettier](https://prettier.io) formats the TypeScript, JavaScript, JSON, CSS and HTML: `npm run format`, with `npm run format:check` in CI. Its defaults, except lines up to 160 characters, the width the code was already written to. Markdown and YAML are left out.

**Why:** Formatting was by hand, so it drifted between files and changes mixed layout with substance. A formatter ends that, and a CI check keeps it ended. The 160-character width kept the one-off reformat small (55 files, mostly long calls and JSX split over lines), rather than rewrapping everything at Prettier's 80. Prettier re-pads every Markdown table, which would make each docs change touch whole tables, and the hand-written YAML has its own layout.

**Cost:** One large formatting commit, which shows up in `git blame`. Another dependency, and one more CI step (a few seconds).

### 61. One way to close things: an × at the top right, and formatted tooltips everywhere

**Decision:** Every panel, dialog, open thread and notice closes with the same × (`CloseButton`) at its top right, with a "Close · Esc" tooltip, and Escape. **Close**, **Done** and close-only **Cancel** buttons are gone; confirmations and the reply and edit boxes keep **Cancel**, because there it's one of two choices beside the main action. Controls in the top bars, toolbar, canvas controls and playback bar have formatted tooltips (`Tooltip`: name, keys, a hint) instead of the browser's `title`.

**Why:** The app had grown four ways to close things (**Close**, **Done**, **Cancel**, a text ×), in different places. One control in one place is quicker to find and learn, and matches what people know from other apps. The browser's tooltips appear late, can't show keys clearly, and look different in each browser.

**Cost:** Close-only actions are now icons, so they rely on their accessible name and tooltip to be understood; each `CloseButton` is named for what it closes. Tooltips are hidden from screen readers, so each control's `aria-label` must say the same.

### 62. Mermaid diagrams, written as text and drawn in each browser

**Decision:** Diagrams on a canvas are [Mermaid](https://mermaid.js.org) text, the same as a `.mmd` file. **Diagram** in the toolbar (D) adds one and opens an editor with the text beside a live preview; pasting Mermaid text or dropping a `.mmd` file imports one, and **Download .mmd** exports it. Every type Mermaid draws is allowed. They follow the sticky note rules: anyone can change them, last write wins, History, per-person undo (one editing session is one step), a day to restore after deleting, a file per canvas (`diagrams/<canvasId>.json`). The server stores and checks the text (length, control characters) but never parses or draws it: each browser draws it with Mermaid, loaded only when a canvas has a diagram, with `securityLevel: "strict"`. The frame takes the drawing's size. `samples/mermaid/` has files covering every flowchart shape and line and each common type.

**Why:** Text is how people already write and share Mermaid, in Markdown, GitHub and docs, so importing and exporting is copy and paste, and a diagram's whole state is one string that fits the existing protocol, undo and History. A visual editor that writes Mermaid would be far larger and limited to flowcharts. Drawing in the browser keeps the server small and free of a headless browser, and each viewer gets their theme. Strict security matters because anyone can write text everyone else's browser draws.

**Cost:** Mermaid is large (about 170 kB gzipped), though only canvases with diagrams load it. Drawings can differ slightly between browsers and fonts. Two people editing the same diagram overwrite each other. No resizing by hand: the frame follows the drawing, scaled down to 1,600 at most. Text that doesn't draw is saved anyway, so a half-written diagram isn't lost, and shows Mermaid's error until fixed.

### 63. One ⋯ menu for a canvas, and copying a canvas without its comments

**Decision:** A canvas's actions are in one **⋯** menu, the same component on the dashboard and beside the name on the canvas page: **Rename…**, **Share…**, **Copy this canvas**, and for the owner **Lock**/**Unlock** and **Delete…**; the dashboard adds **Open in new tab** and **Copy link**. The canvas header's separate **Share** button and its **rename**, **lock** and **delete** links are gone. **Copy this canvas** (`canvas.copy`) makes a new canvas owned by whoever copies it, named "Copy of …", unlocked, with the original's type, robot users, thumbnail, sticky notes and diagrams, but not its comments or history. Anyone can copy any canvas, locked or not.

**Why:** The same actions in the same place on both pages, and a quieter header. A copy is for starting again from the same content: the comments are a conversation about the original, and copying them would put words in the new owner's canvas that its authors didn't write there. A locked canvas can still be copied, since anyone can already see everything on it.

**Cost:** Share is one more click on the canvas page. Copies share nothing afterwards: changes to the original don't reach them. A copy can't bring its comments along if someone does want them.

### 64. Layer order as a number per item, compared, never renumbered

**Decision:** Each note and diagram has a `z`; higher is on top, ties by `createdAt` then `id`. New items get the highest `z` plus one (at least the current time); **Bring to front** and **Send to back** go one past the end; **Bring forward** and **Send backward** take the midpoint between the next two items. Clients draw ranks (1..n) as `z-index`, never the stored values. Reordering is an ordinary `note.update` or `diagram.update`, undoable and not recorded in History. Comments always stay above notes and diagrams.

**Why:** Changing one item's order changes only that item: one message, one file write, no conflict with someone reordering another item at the same time. Deleting leaves a gap, which doesn't matter because only the order is compared. Existing items get `z` from their creation time, so their order doesn't change.

**Cost:** Repeated moves between the same two items halve the gap; about 50 in a row would run out of precision and the move would stop having an effect. Renumbering the canvas would fix it, but isn't worth building for a case that doesn't happen in practice. Two people moving items at the same moment can land on the same `z`; the tie then goes by creation time.

### 65. Optional sign-in with Google or GitHub that protects a name

**Decision:** People can sign in with Google or GitHub, or keep typing a name. A signed-in person gets a name that's theirs alone: the server refuses a `hello` with it from anyone not signed in as them. Everything the app already decides by name (owning a canvas, editing one's comments) is therefore safe for them, with no change to those rules or to stored data. A new account whose name is already used gets " (GitHub)" or " (Google)" added. Sessions are a signed cookie (HMAC-SHA256, 30 days, `HttpOnly`, `SameSite=Lax`); accounts are a small `accounts.json` with name and picture only. The OAuth flows are plain `fetch`, no library. Each button shows only when its variables are set.

**Why:** It keeps the no-account path that makes the demo easy to try, while making names trustworthy for anyone who wants that. Protecting names, rather than moving ownership to account ids, needs no migration and no change to every rule that compares names. A signed cookie needs no session storage on a single instance. Not keeping emails or tokens keeps personal data to a name and a picture address.

**Cost:** Someone who used a name by typing it and then signs in may get the suffixed name, and doesn't own what they made under the typed one. Sessions can't be revoked one by one: changing `SESSION_SECRET` signs everyone out. Accounts' names never change after the first sign-in. Pictures load from Google's and GitHub's servers.

**Revisit when:** People need to claim their typed history, or to rename themselves; or admins need to revoke a session (store sessions server-side).

### 66. A portfolio website at /, built with Astro in this repository

**Decision:** A website at `/` presents Canvas Comments as a portfolio project: what it does, and how it was designed and built. It's an Astro site in `site/`, with its own `package.json` like `docs-site/`, built into `site/dist` and served by the same server before the app's own files (`serveStatic()`, shared with the docs). `/` used to redirect to `/dashboard`; now the app is one click away. The colour tokens moved to `src/client/tokens.css`, which the app and the website both import.

**Why:** Keeping the website next to the code keeps it true: its screenshots can come from the same scripts as the README's and the user guide's, its figures from the repository, and it deploys with every change, with nothing else to host. Astro builds plain HTML and CSS, with no JavaScript to load, and uses Vite and Tailwind like the app. Docusaurus's own pages would have made it look like documentation. A separate host or domain would be one more thing to keep running, for a site that only needs to point at the app.

**Cost:** A third `npm ci` in CI and on Railway, and one more set of dependencies for Dependabot. Every address the app doesn't handle first costs the server a look in `site/dist`. The website can't have a page at an address the app uses. Links to the bare address that expected the dashboard now show the website.

**Revisit when:** The website needs to change on a different schedule from the app, or the app moves to more than one instance behind a CDN, where the website would be better served from the CDN.

### 67. The website's home page is a canvas, with scripted threads

**Decision:** The home page shows everything as items on a canvas that pans and zooms like the app's: the welcome, the demo, figures on sticky notes, features with screenshots, the architecture, decisions and releases. Comment pins on them open threads, written for the page, in which made-up reviewers talk about the features. A tour flies from item to item. **Read as a page** shows the same content as an ordinary page, and is the default on phones. The canvas is a small script that reuses the app's camera maths, not the app itself.

**Why:** A page about a canvas tool that is itself a canvas shows what the app does before anyone reads about it, and the threads say what a feature is for in the way people would use it. Scripted threads keep the first view of a portfolio in the author's hands: live ones would show whatever a stranger last wrote, and need moderation. Reusing `camera.ts` keeps the feel the same as the app without loading React or the realtime client. The page view keeps it readable on small screens, for keyboards and screen readers, and for anyone who'd rather scroll.

**Cost:** About 450 lines of script and 380 of CSS that copy, in small, some of the app's canvas behaviour, and can drift from it. Items are placed by hand in world coordinates, so a new item means finding room for it. The threads are made up, and say so.

**Revisit when:** The app gets an embeddable read-only canvas, which could show the home page instead, or the page view turns out to be what most people use.

### 68. Live data widgets: feeds run by the server, in memory, only while watched

**Decision:** Widgets on a canvas show live data: a map, a chart, a table or a number. A widget is saved like a diagram; its data is not. The server runs each feed (`src/server/feeds/`), normalises every event into one envelope (`feedId`, `kind`, `key`, `ts`, `payload`), keeps a snapshot of each key's latest and recent events, and sends one batch per feed every 250 ms to the canvases that use it. A feed runs only while a canvas with one of its widgets is open, and 30 seconds after. New viewers get a snapshot, then batches; a connection with more than 1 MB waiting skips batches and gets a fresh snapshot once it catches up. The first feeds are simulated (buses, prices, alerts, riders). Maps and charts are drawn on a `<canvas>` by the app's own code, with a fixed, checked set of series colours.

**Why:** One connection to each outside service, however many people watch, keeps within their rate limits and keeps their keys on the server. A kind on every event lets the toolbar offer only views that fit, and lets the server refuse ones that don't. Batching and merging per key cap what a busy feed costs a browser at four messages a second, and the snapshot means nobody opens an empty map. Skipping batches for a slow connection keeps the server's memory flat without losing the current state. In memory matches the single instance (decision 10): live data is worth nothing after a restart. Simulated feeds let the whole path be built, tested and benchmarked without keys or a service's terms. A canvas element per widget, drawn once per frame, keeps hundreds of points out of the DOM, and a chart library would have added weight for four simple views.

**Cost:** Feed data is lost on restart and the chart's history starts again. A source has to be written for each service, in TypeScript, and redeployed. Thumbnails show the data at the moment they were captured. Charts are limited to one axis and four named lines; the views are simple and custom.

**Revisit when:** A real source is added (step 2: a GTFS-Realtime transit feed, polled), people want data from before they opened the canvas (store history), or the app runs on more than one instance (a message bus between servers).

### 69. The first real feed: MBTA vehicle positions, read without a protobuf library

**Decision:** The first real feed is the MBTA's public GTFS-Realtime vehicle positions (Boston's buses, trains and ferries), polled every 15 seconds with `If-None-Match`. The file is decoded by `gtfsRealtime.ts`, about 200 lines that read only the fields a map needs, not by `gtfs-realtime-bindings` or `protobufjs`. Positions not updated for 5 minutes leave the map, and the keys a feed keeps rose from 500 to 1000. Each feed says how often it usually sends, so a slow one isn't shown as **Paused**.

**Why:** The MBTA's file needs no key or sign-up, is small (about 70 KB for 600 vehicles), changes every few seconds, and is published for anyone to use, so it can run on the public demo without a secret to manage. GTFS-Realtime is the format most transit agencies use, so the same source works for others by URL. `gtfs-realtime-bindings` brings `protobufjs` and `protobufjs-cli` (with its own dependencies) as runtime dependencies, for four nested messages; a small reader that skips unknown fields is easier to review, has no dependencies to update, and is tested against messages built in the tests. Vehicles drop out of a feed without a message when they finish, so without an expiry they would stay on the map where they were last seen.

**Cost:** The reader covers vehicle positions only; trip updates or alerts from GTFS-Realtime would need more of it. One agency's data, in one city, about 15 seconds behind, and the map has no streets under the dots yet. The demo depends on the MBTA's file being there: if it goes, the widget says **Paused** and the server logs it once.

**Revisit when:** A feed needs more of GTFS-Realtime than vehicle positions (then use a protobuf library with the official `.proto`), a publisher's terms change, or the map needs a basemap (an outside tile server and a change to the Content Security Policy).

### 70. Aircraft from OpenSky without an account, prices from Coinbase's WebSocket

**Decision:** The aircraft feed polls the OpenSky Network's public API for a box around London once a minute, without an account, and stops asking when OpenSky says the day's allowance is used up (`RetryLater`), so the widget says **Paused**. The price feed streams Bitcoin, Ether, Solana and Dogecoin from Coinbase's public WebSocket, reconnecting with a growing delay and replacing a connection that goes quiet for 30 seconds. Polled sources share `pollingSource()`. Prices keep eight significant digits, and position feeds name their keys ("aircraft", "Flight").

**Why:** Both need no key or account, so the public demo works with no secret to manage (Finnhub's stock prices, and OpenSky with an account, need one). Coinbase is a true upstream WebSocket, the case the feed design was made for, with a heartbeat that tells a quiet market from a dead connection. Once a minute keeps OpenSky within its anonymous allowance for several hours of watching a day, and the hub runs each feed once however many people watch. Sharing the polling code keeps timeouts, one-request-at-a-time and logging the same for every polled source.

**Cost:** OpenSky's 400 requests a day are per address; Railway's may be shared, so aircraft can go **Paused** before the day's end. Aircraft move a minute at a time. Crypto trades all day but isn't stocks. OpenSky's data is for non-commercial use, which fits this demo but would need its terms checked for anything else.

**Revisit when:** Aircraft need to be smoother or watched all day, stock prices are wanted (Finnhub, with `FINNHUB_API_KEY`), or a feed needs a basemap.

**Update:** Deployed, anonymous requests from Railway timed out: OpenSky may refuse anonymous requests from cloud hosts. The source now signs in as an OpenSky API client when `OPENSKY_CLIENT_ID` and `OPENSKY_CLIENT_SECRET` are set (OAuth2 client credentials, the only sign-in OpenSky accepts), and stays anonymous without them, which works for local development. Polling stays once a minute, so the widget's timer matches, though an account would allow more. Superseded by decision 71: OpenSky drops connections from Railway altogether, account or not.

### 71. Aircraft from adsb.lol, not OpenSky

**Decision:** The aircraft feed polls adsb.lol's open API every 15 seconds instead of the OpenSky Network. Its id is now `aircraft.london`, not named after a provider; saved widgets on `opensky.london` are moved to it when loaded. The OpenSky source, its sign-in and its environment variables are removed.

**Why:** Deployed, connections from Railway to OpenSky timed out before any request was made (`UND_ERR_CONNECT_TIMEOUT` on its only, IPv4, address), so an account couldn't help: OpenSky blocks cloud hosts. adsb.lol answers from anywhere, needs no key or account, has no daily allowance, and publishes its data under the ODbL. Its aircraft carry the same fields (position, speed, track, on the ground), so the map, table and wording didn't change.

**Cost:** adsb.lol is run by volunteers, with no promise of availability, and it may ask for keys later. Its coverage depends on who feeds it; around London it's good. A neutral feed id means renaming saved widgets once (`upgradeWidget()`).

**Revisit when:** adsb.lol requires a key or limits requests, its coverage drops, or a feed needs data it doesn't have.

### 72. Phones: Return adds a line, and canvas pages can't be page-zoomed

**Decision:** On touch screens (`(hover: none) and (pointer: coarse)`), Return in a comment box adds a new line and a **Send** button posts, with **Cancel** beside it; Enter still sends with a keyboard elsewhere. While a canvas page is open, the viewport `<meta>` has `maximum-scale=1`. Under 768 px the comments panel covers the canvas, above its controls, with its own × and a **Comments** button at the bottom right of the canvas.

**Why:** On-screen keyboards have no Shift + Return or Escape, so phone comments could only be one paragraph and a new comment box couldn't be cancelled. iOS Safari zooms the page into any focused text box under 16 px, which sticky notes (11.5 to 15 px, sized to fit their text) and the diagram editor are; a zoomed page leaves the canvas's fixed controls off screen. The canvas does all its own zooming with pinch, so page zoom adds nothing there. The panel's button moved from a header that took three rows of a phone to where a thumb reaches.

**Cost:** On Android, `maximum-scale=1` also stops pinch-zooming the canvas page's header and panel (browsers' accessibility settings can override it); the dashboard and other pages are unaffected. A tablet with a keyboard but no trackpad counts as touch, so its Enter adds a line too.

**Revisit when:** Sticky notes and the diagram editor use 16 px text on touch screens, or people ask for Enter to send on tablets with keyboards.

### 73. Widgets on their own pages, watched with feed.watch

**Decision:** Every live data feed has its own page, `/widgets/<feed id>`, listed on the dashboard under **Live data widgets**. The page shows the feed as large as the window, with the same views as on a canvas; the chosen view and key are kept in the address (`?view=`, `?key=`), not saved. A new message, `feed.watch`, lets a connection watch one feed with no canvas; the hub runs watched feeds as it runs canvases' ones.

**Why:** People wanted the live data without making a canvas and placing a widget. A page per feed, rather than per placed widget, needs nothing stored, so there's nothing to create, own or clean up, and the address is enough to share a view. One feed per connection keeps the server's bookkeeping to one map, and the page reuses `useRealtime` for reconnecting and the canvas's views for drawing.

**Cost:** A page can't be commented on or arranged with other widgets: that's what a canvas is for. Watching a page keeps a real source connected like an open canvas does, so each open page counts toward a service's load (still once per feed, however many watch). The page connects like the dashboard, so it also gets the list of canvases it doesn't show.

**Revisit when:** People want several feeds on one page, saved settings, or a page per placed widget (to share one from a canvas).

### 74. People online as a feed, counted by canvas

**Decision:** A counter feed, `app.online` (**People online (this app)**), reports who's connected every 2 s: one key per canvas with anyone on it (its name, its number of people, robots included, and who in the label), `Dashboard` for the index and widget pages, and `Everyone`. It's `ranked` in `FEEDS`, so tables, menus, charts and the number show the busiest first, and its chart shows raw counts rather than % change.

**Why:** People wanted to see who's using the app and which canvases are popular. Making it a feed reuses everything widgets already have (watch-only-while-shown, snapshots, the four views, widget pages) instead of a new panel and message. Counting from the server's rooms is exact and costs nothing to read. Names are shown because everyone can already see who's on a canvas they open; canvas names are already public on the dashboard.

**Cost:** Keys are canvas names, which can change or repeat, so a renamed canvas starts a new line and duplicates get " (2)". A robot on several canvases counts once on each, so **Everyone** can exceed the number of distinct names. Private canvases don't exist yet; when they do, this feed must leave them out.

**Revisit when:** Canvases can be private, or someone wants history (busiest over a day) rather than now.

### 75. Google maps under map widgets, as Static API images

**Update:** Superseded by decision 94: maps use OpenStreetMap tiles.

**Decision:** When the server has `GOOGLE_MAPS_API_KEY`, a map widget shows an image from Google's Maps Static API under its positions, which are now placed in Web Mercator to line up with it. The key reaches the browser through `GET /api/config`. Without a key, or if an image fails, the grid stays.

**Why:** Dots on a grid showed where vehicles were relative to each other, not where they were. An image per view, rather than the Maps JavaScript API's live map, keeps everything the widgets already do: the positions are still drawn on one `<canvas>` per frame, a map inside a zoomed canvas doesn't fight its panning and zooming, the image scales with the canvas like everything else, thumbnails can include it, and nothing heavy loads with the page. The view only changes when a vehicle leaves it, so a widget fetches few images. The browser asks Google directly, as Google's terms expect, rather than the server fetching and keeping copies.

**Cost:** Google's images come in whole zoom levels, so the vehicles can fill as little as about half the widget. The images are at most 640 pixels a side (1,280 sharp pixels), so a very large widget, or a canvas zoomed far in, shows a softer map. The key is public, protected only by its restrictions to the site and the one API, and each image is billed after Google's free monthly allowance. The map can't be panned or zoomed on its own.

**Revisit when:** People want to explore a map (zoom into a street, follow a vehicle): that needs the Maps JavaScript API, or Map Tiles, with its own handling of pointer input.

### 76. Aircraft near any of a list of airports, one feed each

**Decision:** An aircraft widget can be centred on any of about 130 busy airports, chosen in its header from a list by city that can be searched by city, airport name, code or country. Each airport is its own feed, `aircraft.<IATA code>` (Heathrow, `aircraft.LHR`, by default), 60 nautical miles around it. The list, `AIRPORTS`, is generated from OurAirports' public-domain data by `scripts/airports.mjs` and committed. The old id `aircraft.london` becomes `aircraft.LHR`.

**Why:** People wanted aircraft somewhere other than London. A feed per airport, rather than a position saved on each widget, keeps one poll per place however many widgets and pages show it, reuses the feed's snapshot, timer and page, and gives each airport its own address to share. A fixed list keeps the server from polling anywhere a client names, keeps adsb.lol's load to known places, and lets a search work offline in the browser; a list of major airports covers what people ask for ("show me JFK") with about 14 KB of data. Airports rather than cities, because a city's airports are where the aircraft are, and a code is what people search for.

**Cost:** Only listed airports can be chosen; a smaller one needs a line in the script. Cities with several airports have overlapping areas, so the same aircraft appear in both. `FEEDS` lists only Heathrow's, so the dashboard and the toolbar's menu don't list every airport: they're reached from a widget's header. Each airport someone watches is another poll of adsb.lol every 15 seconds.

**Revisit when:** People want any place (a map to click on, or any airport by code), a radius of their own, or several airports in one widget.

### 77. Aircraft details from a table of types, drawn from their proportions

**Decision:** An aircraft's summary names its airline (from its callsign's first three letters) and its type (from the ICAO designator adsb.lol sends), with the type's typical seats, crew, engines and length from a hand-written table of about 200 common types in the client, and a side view drawn from each type's proportions rather than a picture. On the map aircraft are small top-down outlines (jet, propeller or helicopter) turned to their heading and sized by their length. The summary also has a speed gauge up to each feed's `topSpeed` (1,000 km/h for aircraft) and a compass.

**Why:** adsb.lol sends a type code, a registration, a size category and an altitude, but no names or specifications, and no images. A table of the types that make up nearly all traffic covers what people see, needs no other service or key, and is small (about 15 KB). Pictures of each type would need licences and a consistent style; drawing from a few measurements (length, fuselage height, wing, tail, engines) gives every type the same schematic look, at any size, in both themes, and a new type is one line. A freighter can't be told from its type code, so cargo airlines are marked and their aircraft show no seats.

**Cost:** Figures are typical, not the aircraft's own (seats vary by airline; a 767 may be a freighter flown by a passenger airline). Types not in the table show their code and a generic drawing for their category. The drawings are schematics: close to scale, but not true outlines. Airline codes and types need adding by hand as they come up.

**Revisit when:** People want the actual aircraft's details (age, operator, photos): that needs a registration database such as adsb.lol's or a commercial API.

### 78. Vehicle markers by kind, set by the feed

**Decision:** A `geo_point` may say what kind of vehicle it is (`vehicle`: car, truck, bus, tram, subway, train, boat, ferry, ship or tanker), and the map draws each kind as its own outline seen from above, like the aircraft. The feed decides the kind: the MBTA's from its route, ships from their AIS type code (`aisShipKind()`), the simulated buses as buses.

**Why:** Data for cars, trucks and shipping is planned. A small fixed list of kinds, each with one hand-drawn path, keeps every feed's markers consistent and needs no change to the client for a new feed. The feed knows best what it carries; guessing from labels or speeds in the client would be wrong often.

**Cost:** Kinds outside the list are dropped by `normalize()` and drawn as dots. Sizes are by kind, not the vehicle's real length.

**Revisit when:** A feed carries vehicles that don't fit a kind (bicycles, scooters, emergency vehicles), or knows each vehicle's length.

### 79. Finland's ships and trains from Digitraffic, not its road maintenance vehicles

**Decision:** Two feeds from Fintraffic's open Digitraffic APIs: ships in Finnish waters (AIS positions, with names and types from its vessels list) and trains in Finland (positions, with types and commuter lines from its GraphQL API). Both are polled, like the MBTA and aircraft. Its road maintenance vehicles are left out.

**Why:** Digitraffic is a national agency's open data (CC BY 4.0), with no key, account or daily allowance, and it accepts requests from cloud hosts. It gives real ships and trains for the vehicle markers (decision 78). Polling every 30 s (ships) or 15 s (trains) with `from=` and gzip keeps each request to about 20 KB; Digitraffic also offers MQTT over WebSockets, but polling reuses `pollingSource()` and its timeouts and back-off, and these vehicles move slowly at a map's scale. Trains have no heading in the data, so it's worked out from how each moved. The road maintenance vehicles (snowploughs and gritters, the only road vehicles with positions) have no lasting id and report up to an hour late, so one truck would show several times in different places.

**Cost:** Ship positions jump every 30 s. A train's direction is unknown until it moves. A ship type the AIS data doesn't give is drawn as a cargo ship.

**Revisit when:** Positions need to glide (Digitraffic's MQTT streams), or Digitraffic gives road vehicles a lasting id.

### 80. Sweden's trains from Oxyfi, listed only with a key

**Decision:** A feed of Swedish regional trains from Oxyfi's WebSocket (through Trafiklab), which needs a free key in `OXYFI_API_KEY`. Feeds can now say they need a key (`needsKey`); the server runs one only with its key, and tells the browser which it can run (`keyedFeeds` in `GET /api/config`), so the app doesn't list a feed that would never show anything.

**Why:** Oxyfi streams each equipped train's GPS position every second, which no other open source has for Sweden. A feed in the menu that never fills would look broken, and other copies of the app (on someone's own computer) have no key. A key serves one connection at a time, so the source waits longer after each closed connection (up to 10 minutes) rather than fighting another copy for it.

**Cost:** Only trains with Oxyfi's routers: regional operators, not SJ's intercity trains. Few run at night. Running the feed on your own computer with production's key cuts production off.

**Revisit when:** Trafikverket's open train positions (which need a key too) cover more trains, or Oxyfi allows filters or several connections per key.

### 81. Airlines' tail colours, not their logos

**Decision:** An aircraft's summary shows a small tail fin in its airline's colours, from a hand-written table of about 125 airlines' tail colours, drawn in the app's own style. Regional airlines that fly for bigger ones show whom they fly as, and that airline's colours.

**Why:** A fin in the right colours is how people recognise an airline at a glance, and it fits the schematic side views (decision 77). Logos are their owners' trademarks and would need permission and a source of images; colours are facts about a livery and need neither. adsb.lol gives no operator, so the airline still comes from the callsign; a regional's callsign (ENY, SKW) names the carrier, not the brand on the aircraft, so the summary names both.

**Cost:** The colours are approximate and drawn the same way for every airline (diagonal bands), not the real tail art. Liveries change and need updating by hand. Airlines not in the table, and regionals flying for several brands, show a plain fin.

**Revisit when:** People want real logos: that needs each airline's permission or a licensed logo set.

### 82. A widgets page, with every airport, besides the dashboard's list

**Decision:** `/widgets` lists every live data feed by what it shows (maps, prices, alerts, counts), and then every airport whose aircraft can be watched, with a search box. The dashboard keeps its list of feeds, with **All widgets** linking to the page.

**Why:** The dashboard lists only the feeds in `FEEDS`, which has aircraft for one airport; the other 129 airports could be reached only by changing airport inside a widget. Listing them on the dashboard would bury the canvases, so they get a page of their own, where they come last so the other kinds stay in view. The search uses the airport search the aircraft widgets already have, so a city, code or country finds the same airports in both places. The page opens no connection, as nothing on it changes.

### 83. The airport map is a static image with links, not Google's interactive map

**Update:** Its image is now OpenStreetMap tiles (decision 94); the dots and links are unchanged.

**Decision:** The widgets page's world map is one Maps Static API image, the same kind the map widgets use, with the airports as links placed over it. It isn't Google's Maps JavaScript API. Cities with several airports, and airports too close together at the map's size, share a dot that lists them.

**Why:** The key the app already has is set up for the Static API. The page only needs a picture of the world to point at, not panning or zooming, and the JavaScript API would add a large script and another product to enable on the key. Dots over an image are ordinary links, so they work with the keyboard and screen readers, and they show over a plain background where there's no key. A world map is too small to tell London's three airports apart, or many of Europe's on a phone, so merged dots list their airports rather than hiding all but one.

### 84. A 3D model library as glTF files we generate, reshaped in the browser

**Decision:** People add 3D models from a library of 42 shapes (`MODEL_ASSETS`), stored as glTF 2.0 binary files in `public/models/`. `scripts/model-assets.mjs` builds them with three.js and writes the files itself. A placed model stores which library model it is, its colour, its finish and six reshaping numbers (stretch along each axis, pinch, bulge, twist); the browser reshapes the library's model from them. One WebGL renderer draws every library model on a page, each copied into its own 2D canvas.

**Why:** glTF is the open, widely read format for 3D models, so the files can be downloaded and opened in other apps, and three.js loads them directly. Generating them keeps the library reproducible from code, with no third-party models or licences, and lets a model be changed and rebuilt. Writing the GLB ourselves is a few dozen lines; three.js's exporter needs a browser. Storing six numbers instead of a reshaped mesh keeps each model a few hundred bytes on the server and in every message, lets everyone undo and redo it like any other change, and keeps the library's files shared and cached. A canvas can have 100 models, and browsers allow only about 16 WebGL contexts, so the template models' one renderer each (decision on 3D models) doesn't scale; one renderer drawing into 2D canvases does, and those canvases keep their pictures for thumbnails.

**Cost:** Reshaping is limited to what the six numbers can say: no free-form sculpting or vertex editing, and no uploading your own models. Each model is redrawn on the CPU when its shape changes and copied from the shared renderer whenever it's drawn, so a screenful of large models costs more than one big WebGL view would. The library's pictures and files must be regenerated (two commands) when a model changes.

**Revisit when:** People want to upload their own models (validate and size-limit glTF uploads, store them per canvas), or to sculpt freely (store the mesh, not numbers).

### 85. 3D models stand still, turned by an X, Y and Z orientation

**Decision:** Models no longer turn by themselves, library and template models alike. Each library model stores an `orientation`, three whole-degree angles about x, y and z applied in three.js "XYZ" order, that anyone can change in the model's editor with a turning pad (drag, or the arrow keys) or an X, Y and Z slider each. It's a field of its own, not part of `shape`, and has its own history entry (`model.turned`) and undo label ("turn model").

**Why:** People asked to choose which way a model faces rather than watch it spin, which also makes a canvas calmer and the same for everyone. Three angles are what people expect from 3D tools, fit the sliders directly and are a few bytes to store and send; the pad gives a quick, direct way to turn, the sliders exact angles. Keeping orientation out of `shape` means turning never rebuilds the geometry, only the mesh's rotation, and drawing happens only when something changes, so models cost nothing while nobody touches them.

**Cost:** Euler angles have gimbal lock: with Y at ±90°, X and Z turn about the same axis. The pad turns by changing X and Y, which is not quite turning the model about the screen's axes once it's tipped far. Template models can't be turned.

**Revisit when:** People want free trackball turning that always follows the pointer (store a quaternion and show angles derived from it), or to turn template models too.

### 86. Map trails are kept on the server while a feed runs

**Decision:** Moving markers on map widgets draw a light, fading trail through their earlier positions. The server keeps each position's trail in the feed's buffer while the feed runs (`extendTrail()` in `src/shared/feeds.ts`: one place every 5 seconds at most, up to 12, none older than 10 minutes) and sends it in `feed.snapshot` as compact `[lat, lon, ts]` points; each page then extends it by the same rules as batches arrive. Positions themselves still keep only their latest event.

**Why:** Someone opening a map that others are watching should see where things have been, not wait for trails to grow. Trails apart from the events, as three numbers a point, keep a snapshot far smaller than keeping the events (a feed can have 1000 vehicles); 12 points (a minute for a fast feed, the last few reports for ships) bound it at a few hundred kB for the busiest feed, before compression. Spacing points by time keeps fast and slow feeds comparable.

**Cost:** Trails live only as long as the feed runs: it stops 30 seconds after its last viewer leaves, and nothing is saved, so the first viewer after that, or after a restart, starts with none. Points less than 5 seconds apart aren't kept, so a trail cuts corners a little.

**Revisit when:** People want a longer route, or one from before anyone was watching (keep feeds running, or store positions).

### 87. Aircraft are coloured by airline, in the airline's own colour

**Decision:** On aircraft maps, the eight airlines with the most aircraft each get a colour, and the rest are grey **Other** (`rankGroups()` in `src/client/canvas/markerGroups.ts`). An airline keeps its colour while it stays in the eight. The colour is the first of its tail fin's colours that isn't white, black or grey and has a contrast of at least 2:1 with the theme's card; otherwise the series colour of its slot. The summary shows a flat flag before the registration, from the `country-flag-icons` package (MIT), each flag its own SVG file fetched only when shown.

**Why:** An airline is what people recognise an aircraft by, and its livery colour matches the tail fin the table and summary already show. Eight is the number of series colours; more would make colours that can't be told apart. Sticky colours keep a marker from changing colour when another airline's count changes. Flags drawn by hand would be inaccurate, and emoji flags look different on each system (Windows shows two letters); the package's flags are flat, consistent and small, and loading them one at a time keeps 260 flags out of the bundle.

**Cost:** Two airlines can have similar colours (Lufthansa and Aegean are both navy); the key and the summary name them. Brand colours and series colours can also look alike. Which airlines are coloured depends on what's on the map, so the same airline can be coloured at one airport and **Other** at another. One more dependency, for the client only.

**Revisit when:** People need to tell apart more than eight airlines at once, or the colours prove confusing (fall back to series colours only).

### 88. Flight routes from the VRS standing data, and arrivals estimated, not scheduled

**Decision:** Flights' routes come from the VRS standing data (public domain), fetched file by file from GitHub when first needed and kept a day (`RouteBook` in `src/server/feeds/routes.ts`). A route is shown only when the aircraft is near it (`routeFits()`). A flight number typed on the widgets page is turned into a callsign by the same data, without asking adsb.lol, and opens a feed that follows that one aircraft (`flight.<callsign>`, polled every 30 s). The summary's arrival is an estimate from the distance left and the speed now (`minutesToArrival()`); there are no scheduled or actual times.

**Why:** adsb.lol has no routes of its own (its route lookup was down when tried) and no schedules. The standing data is free, has no key or limit, and covers most airlines' callsigns; fetching only the files a map needs keeps memory small. Crowd-sourced routes go out of date, so checking them against where the aircraft is stops a reused callsign from showing a wrong route. Turning flight numbers into callsigns locally means a search costs none of adsb.lol's daily allowance. Schedules would need a paid or keyed API (AeroDataBox, FlightAware AeroAPI); an estimate from data we already have answers "when does it land" well enough for a map.

**Cost:** About half of a busy airport's aircraft have a route; Ryanair and Wizz Air have none. A route can take an update to appear on an airport's map. The arrival estimate ignores winds and holding, so it can be 10 to 20 minutes out on a long flight. Each followed flight uses an adsb.lol request every 30 s while watched. Depends on GitHub serving the files.

**Revisit when:** People want scheduled and actual times or delays (add a schedule API with its own key, cached per flight per day), or the standing data stops being updated.

**Update:** Distance alone let wrong routes through on long legs, whose allowance is a quarter of their length: TOM16V, a TUI charter callsign the data lists as Exeter to Paphos, was shown with that route while flying Vienna to Manchester, never more than 360 km from it. `routeFits()` now also needs the aircraft's track within 90° of the way to its leg's end, away from the airports (100 km), where it turns. A route flown the other way, or a reused callsign going elsewhere, is left out. The search's **Flight** card still shows the listed route, since it has no position to check until the aircraft is found.

### 89. Boston routes from the MBTA's API, looked up when a vehicle is opened

**Decision:** A Boston vehicle's position carries its trip from the GTFS-Realtime feed (route, direction, the stop it's at or going to). Its route's details (name, colour, destinations, the usual patterns' shapes and stops) come from the MBTA V3 API's route patterns, one request per route, only when someone opens a vehicle on that route (`GET /api/transit/route`), kept a day on the server and for the page's life in the browser. The client picks the pattern the vehicle is on and draws it under the markers.

**Why:** The real-time feed already says where each vehicle is going next, so the summary can name it without timetables. Route patterns give shapes, stops and names in one small request per route, using the same stop ids as the real-time feed. Looking routes up on demand rather than for every vehicle keeps within the API's 20 requests a minute without a key (there are about 170 routes), and keeps the feed's events small. Choosing the pattern on the client keeps the server's answer the same for every vehicle on a route, so it caches.

**Cost:** The first look at a route after a restart can wait a few seconds when many are asked for at once. The pattern is a best guess (by direction, stop and nearness), so a short or unusual trip can show its route's usual line. Only the MBTA's feed has routes: other GTFS feeds would need their own lookup.

**Revisit when:** People want every line drawn on the map at once, or predicted arrival times (the V3 API's predictions; add `MBTA_API_KEY`).

### 90. Finnish trains' routes and times from their timetables

**Decision:** A Finnish train's route, stops and times come from its Digitraffic timetable, fetched when someone opens the train, kept a minute on the server and asked for again every minute while its summary is open. The line on the map runs through every station in the timetable, not the track geometry. Where the train is (its next stop, or the stop it's at) comes from the timetable's actual times. Times show in Finnish time.

**Why:** The timetable has scheduled, actual and live estimated times at every station, so the app can say how late a train is, which nothing else it shows can. One train's timetable is small (about 40 KB), and a minute keeps estimates fresh without asking more than Digitraffic's fair use allows. The track geometry is a 12.7 MB file in Finland's own map projection; a line through the stations, a few kilometres apart, follows the track closely enough at a widget's scale. Times as on the station clocks match what passengers see.

**Cost:** A train's next stop can lag its position by up to a minute, and by more when a timetable is late recording a pass. Between distant stations the line cuts corners. People outside Finland see Finnish times.

**Revisit when:** People want the exact track drawn, or times in their own time zone.

### 91. Aircraft around the person: the device's location, else their network's, stored exactly

**Decision:** "Use my location" centres an aircraft widget on the person: a feed per point, `aircraft.at.<lat>,<lon>`, polling adsb.lol like an airport's. The browser's location comes first; if it's refused or unavailable, the server looks up the visitor's IP address with ipapi.co (`GET /api/locate`). The point is kept to 4 decimal places (about 11 m) and shared like any feed: on a canvas everyone sees it in the widget's name. It's set once, not followed. At most 25 point feeds run at once.

**Why:** People want the aircraft overhead, wherever they are, not only near the hundred-odd airports. The device's own location is the most accurate and involves no third party; many desktops can't give one, so the network's location, usually right to the town, is the fallback. ipapi.co needs no key or account for its free tier and answers over HTTPS; asking from the server keeps the browser talking only to this app, lets answers be kept for a day, and lets a key be added without changing the client. The owner chose exact positions over rounding them, for the best centre, accepting that the location is visible to everyone on the canvas. Following the device as it moves would change a shared widget for everyone, so it's set once.

**Cost:** Anyone on a canvas sees roughly where whoever set it was; the guide says so. Each distinct point is its own feed, so people near each other don't share polls, and every running point spends the same adsb.lol quota as the airports; the cap of 25 bounds that, at the price of a 26th point waiting. The visitor's IP address goes to ipapi.co (not stored here or logged). ipapi.co's free tier is about 1,000 lookups a day for the server's address and refuses shared cloud addresses sooner, so the fallback may fail on Railway until `IPAPI_KEY` is set; it couldn't be tried from the development sandbox, which ipapi.co also refused.

**Revisit when:** The fallback is refused often (set `IPAPI_KEY`, or use an offline IP database), people ask for the map to follow them (on widget pages only), or many people use nearby points (round them to share feeds).

**Update:** Deployed, the fallback answered 404 on production, most likely ipapi.co refusing Railway's address as it had the sandbox's. Superseded by decision 92.

### 92. Network locations from DB-IP's free database, kept on the server

**Decision:** When the device can't give its location, `GET /api/locate` looks the visitor's address up in DB-IP's free "IP to City Lite" database instead of asking ipapi.co. The server downloads it (about 130 MB) into `<DATA_DIR>/cache/` and replaces it monthly, holds it in memory, and credits "IP Geolocation by DB-IP" under every **Use my location** button, as its CC BY 4.0 licence asks. The cache folder isn't backed up.

**Why:** ipapi.co's free tier didn't answer from Railway (decision 91), so the fallback failed for everyone. ipinfo.io Lite, the other free service considered, gives only an address's country, too coarse to centre a map. A paid service would work but costs money and still sends every visitor's address to a third party. A database on the server answers in microseconds, has no quota, needs no key or account, and no address leaves the server. DB-IP's Lite file has city coordinates, is free for commercial use with credit, and is downloadable without an account; MaxMind's GeoLite2 needs an account and a licence key.

**Cost:** About 130 MB of memory and of the volume, a monthly 60 MB download, and a new dependency (`mmdb-lib`). Places are a city's coordinates, so less precise than a paid service's. The first deploy to an empty volume answers 404 until the download finishes. The credit takes a line under the button.

**Revisit when:** Memory gets tight (read the file from disk instead of loading it), DB-IP changes its terms, or people find the city-level guesses too rough.

### 93. A map summary is a slider with controls, not a swipe with dots

**Decision:** A vehicle's or aircraft's summary steps through the points with a bar at its top (**‹**, a rail to click or drag along, "3 of 41", **›**) and slides like a carousel: the neighbouring points' summaries are drawn either side, out of view, so a drag moves the row 1:1 and the next one comes in beside it, snapping on release past a quarter or on a flick (`useSlider()`, `SliderBar`). It has one layout on every screen, the phone's: an aircraft's drawing beside its name, and the type's seats, crew, engines and length in a container that expands from the type's name.

**Why:** The swipe with only dots (PRs #113–#115) had nothing to show it could be swiped, nothing to click with a mouse, and content that drifted at 60% of the finger and faded in, so it felt like a nudge rather than a page turn. Seven dots couldn't say where you were among 41 vehicles. Two layouts (the drawing and figures after the route on a computer) meant slides changed shape between screens and the figures took room most people didn't need. Showing the next summary while dragging, visible buttons and a position you can jump along are what people expect from a slider.

**Cost:** Each open summary renders three points' details instead of one. The bar takes 16 px more height than the dots.

**Revisit when:** Summaries get heavy enough that rendering the neighbours shows in `npm run profile:renders`, or a feed has thousands of points and the rail is too coarse to pick one (add search to the summary).

### 94. Map tiles from OpenStreetMap, served by CARTO, instead of Google's images

**Decision:** Every map (map widgets, the route map in a vehicle's summary, the widgets page's world map) is drawn from CARTO's basemap tiles of OpenStreetMap data, Positron in the light theme and Dark Matter in the dark, as 256-pixel tiles at double resolution, under the positions the canvas draws. No key is needed, so `GOOGLE_MAPS_API_KEY` and `googleMapsKey` in `GET /api/config` are gone. Each map credits "© OpenStreetMap contributors © CARTO" at its bottom right. This replaces decisions 75 and 83's Google Maps Static API images.

**Why:** The owner asked for an open map instead of Google's. Tiles need no key, account or billing, so maps show for everyone, locally too, rather than a grid without a key. Tiles come at every whole zoom and are scaled between them, so a map fits its positions exactly instead of zooming out to a whole level, and panning or resizing fetches only the tiles that are new, which the browser caches. CARTO's styles are muted like the Google styles were, and have a dark version; OpenStreetMap's own tile servers have neither a dark style nor room for an app's traffic under their usage policy.

**Cost:** Tiles come from a third party, which sees visitors' addresses and the areas they look at, as Google did. CARTO's basemaps are free under fair use without an account; heavy use would need their paid plan or another tile host (any `{z}/{x}/{y}` URL in `tileUrl()` works). Between whole zooms tiles are scaled, so labels are slightly larger or smaller than designed. The credit must stay visible, which takes a corner of every map.

**Revisit when:** Traffic grows past fair use, CARTO changes its terms, or people want maps they can pan and zoom themselves (a tile library such as MapLibre).

**Update:** On 25 September 2026 CARTO stopped serving raster tiles without a key, sending an "API key required" tile instead, so maps showed that. The app now uses a CARTO basemaps key, `CARTO_API_KEY`, one for production and a separate one restricted to `localhost` for development. The key reaches browsers through `GET /api/config` and is in every tile's address, so it's public: CARTO's website restrictions protect it. Without a key, maps show their own grid rather than the notice.

**Update:** Maps now use CARTO's vector basemaps (the same Positron and Dark Matter styles) drawn with MapLibre GL JS, as CARTO recommends: fewer requests than raster tiles (one 512-pixel vector tile covers four raster ones, and the style, sprites and fonts are shared), and labels drawn at their designed size at every zoom instead of scaled between whole ones. Because a canvas can hold many maps and a browser allows only about 16 WebGL contexts, one MapLibre map off screen draws every map in turn and copies each picture into the map's own canvas, as the 3D models do (`vectorMap.ts`). MapLibre and its worker, about 450 KB compressed, load only when a map is shown. The maps stay pictures, not maps people can pan themselves; that's now a smaller step. Cost: maps draw one after another, so a canvas full of maps fills in over a second or two, and a browser without WebGL shows the grid.

### 95. Maps zoom and pan, and going to a vehicle fits it and its route

**Decision:** Every map widget has **−**, **+** and **Fit** buttons. On a widget's own page the wheel, a pinch and a double-click zoom it too, and a drag pans it. On a canvas the wheel and an unzoomed drag keep moving the canvas and the widget, and a map pans by dragging only once it's been zoomed. Going to a vehicle (on the map, in its summary or from the table) fits the map to it and its route, an aircraft's airports or a transit vehicle's line; one without a route keeps the zoom and is only brought into view. A person's zoom is their own: not saved or shared.

**Why:** The owner asked for zoom, then for going to a vehicle to show where it is and where it's going. A map's automatic fit shows everything but can't show a street, and a busy map (hundreds of MBTA vehicles) hides a single route in the crowd. The vector basemap (decision 94) draws any zoom crisply, which made zooming worth having. Keeping the canvas's own gestures on a canvas means nothing people already do there changes until they zoom a map.

**Cost:** On a canvas a zoomed map's drag pans it, so the widget then moves only by its top row. A vehicle without a route is never zoomed into, so going to one at a whole-region zoom shows it small. The zoom isn't saved, so a reload or switching to the table and back starts from the fit again.

**Revisit when:** People want to keep a map's view (save it with the widget), or want the wheel to zoom a map on a canvas.

### 96. A canvas opens with the Select tool, not Comment

**Decision:** A canvas page starts with **Select** chosen. Comments are added by choosing **Comment** in the toolbar (or **C**), which stays chosen until **Escape** or another tool; **Escape** goes back to **Select**. The comments panel's hint says so.

**Why:** The owner asked for it. With canvases full of widgets, maps and models, the first click is usually to look at or move something, and with **Comment** chosen it opened a comment box instead, and clicking a map with **Comment** chosen added a comment rather than opening a vehicle.

**Cost:** Adding a comment takes one more step the first time on each canvas. New people may not find **Comment** straight away: the hint and the welcome note point to it.

**Revisit when:** Canvases are mostly for reviewing, where commenting is the main thing people do (remember each person's last tool, or choose per canvas type).

### 97. Tools down the left, and a second bar for what they change

**Decision:** The canvas's tools are a vertical bar down the left of the canvas, with **Undo** and **Redo** under it, like Miro's. What the chosen tool or the selection can change (a note's colour, a widget's feed, a model, a diagram's actions, **Arrange** and **Delete**) is in a second bar, `ContextToolbar`, at the bottom centre (the top on narrower canvases), shown only when there's something in it. It stays in that one place rather than following the selected item.

**Why:** The owner asked for it, after Miro. One bar holding the tools and every option had grown crowded and needed two rows on phones. A vertical bar fits the six tools at any width, and an options bar that appears only when it has something leaves the canvas clearer.

**Cost:** The options aren't beside the item they change, as Miro's are: the eye travels from the selection to the bar. On a short screen (a phone on its side) the tools and undo scroll. Choosing a note colour with the **Select** tool and nothing selected has no visible control, though **1** to **6** still set new notes' colour.

**Revisit when:** People miss the options next to the selection: place the bar above the selected item, moved by `render()` in `InfiniteCanvas.tsx` like the thread card beside a pin.

### 98. Checklists are stored items, and ticks are their own message

**Decision:** Checklists are a kind of canvas item like sticky notes: added with the **Checklist** tool (**L**), stored per canvas (`ChecklistStore`), written in with one input per task, where Enter starts the next task. A tick is `checklist.tick` (one task, one value); `checklist.update` sends the title and the whole task list but leaves existing tasks' ticks alone. The checklists the demo, solar system, ceramics and workshop canvases showed as fixed examples became stored checklists, seeded once per canvas under their placement's id, so the test content generator's pins on them still land.

**Why:** The owner asked for checklists that can be added and edited, where writing five action points makes five boxes. Ticks were only on each person's screen; a checklist is shared work, so they're saved. A separate tick message lets two people tick different tasks at once without one overwriting the other, and makes undoing a tick undo only that tick.

**Cost:** The template's checklist is now editable and deletable by anyone, like the rest of what people add; deleting it doesn't bring it back (the canvas is marked seeded). Concurrent writing in one checklist is last-save-wins for the list, as with notes. The height is estimated from character counts, not measured, so a task in wide letters can be clipped at three lines.

**Revisit when:** People write long checklists together at the same time (merge per task), or want to reorder tasks by dragging, assign them, or give them due dates.

### 99. A highlighter, drawn as stored strokes

**Decision:** The **Highlighter** tool (**H**), as in Miro, draws freehand lines in six bright colours and four sizes, see-through so what's under them shows (multiplied on the light theme, like ink). Each line is a stored item like a sticky note (`StrokeStore`, `stroke.create`), sent once when the pointer is let go, simplified to at most 1,000 points, with its points relative to its box so moving it changes only `x` and `y`. Sizes are screen pixels, saved as world units at the zoom it was drawn at. While the tool is chosen, a press anywhere on the canvas draws, over items too; two fingers still pinch. Comments aren't pinned to strokes.

**Why:** The owner asked for a highlighter like Miro's, with sizes and colours. A stroke as its own item gets everything items have for free: realtime, layer order, undo, history, delete, the map and thumbnails. Sending the finished line, not every point as it's drawn, keeps messages and saves few and the rate limit untouched; the drawer sees their line at once (`StrokePreview`). Keeping the thickness as it looked on screen is what people expect from a pen.

**Cost:** Others see a line only once it's finished, not as it's drawn. A line's shape can't be edited (decision 100 added an eraser that cuts it into new lines). Many short strokes are many items (up to 2,000 a canvas), each its own SVG.

**Revisit when:** People want to watch each other draw (send points as they go, as cursors do), a partial eraser, a pen that isn't see-through, or shapes; or canvases near the limit get slow to draw (draw all strokes into one `<canvas>`).

### 100. An eraser that cuts strokes into new ones

**Decision:** The **Eraser** tool (**E**), in three sizes, rubs out the parts of highlighter lines it passes over. The browser shows the cut as it rubs, but sends only the eraser's path and radius once (`stroke.erase`); the server cuts the strokes with the same code (`eraseStroke()` in `src/shared/stroke.ts`), deletes each stroke cut and adds the pieces left as new strokes, all in one `strokes.change`. Undo swaps them back (`strokes.swap`).

**Why:** The owner asked for an eraser that rubs out part of a line. Sending the path, not the pieces, keeps the server the source of truth: it cuts what's on the canvas when the rub arrives, so a line someone else moved meanwhile is cut where it is now. New strokes for the pieces, rather than strokes whose points change, keep a stroke's shape fixed, so everything built on that (the box, moving, undo of moves) stays as it was, and undo is bringing back deleted strokes, which the server already keeps for a day.

**Cost:** Each erase replaces whole strokes, so a rub across a long line sends the whole line's pieces again, and every cut adds strokes towards the 2,000 limit. Undoing an erase after someone else moved one of its pieces brings back the original line where it was. The eraser rubs out only highlighter lines.

**Revisit when:** People want to erase other things, or strokes become editable in place.

### 101. A canvas's background, grid and snap to grid

**Decision:** **Background and grid…** in the ⋯ menu on a canvas's page sets three things stored on the canvas: its background (the theme's default, white, five greys, black, or six light colours, fixed lists in `CANVAS_BACKGROUNDS`), its grid (dots, lines or none) and **Snap to grid**. One `canvas.options` message changes any of them, for anyone who can rename the canvas; each change is undoable and recorded in its history. Snapping puts an item's top left on the 24-pixel grid when it's dragged or added, and makes a resized widget or model a whole number of grid squares, done in the browser (`World.place()`, `World.size()`); the server stores whatever position it's sent.

**Why:** The owner asked for canvas-level options in the ⋯ menu. They belong to the canvas, not to each viewer, so everyone sees the same board, as in Miro and FigJam. A short list of colours keeps every choice readable, with a grid and captions that suit it, instead of any colour. Snapping in the browser keeps it a matter of where the item is dropped, like any move, so undo, history and other people's views need nothing new.

**Cost:** A fixed colour is the same in light and dark themes, so a dark-theme viewer can get a white canvas. The server doesn't enforce snapping, so items placed before it was turned on stay where they were until moved. Comment pins and highlighter strokes don't snap.

**Revisit when:** People want any colour, a per-person view (their own grid), or a finer or coarser grid.

### 102. Furniture with a material for each part

**Decision:** The model library has a **Furniture** group (an armchair, a sofa, a dining chair, a bar stool, two tables, a floor lamp and a bed). Each piece lists its parts (`parts` in `MODEL_ASSETS`: a frame, legs, a seat cushion…), and a model stores a material for each (`materials`: part id to an id in `MODEL_MATERIALS`, 24 materials in five groups: wood, metal, fabric, leather, stone and lacquer). Each part is a primitive of its own in the .glb file, its glTF material named by the part's id; the browser joins them into one geometry with a group per part, and draws each group in its part's material. Furniture has no colour and finish in the editor; a list of parts, each opening a choice of materials, takes their place.

**Why:** The owner asked for furniture whose frame, legs and seat cushion can each be a different material. A fixed list of named materials, rather than a colour and finish per part, keeps the editor short (one choice per part, not two), keeps combinations that look like real furniture, and gives each a name for the editor and History. Parts named in the file, rather than vertex ranges in code, keep the models readable by other 3D apps, which see each part as its own material. One geometry with groups lets the existing reshaping stretch and twist all the parts together, so they stay joined.

**Cost:** Materials are a colour and how shiny it is: no wood grain or weave, since the models have no texture coordinates. Any part can be any material, so velvet chair legs are allowed. Material ids are stored, so a material can't be renamed or removed without an upgrade step. The furniture is simple and stylised, not any real product.

**Revisit when:** People want textures (grain, weave, marble veining), their own colours for a part, or furniture uploaded from elsewhere.

### 103. Exploding a model into its pieces

**Decision:** A model can be pulled apart into an exploded view: **Explode** in the model editor sets `explode`, from 0 (together) to 1, stored on the model. Its pieces come from its geometry, in the browser: each part (a glTF primitive, one material) split into the bits that don't touch (`findPieces()`, joining triangles' corners and vertices at the same place). Each piece moves away from the model's centre in proportion to its distance from it, then the whole is fitted back into its frame. Pieces at the centre move up and down instead. A change is recorded in History as a reshaping.

**Why:** The owner asked for an explosion based on submeshes and materials, with a distance to control. Parts give the materials; splitting them into the bits that don't touch gives a chair four legs rather than one leg piece, without the library having to name every piece. Moving pieces in proportion to their distance keeps the layout recognisable, as in assembly drawings. Finding pieces from the geometry needs nothing new in the .glb files, works for every library model, and costs a few milliseconds once per model. (Fitting back into the frame, as first built, made the pieces shrink as they spread: see decision 105.)

**Cost:** Pieces that overlap without sharing a vertex (a cushion resting on a frame) count as separate, and pieces that are joined count as one, whatever they look like. Pieces only move straight out; there's no choice of direction or of which pieces move. One-piece models come apart by faces instead (decision 104).

**Revisit when:** People want to explode along one axis, pick pieces to move, animate the explosion.

### 104. One-piece models explode by their faces

**Decision:** A model that is a single piece (most basic shapes, the polyhedra, the knots) comes apart into its faces when exploded, rather than not at all. A face is grown across shared edges from a first triangle, taking in its neighbours that face within 40° of it, by their own normal or their shading normals (`findFaces()`). The vertices faces share are copied, one per face, so each face moves on its own, and the faces are drawn double-sided. The editor says "6 faces" rather than "6 pieces".

**Why:** The owner asked for basic shapes to explode by their faces. Growing faces by angle gives exactly the sides of flat-sided shapes (a cube's 6 squares, a dodecahedron's 12 pentagons, a pyramid's 5) without naming them in the library, and still something sensible for curved ones. Comparing with the face's first triangle, not each neighbour, stops a smooth surface from becoming one face that turns all the way round. Checking the shading normals too keeps smooth surfaces whose triangles zig-zag (the twisted column: 642 faces from the triangles alone, 22 with both). Copying shared vertices only while exploded keeps unexploded models exactly as before. Thin faces seen from behind would vanish, so both sides are drawn.

**Cost:** Curved surfaces come apart into irregular patches whose edges follow the mesh's triangles, and tubes into many small ones (a spring into 365), which looks shattered rather than taken apart. Only one-piece models use faces: a model of two or more pieces moves them whole.

**Revisit when:** People want curved shapes split cleanly (by the mesh's own rows and columns), a choice between pieces and faces, or a limit to how many patches a tube makes.

### 105. Exploded models spill out of their frame

**Decision:** An exploded model is drawn bigger than its frame, by as much as its pieces spread (`grow`, from `explodePositions()`), centred on the frame, so its pieces stay the size they were together. The frame, which is what's selected, moved, resized and stored, doesn't change, and the drawing outside it lets the pointer through.

**Why:** The owner asked that parts not shrink to fit the model's space. Fitting an exploded model into its frame shrank its pieces to between 40% and 60% of their size at 100% (a dining chair's to 47%), which made the explosion read as the model getting smaller rather than coming apart. Growing the drawing instead of the frame keeps the stored size and layout untouched (nothing to save or undo, and other people's canvases don't change shape), and keeps exploding a pure look that can be turned back to 0.

**Cost:** An exploded model can cover its neighbours, and parts of it lie outside its frame, so clicking them doesn't select it. Fit and the minimap use the frame, so they can cut off its spilled edges. At 100% the drawing is 1.7 to 2.5 times the frame's side, so very large models at a high zoom reach `MAX_DRAW_SIDE` sooner and soften.

**Revisit when:** People want to pick an exploded model by its pieces, or want Fit to include them.

### 106. Times on the 24-hour clock, with their time zone

**Decision:** Every clock time the app shows is on the 24-hour clock ("14:05", never "2:05 PM"), whatever the browser's language, and names its time zone: after the time where it stands alone ("around 18:40 GMT", tooltips such as "10 Dec 2026, 14:05:09 GMT"), and once in the heading where a column or list repeats it (**Lands GMT**, **Times in EET**). Times are in the viewer's own zone, except a transit trip's, which are in the route's, as on the station clocks. All of it goes through `clock()`, `clockSeconds()`, `dateTime()` and `zoneName()` in `src/client/time.ts` (`hourCycle: "h23"`, `timeZoneName: "short"`).

**Why:** The owner asked for it. A canvas is shared across time zones, and some times aren't in the viewer's zone at all (a Finnish train's), so a bare "14:05" can be read wrongly. The 24-hour clock is shorter and unambiguous.

**Cost:** Zone names come from the browser and its language, so they vary: "EST" in American English, "GMT-5" in British English, and "GMT+5:30" where there's no common abbreviation. Relative times ("5 minutes ago") are unchanged.

**Revisit when:** People want to choose 12-hour times, or a zone other than their own.

### 107. Swedish trains' routes and times from Trafikverket

**Decision:** An Oxyfi train's route, stops and times come from Trafikverket's open API, by the train number and departure date in Oxyfi's message, shown exactly as a Finnish train's (decision 90), in Swedish time. It needs a free key in `TRAFIKVERKET_API_KEY`; without it Oxyfi's trains carry no journey.

**Why:** Oxyfi sends only positions and train numbers. Trafikverket is the national source for Swedish train timetables, with scheduled, estimated and actual times at every station, and its train numbers are the public ones Oxyfi sends. Making its announcements into Digitraffic's row shape lets the same code (`journeyRoute()`) build the route, so both countries behave the same.

**Cost:** Another key to keep. Trafikverket wants the key inside each query, not in a header. The station list is about 1 MB, fetched once a day. The format was written from Trafikverket's documentation and checked first in production, so a field it names differently shows as no route until fixed.

**Revisit when:** Trafikverket changes its schema versions (`TrainAnnouncement` 1.9, `TrainStation` 1.5), or Oxyfi's train numbers stop matching Trafikverket's.

### 108. Aircraft in 3D: a widget view, drawn by the shared renderer

**Decision:** Aircraft feeds (an airport's, a point's, the simulated ones) get a third view, `3d`: each aircraft as a primitive model at its position and altitude over a ground disc, with a line to its shadow and a trail. It's a widget view like Map and Table, offered by `viewsFor()` (a feed's kind's views, plus `3d` for `isAircraftFeed()`), so it works on canvases and widget pages alike. It's drawn by the page's one WebGL renderer (`glRenderer.ts`, taken out of `modelScene.ts`) into the widget's 2D canvas. Heights are exaggerated so 40,000 ft stands 40% of the scene's radius high, and the view says by how much. Trail points carry the aircraft's altitude, and the view keeps 5 minutes of trail of its own.

**Why:** A view rather than a new widget kind reuses everything a widget has (its feed, header, page, saving, undo). Views were by kind only; altitude is only meaningful for aircraft, so the exception is one function. Browsers allow about 16 WebGL contexts per page, and canvases already have library models sharing one. At true scale, airliners 10 km up over a 111 km circle are indistinguishable from cruising to landing. A minute's trail (the map's) is shorter than a model at this scale.

**Cost:** A feed-specific view. The trail tuple has an optional fourth element, which older clients ignore. Models are one shape for every type for now, and exaggerated heights are not to scale. The long trails are the page's own, so they start short when the view opens.

**Revisit when:** models per type (from `aircraftShapes.ts`) or terrain under the ground are wanted, or another feed has heights (drones, balloons).

### 109. Videos are links, played from their sites, not uploads

**Decision:** A video on a canvas is a link to YouTube, Vimeo, Loom or Google Drive, or an https link to a video file, and nothing else (`parseVideoLink()` in `src/shared/video.ts`, checked again by the server). The server stores only the link, in a canonical form. Each browser shows the site's still picture and a play button, and loads the site's player (an iframe, or a `<video>` for a file) only when that person presses play. Playing isn't shared. Uploading videos isn't offered.

**Why:** Links cost nothing to store or serve, and the sites handle formats, bandwidth and phones. Uploads would mean growing the single Railway volume without limit, a nightly backup that packs every file into one JSON bundle in memory (`GET /api/export`), quotas and moderation on an app anyone can use without signing in, and converting files so every browser can play them. A fixed list of sites lets the server refuse anything that isn't a video, so no one can embed an arbitrary page in everyone's canvas; the player's address is built by the app from the video's id, never taken from the link. Loading the player only on play keeps many videos cheap, lets the thumbnail capture a picture (a cross-origin player can't be copied), and keeps iframes, which take every click and drag over them, out of the way of panning. Playing for everyone at once would need each site's player API and a protocol for time.

**Cost:** A Google Drive video plays only for people with access to the file, which the app can't check, so it says so. Vimeo, Loom and files show no picture until played (Vimeo's and Loom's need a request to their APIs). Videos a site doesn't allow on other websites show the site's own error. Iframes' `sandbox` allows scripts with same-origin storage, which the players need.

**Revisit when:** people need to share videos they can't put anywhere else (then object storage with signed uploads, not the volume, and a backup of its own), want to watch together in step, or ask for another site.

### 110. AI assistants read canvases through a stateless, read-only MCP endpoint

**Decision:** The server answers the Model Context Protocol at `/mcp` (`src/server/mcp.ts`), with three read-only tools: `list_canvases`, `get_canvas` and `search_comments`. It uses the official SDK's Streamable HTTP transport, stateless: a new server per `POST`, JSON answers, no sessions, `GET` and `DELETE` refused. It needs no sign-in, returns nothing `/api/canvases` and `/api/threads` don't already serve (people online as a count, not names), and is rate limited per visitor (`mcp`, 60 a minute).

**Why:** Claude, ChatGPT, Cursor and VS Code all connect to remote MCP servers, so one endpoint works with all of them, where a REST API with OpenAPI would need setting up for each, and none can use the WebSocket API. Stateless fits a single instance with nothing to clean up after a client goes away, and survives restarts. Read-only first because the data is already public, so it adds no new exposure, while writing needs to know who is writing: names are typed freely unless someone signs in, and an open write endpoint would let any assistant post as anyone. The SDK keeps up with the protocol's versions and checks arguments, which a hand-written JSON-RPC handler would have to track.

**Cost:** The SDK brings its own dependencies (Express, Hono, Ajv and others, used by parts this server doesn't load) and `zod`. Assistants read text anyone wrote, so a comment can try to steer them; the tools say to treat it as data, which assistants may not honour. Large canvases are capped at 200 threads per answer. Live widget values aren't readable.

**Revisit when:** people want assistants to comment, resolve or add notes (done with personal access tokens: decision 112), canvases become private, or assistants need server-sent notifications (then sessions and `GET` streams).

### 111. Extracted parts and pieces are the library model with one part or piece shown, laid out by the browser

**Decision:** Taking furniture apart (**Extract parts**, `model.extract`) replaces the model with one model per part, each the same library model with `part` set: drawn with only that part's triangles, fitted to its frame. A part made of several separate pieces (a stool's legs) comes apart the same way (**Extract pieces**), each with `piece` set, numbered in the order the browser finds the pieces; the library lists each part's count (`ModelPart.pieces`), checked against the files by a test, so the server can validate a request without the geometry. No new geometry is stored. The browser works out each part's frame from how the model looks (`partPlaces()`, `layoutParts()`) and the server checks every part is there once and makes them all at once, deleting the whole one; undo is a swap (`models.swap`), as erasing highlighter strokes is. Parts come out side by side, each its size and height, not overlapping where they were, and moved down past other models if they'd cover them.

**Why:** The library's furniture already has its parts as separate glTF primitives with their own materials, so a part is a filter, not a new file: stored models stay a few numbers, copies and backups are unchanged, and a part keeps all the editing a whole model has (materials, reshaping, exploding its own pieces). Only the browser has the geometry, so it places the parts; the server keeps the rules (which parts, the canvas's limit) and makes the change atomic, so undo is one step and others never see half a model. Left where they were, the parts' square frames would overlap and be hard to pick out.

**Cost:** A reshaped model's parts are reshaped on their own, so a pinch or twist applies to each part's height rather than the whole model's, and they can look a little different from before. Only furniture can be taken apart: models without parts (a ringed planet's ring, a one-piece model's faces) can't yet. Piece numbers depend on the order pieces are found in the file, so remaking a model file could renumber stored pieces; the count test catches a changed count, not a reordering. Pieces are named by number, since the library doesn't name them (a stool's "legs" include the plate under the seat).

**Revisit when:** people want to take apart pieces within a part or models without parts, or to bring parts back together.

### 112. Assistants write with personal access tokens, as the signed-in person

**Decision:** A signed-in person (Google or GitHub) makes personal access tokens under **AI access** on the dashboard. An MCP request with `Authorization: Bearer <token>` gets four more tools: `add_comment`, `reply`, `resolve_thread` and `add_note`. They act as the token's account, through `MCP_WRITES` in `index.ts`, which repeats what the matching WebSocket handlers do (rules, saving, broadcast, history, rate limits) without a connection. Tokens are `ccp_` plus 32 random bytes. Only their SHA-256 is stored, in `tokens.json`. Each token lasts 90 days, an account can have at most 10, and they can be revoked at once. A request with an `Authorization` header that isn't a valid token gets 401, not read-only. Comments made this way are ordinary comments by the person, not marked as coming from an assistant.

**Why:** A token is the simplest kind of auth that most MCP clients can send: Claude Code, Cursor, VS Code and Claude Desktop's config all take a header. Tying tokens to signed-in accounts is what makes authorship trustworthy, since signed-in names can't be typed by anyone else (65), so the comment's author is the person who made the token, who can then edit or delete it like any of their own. Typed-name visitors can't get tokens, because nothing proves who they are. A hash is enough to check a high-entropy token, and a stolen data file or backup then can't be used to post. Doing the changes through the same rule functions, `broadcast()` and `record()` keeps one set of rules, live updates and history, and the write tools come in only once a token is checked, so an assistant without one never sees them. A 401 for a bad token makes a revoked or mistyped token visible straight away. Without it, the assistant would just lose its write tools without saying why. A fixed 90 days limits how long a leaked token is useful without asking people to choose.

**Cost:** Two code paths per change (the WebSocket handler and `MCP_WRITES`) must be kept in step. Connectors that support only OAuth, such as custom connectors in Claude's web app, can't send a token, so they stay read-only. Assistant changes aren't in the app's undo, which is each tab's own. Comments don't say an assistant wrote them. People reconnect their assistant every 90 days. `/api/tokens` adds an `Origin` check, the first in the app, because it's the first cookie-authenticated HTTP route that changes something.

**Revisit when:** people want to use the web connectors of Claude or ChatGPT to make changes (then OAuth 2.1 with the MCP authorization spec, on the existing sign-in), readers need to know a comment came from an assistant (a field on `Comment`, shown in the thread), assistants need to edit, delete or move things (more `MCP_WRITES`, each matching a handler), or the two code paths drift (then move each handler's body into a function both call).

### 113. Winds aloft from Open-Meteo, as a slab and streaks at one flight level

**Decision:** The 3D view of an aircraft feed has a **Winds** layer: the wind at one of five flight levels (FL100 to FL390), from Open-Meteo's forecast API, as a see-through slab at that height coloured by speed, with streaks blowing across it. Its map has the same layer, flat: the same colours and streaks (`windLayer.ts`), the same area and grid, and the choice stays when the view changes. The server fetches a 7 × 7 grid over the scene in one request (`WindBook`, `GET /api/winds`), keeps it for an hour, shares it between viewers and stops at 8,000 points a day and 4,000 an hour. The simulated aircraft get made-up winds. Rain and cloud are left out.

**Why:** Open-Meteo gives pressure-level winds as JSON with no key and no GRIB to parse, free for non-commercial use, which this app is (confirmed by its owner, 2026-12-18). Models update hourly at most, so a cached grid per area costs a few hundred calls a day, and browsers never reach Open-Meteo themselves. One level at a time, chosen by the viewer, is readable over the aircraft and the map; a full 3D volume or several slabs would hide them. A slab with vertex colours and streaks moved on the CPU needs no custom shaders and a few thousand interpolations a frame, well within budget, and it uses the same height scale as the aircraft (`sceneHeight()`), so an aircraft at FL340 flies in the FL340 slab. Free sources give rain and cloud only at the surface, not by height, so they would need a separate ground layer.

**Cost:** Open-Meteo's free API is for non-commercial use only, and its terms and limits can change: going commercial means a paid plan or NOAA's GFS (public domain) through our own GRIB pipeline. The grid is coarse (7 points a side, about 40 km apart round an airport, 800 km across Europe), so it shows the general flow, not local effects. The daily budget allows about 160 distinct areas a day; beyond it, the layer says it isn't available. The streaks keep the view redrawing every frame while the layer is on (not with reduced motion).

**Revisit when:** the app becomes commercial (a paid Open-Meteo plan or GFS from NOMADS), the budget is reached often (a finer cache key, or fewer points), people ask for temperature, rain or clouds (temperature is one more variable per level; rain a ground texture from a radar source), or many widgets with winds on the same canvas slow it down (draw streaks only for the widget in view).

### 114. Weather layers behind one layers button: temperature, precipitation and pressure beside the winds

**Decision:** The winds layer (113) becomes one of four weather layers, chosen from a menu behind a layers button next to the zoom buttons: **Winds** and **Temperature** at a flight level, **Precipitation** and **Pressure** at the surface, or **None**. One layer is shown at a time, on the map and in 3D, with its own key. The server fetches a grid per set of variables (`winds`, `temperature`, `surface`: `GET /api/weather`, replacing `GET /api/winds`), with the same cache, sharing and budget as before. Temperature is coloured by how much warmer or colder it is than the standard atmosphere at that level; pressure gets isobars every 4 hPa.

**Why:** Each extra layer was a separate button competing with the zoom buttons, the credit and, on phones, the map itself; one button with a menu keeps the controls the same size however many layers there are, and the menu says what each one shows. One layer at a time keeps the aircraft readable: two see-through colour fields on top of each other can't be told apart. Grouping variables into sets of up to ten keeps every grid at one Open-Meteo call a point, and precipitation and pressure share a grid, so turning between them costs nothing. Temperature at cruise height is about −50 °C everywhere, so a plain temperature scale would be one flat colour; the difference from the standard temperature shows the warm and cold air masses that matter to winds and fuel. Precipitation and pressure are only available at the surface for free, so they lie on the ground in 3D, not at a level.

**Cost:** A grid per set means up to three fetches for one area when someone flicks through every layer, against the same daily budget (about 160 grids a day across all sets). Precipitation is the model's hour, not radar: it misses showers between grid points and comes up to an hour late. The isobars are drawn from a 7 × 7 grid, so they're smooth, not the detailed charts forecasters use.

**Revisit when:** people want two layers at once (pressure's lines over another layer's colours would be the first), the budget is reached often, radar is wanted for rain (a tile source on the ground, not a grid), or clouds are asked for (cloud cover by level is in Open-Meteo, one more set).

### 115. A clouds layer, from cloud cover at the flight levels, sharing the temperature's grid

**Decision:** The layers menu has **Clouds**: the share of the sky that's cloud at the chosen flight level, from Open-Meteo's `cloud_cover_<level>hPa`, in grey, not drawn under 10%. The temperature set becomes `air`: temperature and cloud cover at the five levels, ten variables, fetched together.

**Why:** What pilots and passengers care about is cloud at their height, and Open-Meteo has it by level, so it fits the same slab as winds and temperature, among the aircraft at that height, rather than a ground layer. Ten variables are still one call a point, so adding clouds costs no budget and switching between Temperature and Clouds needs no new fetch. Grey is how clouds look, and as a single-hue scale it reads as "more" without suggesting a temperature or rain.

**Cost:** Cloud cover at a pressure level is the model's estimate from humidity, not an observation: it can show cloud where a satellite picture has none, and it says nothing about cloud type, tops or bases. On the light theme grey is close to the basemap's land, so thin cloud is faint.

**Revisit when:** people want satellite pictures (a tile source on the ground), cloud tops or bases, or low, middle and high cloud together.

### 116. A turbulence layer, estimated from vertical wind shear in the winds grid

**Decision:** The layers menu has **Turbulence** at a flight level: the vertical wind shear there (`windShear()`, the change in the wind to the level above or below, in kt per 1,000 ft), drawn in orange from light at 4 kt per 1,000 ft, moderate at 6 and severe at 9, the usual rule of thumb for clear-air turbulence. It's worked out in the browser from the winds grid the **Winds** layer already fetches. The key says it's an estimate from wind shear, not reports.

**Why:** No free source forecasts turbulence: Open-Meteo has none, and the forecasts airlines use (the World Area Forecast Centres' turbulence grids, the US Graphical Turbulence Guidance) are for aviation users or in GRIB. Most turbulence at cruise is clear-air turbulence round the jet stream, which strong vertical wind shear marks well, and the winds grid has the wind at all five levels, so the layer costs no Open-Meteo calls and no server change. Saying "estimate" on the menu, in the key and in the guide keeps anyone from reading it as a forecast to fly by.

**Cost:** It's a rough guide. The levels are up to 12,000 ft apart, so it averages the shear over that depth and misses thin shear layers; it leaves out the horizontal shear and deformation that better indices (Ellrod's) use, because a 7 × 7 grid is too coarse for them; and it knows nothing of convective, mountain-wave or wake turbulence. The simulated jet stream was made to weaken sharply just above its core at FL340, so the simulated aircraft show a band of light turbulence along it, moderate at its middle.

**Revisit when:** a free turbulence forecast appears (an index from a model's own levels, or GTG data), people ask for Ellrod or another index (needs a finer grid), or pilot reports (PIREPs) are wanted on the map.

### 117. One metric or imperial choice for every widget, metric by default

**Decision:** A **Metric** / **Imperial** switch in a position widget's header sets how distances (km or mi), altitudes (m or ft) and speeds (km/h or mph) show in tables, summaries and the 3D view's hover. It's one choice per browser (`useUnitSystem()`, `localStorage`), not saved with the widget, and choosing it also sets the speed column's unit, which can still step to knots or Mach. Metric is the default; the altitude gauge's column stays scaled in feet whichever is chosen.

**Why:** Units are a reader's preference, like the theme, not something the widget's owner should choose for everyone on a canvas. One switch for every unit is what people expect; the speed column's own stepper stays for aviation's knots and Mach, which neither system covers.

**Cost:** It isn't aviation's own mix (feet and knots with kilometres); people who want that choose imperial and then knots. On a phone the switch is cut to the toggle and the chosen unit (**km** or **mi**), without both words, so the header stays on one row; the choice made on a computer doesn't follow to the phone.

**Revisit when:** people ask for an aviation mix, or for the choice to follow them across devices.

### 118. Aircraft in 3D bank by their reported roll and pitch to their flight path, at true angles

**Decision:** The 3D view tilts each model by its bank and pitch. Bank is readsb's `roll` from adsb.lol, or else worked out from `track_rate` as a coordinated turn. Pitch is the flight path's angle, atan(climb / ground speed), from `baro_rate` (or `geom_rate`). Both are drawn at true angles, not stretched with the scene's heights, and level when unknown.

**Why:** ADS-B carries no pitch, and `roll` only comes from Mode S Enhanced Surveillance replies a radar has asked for, so most aircraft outside Europe don't send it; the turn rate fills many of those gaps. The flight path is the only pitch the data can give. Stretching the angles with **Heights ×N** would match the trails, but across Europe (×30 and more) a gentle descent would stand on its nose.

**Cost:** The nose is drawn a few degrees low (the angle of attack is left out), so an airliner in level flight looks level, not slightly nose up. A climbing model is flatter than its exaggerated trail. Ground speed stands in for airspeed, so in a strong wind the estimated bank is a little off.

**Revisit when:** a feed sends attitude (pitch and roll from the aircraft itself), or people find the flat models confusing beside their trails.

### 119. AI assistants answer with each person's own API key, kept encrypted on the server and out of backups

**Decision:** An **AI assistant** canvas item asks Claude, ChatGPT or Gemini about the canvas, with the asking person's own API key ("bring your own key"). Signed-in people add keys under **API keys** on the dashboard. The server keeps them in `secrets/api-keys.json`, encrypted with AES-256-GCM under `KEYS_SECRET`, bound to the account and provider, never sent back to a browser (only the last four characters), and left out of `GET /api/export`. A key is checked with the provider before it's kept. Each provider's model is an environment variable. Answers are plain text; the conversation is shared with everyone on the canvas.

**Why:** The app is free and public, so a key of its own would let anyone spend its money; with each person's key, whoever asks pays, and the server needs no budget or quota of its own. Keeping keys on the server (not in the browser) means they work on every device and the browser's code never holds one, so a bug in a page can't read it. Encryption with a secret that isn't on the volume means a copy of the volume alone doesn't give the keys away; leaving them out of backups means the public repository's artifacts never hold them, even encrypted. Checking a key when it's added turns a typo away at once, rather than at the first question. Model names change often, so they're settings, not code. Three providers cover what most people have a key for.

**Cost:** Losing or changing `KEYS_SECRET`, or restoring a backup, means everyone adds their key again. The server holds decrypted keys briefly, for each request, so a compromised server could use them: people are told to use a personal key with a spending limit. Each question sends the canvas's content to the provider, which people are told before they add a key. Answers come whole, not word by word. One question is answered at a time per assistant. Only signed-in people can ask, since a typed name could be anyone's.

**Revisit when:** people want to see answers as they're written (stream them), want other data services' keys (the store takes any provider), want an organisation to pay for everyone (a shared key with a budget), or ask about content too big for one request. When storage moves to Postgres (160), assistants go in `items` like the other canvas items, but keys need their own table, still encrypted under `KEYS_SECRET` and still left out of exports.

### 120. Uploaded pictures are kept once by their content, made small in the browser; background pictures are drawn for the app

**Decision:** People add pictures to a canvas from a file (the **Image** tool), by pasting, or by dropping files. The browser opens each one first and sends a PNG, JPEG, GIF or WebP as it is when it's at most 8 MB and 2560 px on its longest side; anything bigger, or any other kind it can open (SVG, AVIF, HEIC), it draws again at most 2560 px as WebP. `POST /api/images` takes the bytes from this site's pages only, rate-limited per address, checks the type by the file's first bytes (never SVG), and keeps the file once under its SHA-256 (`uploads/`, or the `uploads` table with Postgres). The picture itself is an ordinary canvas item (`image.create` with the file's name), so the WebSocket's checks (locked canvases, limits), undo, history and pinned comments work as for videos. Files no picture uses, deleted ones that can still be brought back included, are deleted six hours after their upload. Separately, a canvas can show a **background picture** over its colour: eight landscapes and skies drawn as SVG by `scripts/wallpapers.mjs`, fixed to the view, not uploaded.

**Why:** Uploading separately over HTTP keeps big files off the WebSocket (64 KB messages) while one place, `image.create`, still decides who may add what where. Shrinking in the browser keeps photos from phones (often 5–15 MB) small for storage, backups and everyone who opens the canvas, and converting turns any format into one the server can trust. Naming files by their hash makes pasting the same picture twice, copying a canvas, or copying a picture free, and lets files be cached for good. Refusing SVG and serving files with `nosniff` and a sandboxing CSP means an upload can never run script on the app's origin. Background pictures drawn for the app need no licence or credit, weigh a few kilobytes, and fixing them to the view means they're never redrawn while panning, as a desktop's background stays put.

**Cost:** Uploads go into the nightly backup, which is built in memory, so its size grows with them (at most 200 pictures of 8 MB a canvas, in practice a few hundred KB each). Each person may upload 100 MB of new files a day (decision 121). A GIF is kept as it is up to 8 MB, however large its frames. People can use their own picture as a canvas background too (decision 122).

**Revisit when:** uploads make backups slow or large (stream the export, or keep files in object storage), someone abuses uploads despite the quota.

### 121. A daily upload quota per person, by account or address, kept in memory

**Decision:** Besides the rate limit's pace, each person may upload `UPLOAD_QUOTA_MB` (100 by default) of new picture files in any 24 hours (`UploadQuota` in `src/server/uploadQuota.ts`). A person is their signed-in account, or else their address. Only files the server doesn't already have count, and the totals are hourly, in memory only. Over it, `POST /api/images` answers 429 with how long to wait.

**Why:** The rate limit stops bursts, but at 10 a minute one visitor could still add gigabytes a day, which the volume and the in-memory nightly backup both pay for. Counting bytes rather than files is fair to people who add many small screenshots. Accounts are the only identity the server can trust; a typed name can be anyone's, so without one the address stands in. Keeping it in memory writes no addresses to disk or backups, and a quota is about pace over a day, which a restart (a deploy) only briefly relaxes. Files already stored cost nothing, so pasting or copying pictures is never refused.

**Cost:** People who aren't signed in and share an address (an office, a school) share one quota. A restart forgets everyone's use. It limits what's uploaded, not what's kept: a person who adds 100 MB every day keeps it all, as long as pictures use it.

**Revisit when:** a deploy-and-reupload pattern or many addresses get around it (keep the totals, hashed, in storage), offices hit the shared quota (a larger one for addresses, or ask people to sign in), or storage grows anyway (a quota on what each account keeps).

### 122. A canvas's own background picture is an uploaded file, named in `wallpaper`

**Decision:** **Use your own picture…** in **Background and grid…** uploads a file exactly as pictures on the canvas are (made small in the browser, `POST /api/images`, the daily quota) and sets `wallpaper` to the file's name. `wallpaper` is now one of the app's ids, an `IMAGE_FILE` name, or null; the server checks the file is there, and pruning keeps files any canvas shows as its background. Whether the grid and captions should be light is measured in the browser from the picture itself.

**Why:** One field keeps "one background picture at a time" true by construction, and every reader (copying canvases, undo, history, the AsyncAPI schema) needed one small change rather than a new option. Reusing the upload path gives the same type checks, size limits, deduplication, quota and backups for free. Measuring darkness on the client needs no new stored field and works for files uploaded before; the file is this site's, so its pixels can be read.

**Cost:** The dialog only remembers a picture of its own while it's open or while the canvas shows it: after switching to another picture and closing, choosing it again means uploading it again (it's free then: the file is kept, and a file already there isn't counted against the quota, as long as it's within six hours or another canvas uses it). Until the browser has measured a picture, the grid is drawn as if it were light, for a moment.

**Revisit when:** people want a library of their own backgrounds to choose from (list the files a person uploaded), or a background that scrolls with the canvas.

### 123. Assistants add, change and delete notes, checklists and diagrams through four item tools

**Decision:** An MCP request with a token gets `add_item`, `update_item`, `delete_items` and `restore_items`, for notes, checklists and diagrams. One tool per verb, with `kind` on `add_item` only: the others find the item by its id on the canvas. Fields of another kind are refused, not ignored. Deleting is the usual soft delete, so `restore_items` can bring items back, and `delete_items` and `restore_items` take up to 50 ids, checking all of them before changing any. `MCP_WRITES` repeats each WebSocket handler's rules, saving, broadcast, pinned-comment moves and history, as decision 112 does for comments. Videos, pictures, widgets and models are left for later.

**Why:** This is the first step towards assistants that build on a canvas, not just comment on it (the Canvas Comment project's roadmap). A tool per verb keeps the tool list short for every kind still to come, and an assistant reads ids from `get_canvas` without having to remember what kind each one was. Refusing other kinds' fields shows an assistant its mistake rather than quietly doing less than it asked. Checking a whole batch first means a mistyped id doesn't leave half a change on screen. Notes, checklists and diagrams are plain text and need no uploads, links or feeds, so they come first.

**Cost:** A third copy of these handlers' logic (with the WebSocket path and `addNote`). Batches aren't one undo step, and an assistant's changes still aren't in the app's undo (112). Batches count against the `notes` rate limit item by item.

**Revisit when:** a handler and its MCP copy drift (move each handler's body into a function both call), assistants need videos, pictures, widgets or models, or people want to undo what an assistant did in one step (record a batch id in history).

### 124. Assistants read sizes and ask the server for an empty spot

**Decision:** `get_canvas` gives every item's size, `bounds` (the box around everything, pins included), `otherItems` (AI assistants and the canvas type's fixed items, which take space but can't be changed), and an optional `region` to read one area. A new read-only tool, `find_space`, answers the top left corner of the free spot on the grid nearest to the right of an item, to a point, or to the middle of the canvas, at least one grid square (24) from everything. `findSpace()` (`layout.ts`) tries the target and the spots beside, above and below each item, nearest first.

**Why:** Assistants placed items from positions alone and stacked them on top of each other. Sizes let them reason about space, and leaving the search to the server spares them geometry they get wrong. One rule for what counts as taken (`canvasBoxes()`) serves both. Candidates from items' edges find gaps between items, not only past them, in O(n²) without scanning a grid, and the grid keeps placed items lined up with what people place by hand.

**Cost:** A checklist's height is worked out from its text, as the client draws it, so a change to how checklists are drawn must keep `checklistHeight()` right. Two assistants asking at once can get the same spot: each should ask again after adding. Above 2,000 items it gives up looking for gaps and answers the spot past everything. Strokes and pins don't count as taking space.

**Revisit when:** several assistants work on one canvas at once (claim the spot when it's answered), or canvases grow past 2,000 items (a spatial index).

### 125. Assistants show on the canvas while they work, from the canvas's side

**Decision:** An MCP change by a token's owner, Ada, puts "✨ Ada's assistant" on the canvas: in presence and the dashboard's online list, with a pointer that glides to what it changed and a label saying what it's doing ("adding a note"), and the changed items outlined in its colour for 1.5 s (`items.flash`). The label goes after 10 s and the assistant after a quiet minute. `AgentPresence` (`agents.ts`) keeps it in memory, per canvas and owner. The pointer is an ordinary cursor with an optional `status`, sent as `cursors.move` like robot users'.

**Why:** People couldn't see an assistant working: changes just appeared, and History was the only way to tell who made them. A pointer and an outline show where it's working and what changed, the way multiplayer editors show people. Keeping presence on the canvas side leaves the MCP endpoint stateless (110) and needs no session: each change says who and where. One name per owner, not per client, because a stateless request doesn't carry the client's name. Reusing cursors and presence meant one new message, a label, and outlines drawn in the cursor layer from boxes the server sends, with no change to how any item is drawn.

**Cost:** Two of a person's assistants on one canvas share one pointer. A typed name can look like an assistant's. The outline is drawn from the server's idea of an item's box (a checklist's height worked out from its text), so it's only as right as `checklistHeight()`. The pointer jumps between changes rather than moving like a hand.

**Revisit when:** people run several assistants at once (a name per token, or a client name chosen when the token is made), or assistants need to say what they're about to do before they do it.

### 126. An assistant's last change can be undone, from a copy kept in memory

**Decision:** Each MCP call that changes items (adding, editing, moving, layering, deleting or restoring) keeps a copy of every item it touched, before and after, as its owner's last change on that canvas, for 30 minutes (`LastBatches`). The owner undoes it with **Undo its last change** in their assistant's panel (`agent.undo`), or the assistant does with `undo_last_change`. Undoing goes through the same functions as the tools, so it's saved, broadcast and in History, and it skips any item that isn't exactly as the change left it. `move_items` and `arrange_items` make moving and layering several items one change.

**Why:** Agents make many changes quickly, and the app's own undo is each tab's, so a person had no way to take back an assistant's mistake except by hand. Keeping the copies on the server needs no change to stored data, and a copy can be put back exactly, which history entries alone can't describe. One change per owner per canvas is the simple model people know from undo. Skipping items changed since means undo never overwrites someone else's work. The owner's name is the key because a signed-in name can't be typed by anyone else, so only they can undo it. Grouping by tool call is the natural batch: one request from the assistant.

**Cost:** Only the last change, not a stack. A restart forgets it. Comments, replies and resolving aren't included. History doesn't group a change's entries (the spec's batch id) or mark an undo as one.

**Revisit when:** people want to step back through several of an assistant's changes (a stack per owner), or to see its changes grouped in History.

### 127. Tokens comment, or comment and edit, chosen when they're made

**Decision:** An access token has a `scope`: `comment` (comments, replies, resolving and sticky notes) or `edit` (the item tools too: adding, changing, moving, layering, deleting, restoring and undoing notes, checklists and diagrams). It's chosen under **AI access** when the token is made (**Comment only** is the default) and can't be changed. Tokens saved before scopes load as `comment`. The MCP endpoint registers only the tools a token's scope allows, and says so in its instructions.

**Why:** An assistant that can delete and move things needs more trust than one that can only add comments, and people should choose that, token by token. Two scopes cover the two kinds of assistant people asked for, one that reviews and one that builds, and are easy to explain on one screen. Leaving tools out, rather than refusing their calls, means an assistant never plans with a tool it can't use. Old tokens become `comment` because that's what they were made for: the item tools came after them. A fixed scope keeps a token's power from growing after it's handed to an assistant.

**Cost:** Tokens made in the hours between the item tools (123) and this lose those tools until their owner makes an `edit` token. No finer scopes (deleting without editing, one canvas only).

**Revisit when:** people want a token for one canvas, or to let an assistant add but not delete (a list of tools per token), or OAuth arrives (scopes map to OAuth scopes).

### 128. The canvas's AI assistant changes the canvas with the MCP endpoint's own tools

**Decision:** When asked, the AI assistant on a canvas can comment, reply, resolve, and add, change, move, layer, delete, restore and undo notes, checklists and diagrams, as the person who asked, with their key. It uses the MCP endpoint's tools from one list (`readTools()`, `writeTools()`), offered to Claude, ChatGPT and Gemini through each one's tool calling, tied to the assistant's canvas, at most 25 calls per question. Its answer ends with a line saying what it changed.

**Why:** The assistant could only talk about the canvas; people asked it to do things there, which an agent connected through MCP already could. One list of tools means one set of rules, descriptions and argument checks for both, and every change goes through `MCP_WRITES`: the same history, live updates, presence ("✨ Ada's assistant") and undo. It acts as the asker because they could make the same changes by hand, and their key pays. Tying it to its canvas (no `canvasId` in its schemas, threads checked) stops text on the canvas steering it elsewhere. A cap and a summary line keep a question's cost and reach visible.

**Cost:** Three providers' tool-calling formats to keep up with. Text on the canvas can still try to steer it within that canvas: the instructions say not to follow it, and the person can undo the last step. Each question may cost more: several rounds, each resending the conversation. There's no switch to answer without tools.

**Revisit when:** people want an assistant that only answers (a setting on the assistant), or it should work across canvases, or providers change how tools are called.

### 129. Shapes and text boxes are one item kind with a type

**Decision:** Rectangles, ellipses, lines and text boxes are one item kind, `Shape`, with `type` `rect`, `ellipse`, `line` or `text`, one store (`shapes/<canvasId>.json`), one set of messages (`shape.*`), one layer (`Shapes.tsx`), one set of undo steps and one MCP kind (`shape`, its look in a `style` argument). A shape can change type in place. Every field is plain data with a clear range: colours as `#rrggbb` or null, sizes in world units, where a line's size may be negative. Two new tools add them: **Shape** (S), which adds a rectangle whose type is then chosen in its options bar, and **Text** (T). Selection stays one item at a time, seen only by you, and text uses the app's own font. This is step A of the Canvas Comment project's `spec-design-primitives.md`.

**Why:** Every other item kind took its own type, rules, store, messages, layer, undo steps and history types; a kind per shape would multiply that by four now and more later. With one kind, a new shape is a new `type`, and frames (step C) can be one more. Plain fields are what an agent can write without guessing, and what a later file export would hold. One **Shape** tool with the type in its options keeps the toolbar's keys free: O and L were taken. A line pointing any way as a negative size keeps one shape for both ends without a second point type.

**Cost:** One wide type whose fields don't all apply to every shape (a line has no fill, a text box no outline by default). No copy and paste, rotate handle, multi-select, or dragging out a shape's size yet. Resizing works in the shape's unrotated frame, so a rotated shape's handles don't follow its rotation. Not checked in a browser before it shipped: this session couldn't run the app.

**Revisit when:** a shape needs fields the others don't (then a `type`-specific object), or rotated shapes are common (resize in their rotated frame), or the spec's step B replaces single selection.

### 130. Several items are selected in the browser and changed with one message for them all

**Decision:** Several items of any kinds can be selected at once: Shift + click, Shift + drag for a selection box, or ⌘/Ctrl + A. Moving, lining up, layering or deleting them sends one message for them all: `items.update` (each item's `x` and `y`, `z`, or both), `items.delete` or `items.restore`. The server does each item as its kind's own message (`note.update`, `shape.delete`…, through `handle()`), skipping any that have gone. Each is one step for undo. A plain drag on empty canvas still pans; the selection box needs Shift. Selection is seen only by the person making it. Lining up and spacing out are pure maths on boxes in `src/shared/arrange.ts`, which MCP's new `align_items` uses too. This is step B of the Canvas Comment project's `spec-design-primitives.md`.

**Why:**
- **One message per action:** with one message per item, dragging 50 items would spend 50 of the 60 a burst allows, and would land as 50 separate undo steps.
- **Kinds' own rules:** doing each item as its kind's own message keeps every kind's rules, pinned comments, history and lock checks in one place, so the batch can't drift from them, as `MCP_WRITES` could.
- **Panning:** keeping plain drag for panning keeps what everyone, on every device, already does on a canvas. Shift is the common modifier for adding to a selection.
- **Offsets, not corners:** aligning works on boxes but moves stored points by an offset, so a line drawn upwards, or a highlighter stroke, moves like the rest.

**Cost:**
- **History:** history gets one entry per item moved, not one for the move.
- **Not atomic:** the batch isn't atomic. If some items were deleted meanwhile, the rest still move.
- **No marquee on touch screens:** they have no Shift.
- **Covered items:** while several are selected, their box covers them, so a checklist's boxes or a video's play button need the item selected on its own.
- **Not yet:** copy and paste of a selection, and one step forward or back.
- **Unchecked:** not checked in a browser when first written.

**Revisit when:** history gets noisy from group moves (then one `items.moved` entry with a count), or people ask for a selection box without Shift (then a Hand tool for panning).

### 131. Mentioning an assistant in a comment runs it on the server, as the writer, and it replies as their assistant

**Decision:** A comment or reply that mentions `@Claude`, `@ChatGPT` or `@Gemini` asks that provider to act on its thread, with the writer's own key and as the writer, using the same tools as the assistant's panel. It's told the thread, what it's pinned to and the canvas, and the mentioning comment is the only part taken as a request. It shows as typing in the thread while it works. Its answer is posted as a reply by "Claude (for Ada)" (or ChatGPT or Gemini), naming the model and the person it acts for; the first replies, for a few minutes after release, were by "✨ Ada's assistant", the name its presence has. Usernames starting with "✨ " or like "Claude (for Ada)" are refused, and the writer can delete (not edit) the reply. A mention in a resolved thread reopens it, as the writer. When it can't run, only the writer is told, with an `error` that answers no request, and the comment stays posted. This is step 1 of the Canvas Comment project's `spec-comment-steered-agents.md` (roadmap item 3).

**Why:**
- **Point and ask:** comments are already pinned to items, so a mention says what to change without describing where it is. That's how people ask a colleague, and pen.dev doesn't do it.
- **On the server first:** the built-in assistant needs nothing pushed to it, so this works with no client attached. Outside agents, which MCP can only answer, come in a later step.
- **Its own name:** a reply in the writer's own name would look like the writer answering themselves. Naming the model says which one answered, and "for Ada" says whose key and authority it used. Reserving these names keeps people from posing as an assistant.
- **Reopening:** a mention in a resolved thread asks for more work on it, so the thread shouldn't stay hidden among the resolved ones.
- **No new message:** an `error` with no request id already shows as the banner, to that connection only.

**Cost:**
- **Lost on restart:** a mention being answered when the server restarts is dropped, with no reply.
- **Only the first counts:** a comment can't ask two assistants (changed by 140).
- **Names:** a person who already chose a name starting with "✨ " or like "Claude (for Ada)" keeps it until they change it. The built-in assistant's pointer is "Claude (for Ada)" too, so a person with an agent through MCP and the built-in one working at once shows two pointers.
- **Pins:** it can only change notes, checklists, diagrams and shapes, as the MCP tools can.

**Revisit when:** people want their own agents mentioned (step 3, through MCP). Step 2 added choosing a name from a list after `@`, and **Stop**, which only the writer sees and which drops the reply; what was already changed stays, for **Undo its last change**.

### 132. A person reaches their own agent from a comment by its token's handle, and the agent listens with a long poll

**Decision:** A personal access token can have a handle, one word such as "Cursor", set under **AI access**. When its owner writes "@Cursor" in a comment or reply, the mention waits in memory (`MentionInbox`) for an agent using that token. The agent picks it up with the MCP tool `get_mentions`, which can wait up to 25 seconds for one. It does what was asked, replies, and clears it with `mark_mention` (a reply clears it too). Only the owner's own comments count. While the agent works, the thread shows it typing. This is step 3 of the Canvas Comment project's `spec-comment-steered-agents.md`.

**Why:**
- **Owner only:** a mention makes the agent act with the owner's account and tools, so letting anyone trigger it would let others act as them.
- **A handle, not the token's name:** names are free text ("Claude Code on my laptop") and could start with "Claude", which already asks the canvas's own assistant. One word, unique per person and kept apart from the built-in names, is unambiguous to type and to find.
- **A long poll:** MCP stays stateless and answers requests only. A held request that a new mention wakes gives agents near-real-time pickup, with no sessions, webhooks or outbound requests to secure.

**Cost:**
- **Lost on restart:** waiting mentions are in memory only.
- **Has to be listening:** an agent hears about a mention only when it calls `get_mentions`. Nothing tells the writer whether one is listening.
- **No highlight:** mentions of handles aren't highlighted in comments, as `@Claude` is.

**Revisit when:** agents that can't hold a request open need mentions (then signed webhooks per token), or people want others to mention their agent (then a per-token setting, with the owner's approval).

### 133. Each person picks a model per key, starting on the cheapest; OpenRouter is a fourth provider

**Decision:** Every API key has a model, chosen in **API keys** from a short list per provider (`AI_MODELS` in `src/shared/ai.ts`, with prices), cheapest first. The first is the default: Claude Haiku 5.5, GPT-6 Luna, Gemini 3.5 Flash-Lite, and Claude Haiku 5.5 through OpenRouter. OpenRouter is added as a provider through its OpenAI-style chat completions, and takes any model id it serves. `AI_MODEL_*` now sets only the default for people who haven't chosen.

**Why:**
- **Cost:** the old defaults were each provider's top model (Claude Opus 5.5 at $4 / $20 per million tokens, GPT-6.3 Astra at $8 / $40). Questions about a canvas and small edits work well on the small models, which cost 10 to 80 times less, and the person paying should choose.
- **Per key, not per assistant:** each person pays for their own questions, so the model is theirs to choose, like the key. An assistant on a shared canvas can be answered by different models; each answer names its own.
- **A list, not free text, for the three direct providers:** a typo would only fail at the first question, and the list shows prices. OpenRouter has hundreds of models, so it also takes any id.
- **OpenRouter:** one key for many companies' models, including cheap open ones (DeepSeek, Qwen, GLM), without the app calling each company.

**Cost:**
- **Prices go stale:** the list's prices are copied from the providers (December 2026) and must be updated by hand, with the list itself as models come and go. A dropped model falls back to the default.
- **Smaller models do less:** a long or tricky change may need a bigger model, chosen by the person.
- **OpenRouter models vary:** some handle tools badly; a 400 for tools still answers without them (decision 128), and **Other model…** points to its tool-capable list.
- **@OpenRouter:** the mention names the service, not the model, since the model is each writer's own.

**Revisit when:** providers publish a stable way to list prices (then fetch the list), or people want a model per assistant rather than per person.

### 134. Assistants can move, resize, layer and delete every kind of item, but only add and edit the ones they can write

**Decision:** The item tools (`update_item`, `move_items`, `arrange_items`, `align_items`, `delete_items`, `restore_items`, `undo_last_change`) work on pictures, videos, widgets, 3D models, highlighter strokes and AI assistants as well as notes, checklists, diagrams and shapes (`PLACE_KINDS` in `mcp.ts`). For those six they change only place, size and layer (a stroke: place and layer), through the same `update*()` rules, broadcasts and history as each kind's WebSocket update. `add_item` still adds only notes, checklists, diagrams and shapes. `get_canvas` now lists strokes and assistants, so `otherItems` holds only the canvas type's fixed items.

**Why:**
- **Arranging a board is about everything on it:** "put the picture behind the notes" or "line these up" failed as soon as one item was a picture or video, and the assistant had no way to tidy a canvas people had filled with them.
- **Place, size and layer are the same for every kind:** they need no new rules, only the existing ones without a connection, so the risk is small. A picture given only a width keeps its shape, as when it's resized in the app.
- **Adding needs more:** a picture needs an upload fetched and checked against the quota, a video a link, a widget a feed, a model a library id; each is its own design, left for later.

**Cost:**
- **An AI assistant can be moved or deleted by another:** one answering a question can't be deleted (it would lose the answer), but can be moved.
- **Strokes now take space:** `find_space` steps around highlights, which sometimes marked something rather than sitting beside it.

**Update:** Assistants can add, edit and replace 3D models too (139), videos and widgets (165), and pictures (166).

**Revisit when:** people ask an assistant to draw with the highlighter.

### 135. Aircraft move on between polls by dead reckoning in the browser, and glide to each new position

**Decision:** Aircraft maps and the 3D view draw each aircraft where it should be by now (`src/client/canvas/motion.ts`): from its last position along its track at its ground speed, on a steady turn when it's banked (g·tan(roll)/speed), its altitude changing at its climb rate. When a new position arrives, the marker moves in a straight line from where it was drawn to the new forecast over a second (`GLIDE_MS`). The forecast stops when the widget would say **Paused** (`pausedAfterMs()`). Only aircraft feeds; nothing with reduced motion.

**Why:**
- **No more requests:** adsb.lol allows 500 requests a day per IP without a key, so a 15-second poll can't get faster. Every position already carries speed, track, bank and climb, which is enough to forecast 15 seconds well.
- **In the browser:** the server sends nothing new, and each view works out its own frames, so a slow connection or many viewers cost nothing.
- **A glide, not a jump:** a forecast is never exactly right; a straight-line glide over a second corrects it without the marker teleporting, and the trail stays the positions reported, joined by straight lines.
- **Aircraft only:** buses and trains follow roads and rails, which a straight line cuts across.

**Cost:**
- **Positions shown are estimates** for up to 15 seconds: an aircraft that turns without banking data, or levels off, is drawn a little off until the next position. The table and summary still show what was reported.
- **Frames:** an aircraft map redraws about 30 times a second instead of once per poll (`MOTION_FRAME_MS`), and the 3D view too.

**Revisit when:** a feed sends positions every second or two (then the forecast does little), or the redraws show up in `npm run bench:canvas` with many aircraft widgets on one canvas.

### 136. The 3D view's sky and light follow the real sun, worked out in the browser

**Decision:** The aircraft 3D view has a sky dome round the camera, coloured for the sun's elevation over the scene's centre now (`sunPosition()` in `src/shared/sun.ts`, `skyLook()` in `sky.ts`), with the sun's disc where it really is, stars at night, and the scene's directional light coming from the sun (`SkyDome` in `skyDome.ts`). Always on; no setting.

**Why:**
- **True to the place:** a widget round Tokyo shows night while one round Boston shows day, and the aircraft are lit from where the sun is, so the view says what time it is there at a glance.
- **No requests:** the sun's position is a few lines of maths (the Astronomical Almanac's low-precision formulae, about 0.01°), from the browser's clock, so nothing new comes from the server or a third party.
- **One shader, not a sky library:** a gradient, a glow and a disc, with keyframed colours, is enough at this size, and stays readable behind labels in both themes; three.js's physical `Sky` needs tone mapping the rest of the scene doesn't use.

**Cost:**
- **A flatter home view:** to show the sky from the start, the home view was lowered from 30° to 15°, so the ground's area is more foreshortened and its labels closer together.
- **Not the weather:** the sky is clear whatever the clouds layer says, and there's no moon.
- **The browser's clock:** a wrong clock shows the wrong sky.

**Revisit when:** busy scenes are hard to read from 15°, or the clouds layer should darken the sky.

### 137. Live data feeds can run as their own service, behind the canvas server

**Decision:** The feeds and their lookups (flights, transit routes, weather) can run in a second process, the feeds service (`src/server/feeds/service.ts`), deployed as a second Railway service from the same repository, set up in its Railway settings (Railway no longer lets new services read a config file). With `FEEDS_URL` set, the canvas server keeps one WebSocket to it, mirrors the feeds its canvases want (`RemoteFeeds`), and passes lookups on; without it, it runs the feeds itself, as before. Browsers still talk only to the canvas server, and widgets are still drawn on the canvas. **People online** stays on the canvas server.

**Why:**
- **Widgets' data has little to do with comments:** outside services, keys, polling budgets and caches, and most of the code that changes for reasons of its own. Apart, a stuck or busy feed can't slow the canvas, and a feed fix doesn't restart everyone's canvas.
- **Not iframes:** widgets share the canvas's renderer (maps, the 3D view), selection, undo, pins and MCP tools. Moving only the data keeps all that, where embedding each widget as its own app would lose it.
- **Same repository:** the link's messages and the feeds' types are shared code (`protocol.ts`), so a change to them ships in one pull request, and the canvas server can still run everything for local development.

**Cost:**
- **Another service:** another deploy, its logs, and on Railway's Free plan the last of its 3 services.
- **One more hop:** about a millisecond on the private network, and a mirror of each running feed in the canvas server's memory.
- **A dropped link** freezes widgets until it's back (reconnecting within 30 s at most); lookups answer 503 meanwhile.

**Revisit when:** Feeds need to scale apart from the canvas (several canvas servers sharing one feeds service already works: each opens its own link), or another app wants the feeds, when the service would need its own public API.

### 138. The 3D view shows a weather layer at every height at once

**Decision:** In an aircraft feed's 3D view, **Winds** opens on **All heights**: one body of air from FL100 to FL390, with streaks at every height, blown by the wind there, in a haze that thickens with the wind's speed. Any one level can still be chosen, drawn as before (decision 113). The map, being flat, always shows one level. This replaces 113's "one level at a time" for winds in 3D.

**Why:**
- **The heights belong together:** the question in 3D is where the jet stream is, how deep it is, and who's flying in it, which took flicking through five levels to answer.
- **It doesn't hide the aircraft,** which was 113's reason against it: air under 40 km/h has no haze, and slow streaks are faint, so mostly the fast air shows.
- **No new data:** the winds grid already has all five levels. Between them the wind is interpolated.

**Cost:**
- **Made up between levels:** FL180 to FL300 is 12,000 ft with nothing measured inside it, so a thin jet there would be missed.
- **More to draw:** nine see-through slabs instead of one. Without a graphics card (software drawing), it runs at about two thirds of the frame rate of one level.

**Update:** turbulence, temperature and clouds do the same, asked for once winds had it: the same haze, with still marks in it (puffs for clouds, specks for the others) in place of the streaks, because haze alone doesn't show how high it is. Temperature is coloured against what's usual at each height, as absolute temperatures would show only that it's colder higher up. Precipitation and pressure stay on the ground: their data is for the surface only.

**Revisit when:** it's slow on phones (fewer slabs, `HAZE_SLABS`, or motes, `MOTES`).

### 139. Replacing a 3D model or shape changes the item in place, and assistants can do it too

**Decision:** Putting another library model or another type of shape in one's place is an update of the same item (`model.update` with `assetId`, `shape.update` with `shapeType`), never a delete and an add. Assistants get the same: `add_item` and `update_item` take 3D models (`model`, the library id, and `look`), and a new read tool, `list_models`, gives the library's ids, parts and materials. What a new shape type needs to be seen (a line's box, a fill) is worked out by `retypedFields()` in `src/shared/shapeLook.ts`, sent by the client with the change, and applied by the server only for assistants.

**Why:**
- **What's attached to the item stays:** its comments, layer, place, size and history belong to its id. A comment such as "try something softer here" should still be on the chair after it becomes an armchair.
- **One undo step:** the client's message names every field that changes, so undo sets them all back. If the server filled them in, undo would bring back only the type. For the same reason `model.update` takes `part` and `piece`: undoing a replaced part has to say which part it was.
- **The library as a tool, not in every schema:** about 50 models with parts and 24 materials would be sent with every request to every provider; an assistant asks only when it needs them.

**Cost:**
- **An older client's or another API user's `shapeType` alone** can still leave a shape that's hard to see, as before.
- **Furniture refuses a colour from an assistant** rather than keeping one that doesn't show; the assistant has to try again with materials.
- **Only the library's models:** people's own glTF files would need uploads, checks and a quota, as pictures have.

**Revisit when:** people ask to put their own 3D files on a canvas.

### 140. Assistants mentioned in one thread take turns, and can hand over to each other

**Decision:** A comment can mention several of the built-in assistants. They answer one after another, in the order they're named, and a mention made while one works waits for its turn instead of being refused. Each reads the thread and canvas when its turn starts. An assistant that mentions another in its reply hands over to it: that one gets a turn for the same person, with their key, at most 3 handovers in a row and one per reply. The thread shows who's next, and **Stop** drops the person's waiting assistants along with the working one. This is the first part of step 4 of the Canvas Comment project's `spec-comment-steered-agents.md`.

**Why:**
- **In turn, not at once:** the second assistant is useful because it sees what the first did. Working at once in one thread, they'd answer the same question twice and change the same item.
- **Handing over with a mention:** it's how people do it, everyone in the thread can read what was asked, and it needs no new tool.
- **Limits:** every turn spends the person's own credit. One handover per reply and 3 in a row means one mention leads to at most 4 answers, whatever text on the canvas talks an assistant into.
- **The person's comment stays the request:** the reply that hands over is given beside it, as a colleague's note, so an assistant can't widen what the person asked for.

**Cost:**
- **Lost on restart:** waiting turns are in memory only, like the one being answered.
- **Slower:** three assistants take as long as three answers.
- **Undo:** **Undo its last change** is one per person, so after several turns it takes back only the last assistant's (changed by 143).
- **Not people's own agents:** "@Cursor" picks its mentions up in its own time, outside the turns.

**Revisit when:** people want assistants working side by side (then items need claiming first), or a handover to their own agent.

### 141. The AI assistant is a panel of the app's interface, not an item on the canvas

**Decision:** The AI assistant opens in a fixed panel at the bottom right of the canvas page, from a button under the tools or the `A` key. It was an item drawn in world space (119), added with a tool, moved and resized. Each person opens and closes their own panel; the conversation is still the canvas's, one for everyone. Agents no longer see assistants among a canvas's items, so 134 no longer covers them.

**Why:**
- **It's a tool, not content:** an assistant on the canvas scrolled out of view and shrank as people zoomed, just when they wanted to ask about what they were looking at. A panel stays readable.
- **The canvas holds only the work:** the assistant no longer shows in the thumbnail, the map or "fit", and doesn't take space agents would place items around.
- **Nothing is lost:** conversations keep their stored form, so there's no migration. A canvas that had several lists them in the panel.

**Cost:**
- **Unused fields and messages:** `x`, `y`, `w`, `h`, `z`, `assistant.delete` and `assistant.restore` stay in the data and the protocol.
- **One conversation at a time:** people can't start a second one on a canvas.
- **It covers part of the canvas** while it's open.
- **Comments pinned to an assistant** stay at their point, with nothing under them.

**Revisit when:** people want separate or private conversations on one canvas, or to move or resize the panel.

### 142. An assistant claims the items it's working on, and only other assistants are held back

**Decision:** An AI assistant can hold items on a canvas. While it does, other assistants' item tools refuse to change them and say who has them; everyone sees a dashed outline with its name. The built-in assistants claim by themselves while they answer: the item the comment is pinned to, and whatever they change. An agent with an access token claims the pinned item by picking up a mention, or any items with `claim_items`, and lets go by replying, with `release_items`, or 5 minutes after its last change. This finishes step 4 of the Canvas Comment project's `spec-comment-steered-agents.md`.

**Why:**
- **Turns weren't enough:** 140 orders the assistants in one thread, but two threads, a panel or a person's own agent can still be at the same item at once.
- **Never people:** a claim is an agreement between programs. Someone who sees an assistant doing the wrong thing has to be able to step in at once.
- **A refusal, not a wait:** the tool answers at once and says to leave the item, so an assistant does the rest of its work instead of spending its owner's credit waiting.
- **Per token and per answer, not per person:** Ada's Cursor and Ada's Claude are two workers, though both act as Ada.
- **Claims run out:** nothing says when an agent has crashed.

**Cost:**
- **Lost on restart:** claims are in memory only, like presence.
- **An agent has to be asked, or choose, to claim:** a single change by an agent with a token claims nothing, since nothing says when it's done.
- **Can be renewed for ever:** an agent that keeps changing things keeps its items (at most 50) from other assistants. People can still change them, and revoking its token stops it.

**Revisit when:** people want to take an item back from an assistant, or agents need to claim an area rather than items.

### 143. Each assistant's last change is undone on its own, and what others changed since stays

**Decision:** The last change is kept per assistant instead of per person: "Claude (for Ada)", "ChatGPT (for Ada)", and each access token. **Undo its last change** in an assistant's panel undoes that one's. Undoing puts back only the fields it changed, and only where nobody has changed them again since; the rest of the item stays as it is now. Before, an item anyone had touched since was skipped whole.

**Why:**
- **Assistants work after each other now (140):** with one change kept per person, ChatGPT's turn made Claude's impossible to undo.
- **They work on the same item:** the usual case is a second assistant improving what the first did. With whole items compared, undoing the first would nearly always have skipped it.
- **By field, like the app's own undo:** a person's undo also sets back only what they changed.

**Cost:**
- **Still one change each,** not a history: an answer with several steps takes back only its last.
- **Mixed results:** a blue button with white words, with the blue undone, has white words on grey. That's what was asked, but it may not look good.
- **Agents with a token share a name in the app,** so its panel undoes the latest of theirs, then the next.

**Revisit when:** people want to undo a whole answer at once (done for replies in 145).

### 144. New 3D models are made by Tripo, with each person's own key, and appear on the canvas when they're ready

**Decision:** The AI assistants have a tool, `create_3d_model`, that has a new 3D model made from a description ("an elephant-shaped teapot"). Tripo makes it, with the asking person's own key, kept like their other keys (119). The tool answers at once, and a placeholder with its progress holds the model's place until the file arrives. The file is kept with the uploaded pictures.

**Why:**
- **A service for 3D, not the assistant itself:** a language model can write simple shapes as code, but not a textured object someone would recognise. Tripo takes plain text and gives glTF, which the canvas already draws.
- **The person's own key:** the same rule as for answers. The app would otherwise pay for every model anyone asks for.
- **The assistant writes the description:** it knows the canvas and the conversation, and a fuller description gives a better model. Tripo sees nothing else.
- **Not waiting:** making one takes minutes, longer than an answer may. The task is saved with the model, so a restart or a deploy doesn't lose something that's been paid for.
- **Our own copy of the file:** Tripo deletes its files after about a week.

**Cost:**
- **A second key to set up** before the first model.
- **Its colours can't be changed** in the editor: they're in its textures.
- **Storage:** a few MB for each model, in the nightly backup too. Each person can have 20 made in a day.
- **One supplier:** `modelMaker.ts` is the only file that knows Tripo; another service needs its own three functions there and an entry in `MODEL_MAKERS`.

**Revisit when:** people want to make one from a picture, change one they've made, or the app pays for a few itself.

### 145. An assistant's reply can undo everything it changed

**Decision:** A built-in assistant's reply to a mention has **Undo changes**, for the person it answered, for 30 minutes. It undoes the whole answer: all its tool calls, joined into one change per item, keeping what others changed since (143). The server tells the canvas which replies can be undone (`agent.undoable`), so the button is there only when it does something.

**Why:**
- **The reply is where people judge it:** it says what was changed, next to what was asked. The assistant's own panel can be opened only from its avatar, which leaves the canvas after a quiet minute, or its name.
- **People think in answers, not steps:** "make this a card" can be ten tool calls. Undoing the last of them helps nobody.
- **One change per item:** undone step by step, a button that was added, then styled, then moved by someone would be left behind without its style. Joined, it's either taken away or left as it is.

**Cost:**
- **No redo.**
- **In memory:** a restart forgets them, as with 143.
- **Not every answer:** the assistant panel's answers, and those of people's own agents, have only **Undo its last change**. A stopped answer posts no reply, so it has no button either.

**Revisit when:** people ask for it in the assistant's panel, or want to redo.

### 146. A frame holds what lies inside it; nothing is stored about it

**Decision:** Frames are shapes (`type: "frame"`). An item is in a frame when its middle is inside and it's no bigger; the smallest frame has it. This is worked out from where things are, whenever it's needed, by `src/shared/frames.ts`. Frames are always drawn under every other item, larger ones first. Moving a frame moves what's in it as one change. This is step C of the Canvas Comment project's `spec-design-primitives.md`, which planned a `parentId` on every item kind.

**Why:**
- **What you see is what it holds:** since nothing can hide behind a frame, there's never something in it you can't see, or something that looks inside but stays behind.
- **Assistants get it right without trying:** placing an item inside is enough. With a `parentId`, forgetting it would leave the item behind.
- **No new field on nine kinds of item,** and nothing to keep in step when items are moved, resized, restored, copied or undone.
- **The mover sends every item's place,** rather than the server moving what's inside: undo then puts back exactly what moved, even if the frame was dropped over other items.

**Cost:**
- **A frame picks up what it's dropped on:** items it's moved over are in it from then on.
- **No choosing:** something can't lie on a frame without being in it, or be in it from outside.
- **Overlapping frames** both show under all the items, so it can be unclear whose they are.

**Revisit when:** auto-layout or components need an order or a link that places don't give (then the frame can list its items).

### 147. People can upload their own 3D models, all kept as .glb files

**Decision:** The model library has **Upload**, and 3D files can be dropped on the canvas: `.glb`, `.gltf`, `.stl` and `.obj`, up to 25 MB and 500,000 triangles. The browser makes a `.glb` of the others before sending. The server checks the file and keeps it with the uploaded pictures, under the same daily quota (121). A model's `assetId` is `uploaded-<SHA-256>`.

**Why:**
- **One format kept:** the canvas already draws `.glb` files made to order (144), so uploads share their storage, address, drawing and copying. The server never has to read anyone's STL.
- **Converted in the browser:** as pictures are. three.js has the readers, and a file that crashes one harms only the person who chose it.
- **An id of its own, not `generated-`:** Tripo's models face sideways and are turned; a person's file mustn't be. And the app shouldn't call it made by AI.
- **Checked on the server too:** a file that points to other addresses would make everyone's browser fetch them, and one with millions of triangles would slow everyone's canvas.

**Cost:**
- **Its colours can't be changed,** as with those made to order. An STL is always grey.
- **No `.mtl`, `.bin` or texture files beside the model,** and no Draco or Meshopt compression, which many downloaded models use (added in 148).
- **Storage and backups:** up to 25 MB a model.

**Revisit when:** people want to colour an STL, or ask an assistant to upload one.

### 148. Compressed 3D models are kept compressed, and unpacked when drawn

**Decision:** Models compressed with Draco, Meshopt or KTX2 can be uploaded. The file is kept as it is, and each browser unpacks it with three.js's decoders, served with the app and fetched only when a model needs them. This replaces the limit in 147.

**Why:**
- **Many downloaded models use them,** and people can't always save a model again.
- **Unpacking before upload would undo the point:** files would be several times bigger to store, back up and send, and writing them again can lose materials.
- **Our own copies of the decoders:** nothing is fetched from another company's server.

**Cost:**
- **Up to 250 kB more to download** the first time a canvas shows one, and a moment to unpack.
- **A small file can hold a huge model:** files are checked by what they claim, and their triangles counted again once opened, by everyone who draws them. The server doesn't unpack anything, so one sent past the app's own check is kept, but never drawn.

**Revisit when:** models take noticeably long to show (keep an unpacked copy), or the server has another reason to read models.

### 149. Hidden and locked items are lists on the canvas, not fields on each item

**Decision:** The layers panel hides and locks items for everyone. The canvas keeps two lists of ids, `hiddenItems` and `lockedItems`, changed with one message, `items.flags`. The server refuses changes to locked items from people and assistants alike, in one place (`flags.ts`). A locked item can still change layer, and still moves with its frame. The Canvas Comment project's `spec-design-primitives.md` planned `hidden` and `locked` fields on every item kind.

**Why:** Nine kinds of item have their own type, rules and messages, so fields would mean nine sets of changes, and nine places to forget the check. Lists work for a new kind without more code. Locking is most useful for a background, which people expect to stay in its frame when that's moved.

**Cost:**
- **The whole canvas is sent** when a flag changes: small, but it grows with the lists.
- **Hiding a frame marks what's in it then.** An item dropped there later shows, though its frame is hidden.
- **Anyone can unlock,** so it stops mistakes, not people.
- **Undoing an assistant's change** skips an item locked since.

**Revisit when:** items need other shared settings like these, or canvases with thousands of locked items are slow.

### 150. An uploaded file without colours takes one chosen on the canvas

**Decision:** An uploaded STL, or an OBJ without colours in it, has **Colour** and **Finish** in its editor, like a library model. Its `assetId` says so: `uploaded-plain-<SHA-256>`. This lifts the limit in 147.

**Why:**
- **In the id, not a new field:** the server, the editor, the assistants' tools and copies all ask `hasOwnLook()` about the id already, and nothing stored needs upgrading.
- **The browser decides:** it reads the file when converting it. A wrong answer only means a file's colours aren't shown.

**Cost:** STL files uploaded before this stay grey until they're uploaded again.

**Revisit when:** people want to colour a `.glb` that has no materials, or only one part of a model.

### 151. Many items are added at once, all or none, and don't count against the rate limit

**Decision:** `items.create`, and the tool `add_items` for assistants, add up to 500 items of any kinds in one change. If one is refused, none is added. It's one message to everyone (`items.added`), one line in the history and one undo step. The rate limit doesn't count it (decided by the owner, 22 Dec 2026): its size and each kind's most per canvas hold it back. People use it to copy and paste a selection, or a frame with what's in it.

**Why:**
- **A drawing was slow:** Claude redrew a map with 429 shapes, one message each, in over four minutes, held back by the limit.
- **All or none:** half a drawing is harder to put right than none, for an assistant above all. The error says which item was wrong.
- **Names within a call (`ref`):** an assistant doesn't know a new frame's id until it's answered. A name lets it build a whole page in one call.
- **Frames are pasted beside the last one:** a frame holds what lies on it, so a copy laid on other items would take them, and undoing the paste wouldn't put them back.

**Cost:**
- **Bigger messages:** a WebSocket message or MCP request can be 1 MB, not 64 KB.
- **A script can fill a canvas quickly,** up to each kind's most. Deleting is one action too.
- **Undoing a batch saves at the end:** `savingOnce()` writes each file once when many items change, so others see the change a moment before it's on disk.

**Revisit when:** someone fills canvases with it, or 500 is too few.

### 152. Every kind of item is changed in one place, by people and assistants alike

**Decision:** Changing, deleting and bringing back an item, of any kind, is done by one class, `SharedItems` in `sharedItems.ts`, for people's messages and assistants' tools. What's particular to a kind (its checks, name, most per canvas, history lines, and how an assistant's fields become its own) is one object beside its rules, such as `IMAGE_RULES` and `NOTE_RULES`. Before that, tests of the running server (`server.test.ts`) were written for all nine kinds, and passed on the code as it was.

**Why:**
- **The same rules were written twice for each kind:** once in `handle()` and again in `applyItemChanges()`, `softDelete()` and `bringBack()`. Nothing but care kept them the same.
- **Pictures and videos first:** their code was nearly identical, so differences between them are the real ones.
- **Then diagrams (23 Dec 2026),** the simplest kind that's typed in. They needed two additions: `folds`, for a person's edits that share one history line, and `fromAssistant()`, as assistants call a diagram's source `mermaid`.
- **Then notes (23 Dec 2026),** the most used kind. They needed one: `subject()` is told which history line it's for, as a note's edits leave out its words.
- **Then checklists (23 Dec 2026).** They needed two: `fromPerson`, for a message of their own (`checklist.tick`), and a change that carries words for the history, the task that was ticked. A tick is a change like any other, so an assistant's edit can hold several.
- **Then widgets (23 Dec 2026).** They needed one, outside the rules: `around`, given where the kind is set up in `index.ts`, which starts and stops the feeds a change adds or leaves unused.
- **Then highlighter strokes (23 Dec 2026).** They needed one: `leavesComments`, as comments don't go along with a line. Erasing changes several strokes at once and stays apart (now in `itemMessages.ts`, decision 156).
- **Then shapes and frames (23 Dec 2026),** after the pen tool. `leavesComments` became a question about the change, as comments stay on a freeform shape that's redrawn but follow one that's moved. A frame's layout is an update too, whose new size has no line of its own (`unsaid`). `leavesComments` is now `commentsMove`, how far they go: a line that becomes a box has another corner for its `x` and `y`, so its comments follow its middle instead.
- **Then 3D models (23 Dec 2026),** the last. They needed nothing new. A change can wait for an uploaded file, but `index.ts` waits before it asks for the model, as it did before, so the shared path still changes an item in one go. Taking a model apart, and undoing that, changes several at once and stays apart (now in `itemMessages.ts`).
- **Tests of the whole server:** `index.ts` had none, and moving code without them would rely on trying everything by hand.

**Cost:**
- **Less exact types:** messages are put together from the kind's name (`image.upsert`), so TypeScript doesn't check their shape. The tests do.
- **Only the server's changes:** adding an item was in one place already (decision 151), and the app still has code for each kind in `App.tsx`, `undo.ts` and `useUndo.ts`.
- **The tests take about fifteen seconds,** more than any others, as they start a real server.

**Revisit when:** a new kind needs more in `ItemRules` than it would take in code of its own.

### 153. A freeform shape is a shape whose points are stretched to its box

**Decision:** A new `type` on `Shape`, `path`, with `points` and `closed`: a filled shape such as an island, or a line through many points such as a route. The points are kept from their own corner and drawn stretched to the shape's `w` × `h`. Assistants give points on the canvas, and the box is worked out from them. Up to 1,000 points. This is the first part of items 1 and 2 of "Found by using it" in the Canvas Comment project's `spec-design-primitives.md`; a pen tool for people comes next.

**Why:**
- **One more type, not a new kind of item,** as decided in 129: moving, turning, layers, frames, copying, undo and the tools worked at once.
- **Stretched, not changed:** resizing only changes the box, so undoing it gives back exactly the same shape, however often it's resized.
- **A flat list of numbers,** like a highlighter stroke's: short for an assistant to write, and every AI service accepts it in a tool. An SVG path would need a parser, and could carry more than we draw.
- **Clicks and comments only where it's drawn:** a route's box covers the map it's on.

**Cost:**
- **Straight lines between points:** a smooth coast needs many. Curves came with 155.
- **No holes:** a lake in an island is a shape on top of it.
- **Long paths are shown to assistants by their number of points only** (over 60), so to change part of one they draw it all again.
- **Stretching doesn't stretch the line's thickness.**

**Revisit when:** the pen tool needs curves, or SVG import (item 5) needs holes.

### 154. The pen adds one point at a time, and never throws a drawing away

**Decision:** The **Pen** tool (B) adds a point with each click or tap. The first point closes the shape and the last ends the line, with buttons for both. Escape, or another tool, keeps what's drawn as a line. A shape's points are changed afterwards one by one: drag, add on a side, delete. This is the second part of the freeform shapes of 153.

**Why:**
- **Clicks, not freehand:** exact, few points, the same with a mouse and a finger, and easy to change afterwards. The highlighter is there for drawing freely.
- **Buttons as well as keys:** a phone has no Enter or Backspace.
- **Kept, not thrown away:** one Undo removes a line nobody wanted; nothing brings back a drawing that was lost.
- **Comments stay put when a point moves:** the shape hasn't moved, though its box may have.

**Cost:**
- **Others see a drawing only once it's finished.**
- **A drawing in progress is lost** if the page is reloaded.
- **The toolbar has 15 tools:** two columns on most phones now, and smaller buttons in low windows.

**Revisit when:** curves are added (handles on a point), or another tool is: the toolbar will need groups.

### 155. Curves are stored as handles, and made with one button or one word

**Decision:** A freeform shape has `curves`: each point's two Bézier handles, as steps from the point, or null when every side is straight. People drag with the Pen, choose **Make smooth** for a whole shape or **Curved point** for one, and adjust a point's handles. Assistants don't see handles: they say `smooth`, and which points are `corners`. This finishes the freeform shapes of 153 and 154.

**Why:**
- **Handles, not a "smooth" flag:** they can draw any curve, stretch and turn with the shape exactly, and are what SVG files hold, for importing them later.
- **Beside the points, not mixed in:** everything that reads only points still works, and shapes saved before need no change but a null.
- **One word for assistants:** good handles are hard to write as numbers, and easy to work out from the points. A coast needs a few points, not hundreds.
- **One button for people:** most want it rounder, not to learn about handles.

**Cost:**
- **Smoothing is done once:** move a point far afterwards and its neighbours keep their curves. Choose **Make straight** and **Make smooth** to work them out again.
- **An assistant that changes the points of a shape curved by hand** gets smooth curves worked out again, not the ones made by hand.
- **Dragging with the Pen now bends the line.** Before, it moved the point until it was let go.
- **Still no holes** (153).

**Revisit when:** SVG import is built (item 5 of "Found by using it"), or assistants need exact arcs.

### 156. Messages are handled in a file per area

**Decision:** What the server does with people's messages about comments and threads is in `threadMessages.ts`, not in `handle()` in `index.ts`. `handle()` still says hello, checks who's asking and refuses changes to locked items, then passes these messages on. What the file needs from the rest of the server, such as sending and saving, is one interface, `ThreadServer`, filled in by `index.ts`.

**Why:**
- **`handle()` was one function of 750 lines,** and most features change it, so finding and changing one part meant reading around the others.
- **Comments first:** they're the heart of the app, and they lean on the rest of the server in few places.
- **An interface, not imports from `index.ts`:** `index.ts` starts the server when it's imported, and the list shows at a glance what an area can touch.
- **Tests first:** `threadMessages.test.ts` was written before the move, on a real server, and passed on the code as it was.

**Cost:** one more place to look, and an interface to extend when an area needs something new.

**Then canvases (23 Dec 2026):** creating, copying, renaming, locking and deleting one, its look and its thumbnail are in `canvasMessages.ts`, with an interface of its own, `CanvasServer`. The two interfaces share only sending and recording, so they stay apart. `canvasMessages.test.ts` checks the data folder too: deleting a canvas must leave nothing of it, and touch nothing else. Telling everyone it's gone, and forgetting what's only in memory, stays in `index.ts` (`closed()`).

**Then items (23 Dec 2026):** `itemMessages.ts`, with `ItemServer`. Most of its messages are about one item and go to the kind's `SharedItems` (decision 152); what it does itself touches several at once: a selection, hiding and locking, the eraser, taking 3D models apart, a frame's layout. Each item of a selection still goes through `handle()`, so locks are checked in one place. Undoing an erase and undoing taking a model apart had the same code twice for choosing what comes back; that's one function now.

**Not moved:** the assistant panel's messages (`assistant.*`), and assistants' comments (`MCP_WRITES`), robots' and the built-in assistants' replies still save, send and record by themselves in `index.ts`.

**Revisit when:** a second area needs nearly the same interface: then share it.

### 157. Stretched items remember their own size, and undo remembers where they were

**Decision:** A frame's `layout` can also stretch what's in it (`align: "stretch"`, `justify: "stretch"`), keep a `fixed` length with the items spread along it, and `wrap`. The frame keeps the size each stretched item had (`ownSizes`), and the item gets it back when it's taken out or no longer stretched. The server also remembers, in memory, where items lay in laid out frames before they were moved or deleted (`Homes`), so undo puts them back in the same place in the same frame. This finishes step D of `spec-design-primitives.md`, and adds to 161.

**Why:**
- **Kept by the frame, not by each item:** nothing to add to nine kinds of item, and it's gone when the frame is.
- **Always given back:** otherwise trying a layout, or dragging something in and out, would change sizes for good, and undo couldn't put them right.
- **One switch for the whole frame,** not "fill" per item: two buttons cover a page, a header and a grid. Per item needs a field on every kind.
- **A fixed length is a least length:** what doesn't fit would lie outside the frame, and so not be in it (146).
- **Homes:** a test of thousands of random pages showed that an item put back by undo could land in an inner frame that had moved to its place. Its place alone can't tell the two apart.

**Cost:**
- **A stretched item can't be resized on that side:** it goes back to the frame's.
- **Only boxes, text and frames stretch.** Notes have one size, pictures keep their shape, and lines would change their form.
- **After a restart of the server,** undoing a move in nested frames goes by place again, as before.
- **More buttons:** a frame's bar takes four rows on a phone.

**Revisit when:** one item in a row should fill what's left and the others not, or components need sizes per instance.

### 158. A few main flows are tested in Chrome, on every pull request

**Decision:** `browser-tests/` opens the built app in Chrome, as one or two people, on the real server with an empty data folder: comments, items, drawing, the dashboard, reconnecting and a phone. `npm run test:browser` runs them, and so does CI, after the build. They use Vitest, `playwright-core` and the server tests' `TestServer`, and the Chrome that's already on the computer or CI's runner.

**Why:**
- **The app had none:** every change to it was checked by hand, and a bug that nobody noticed reached production: undo did nothing right after a task was ticked (fixed in #242, and tested now).
- **`Board` is to be split,** which moves a lot of code without changing what it does.
- **Vitest, not Playwright's own test runner:** one way to write tests, the server's helpers as they are, and nothing new to install.
- **Few, and through what people see:** they press keys, click and read labels, so moving code doesn't break them.

**Cost:**
- **CI takes longer,** by about 40 seconds, and a pull request can't merge while one fails.
- **Labels are part of the tests:** renaming a button can mean changing a test.
- **They can fail by chance,** as browser tests do. They wait for what should show rather than for a time. If one still does, fix or remove it; don't retry it.

**Not covered:** Safari and Firefox, how things look, 3D models, maps and live data, and anything that needs an AI service.

**Revisit when:** they take more than a minute, or a bug in another browser reaches production.

### 159. Tail drawings from Soaring Symbols where they exist

*Numbered 107 until December 2026, like the other decision 107.*

**Decision:** An airline with a `tail.svg` in the Soaring Symbols collection (28 so far) shows that drawing as its `TailFin`, copied to `public/tails/<ICAO>.svg` and listed in `TAIL_SVGS`. Other airlines keep the colour-band fin (decision 81).

**Why:** The collection draws each airline's real tail, closer than diagonal bands, and is maintained by others.

**Cost:** The marks are their airlines' trademarks, not covered by the collection's MIT licence (its DISCLAIMER.md). Only 28 airlines have a tail, so the two styles mix. The side view (`AircraftSide`) still paints the fin in colours.

**Revisit when:** The collection adds more tails, or an owner asks for removal.

### 160. Move storage from JSON files to Postgres, in steps

*Numbered 108 until December 2026, like the other decision 108.*

**Decision:** Stores save through a `Backend` (`src/server/persistence.ts`); the JSON files are the first implementation. A Postgres backend and a one-time import follow, behind `STORAGE=files|postgres`. The schema (`src/server/migrations.ts`) has real tables for canvases, threads, comments and events, and one `items` table with a `jsonb` `data` column for notes, diagrams, widgets, models, checklists, strokes and videos. Memory stays the read path.

**Why:** The railway project has a Postgres service; backups, queries and a second instance need it. Stepwise keeps files working until the import is proven on a production export.

**Cost:** Two backends to keep until files are dropped. `/api/export` and the nightly backup must change before the switch.

**Update:** Built. `STORAGE=postgres` with `DATABASE_URL` selects `PgBackend` (documents: threads, canvases, trash), `ItemsBackend` (the `items` table, per canvas and kind, including assistants; extra fields such as `seeded` in `canvas_meta`), the `thumbnails` and `history` tables, and `state` documents for accounts, avatars and tokens. People's encrypted API keys (`secrets/`, decision 119) go to their own `secrets` table, still encrypted under `KEYS_SECRET`. `/api/export` reads the database and builds the same bundle, so the nightly backup workflow needs no change; it leaves out `secrets`, as it left out the folder. `npm run migrate:postgres` copies a data folder in.

**Revisit when:** More than one instance is needed (memory as the read path then breaks).

### 161. Rows and columns are worked out on the server, and their order isn't stored

*Numbered 150 until December 2026, like the other decision 150.*

**Decision:** A frame can have a `layout`: a row or a column, with a gap, padding and alignment. After every change, the server places what's in it with one pure function, `layOut()`, and sends the items that moved. The order is where the items lie: one that's moved goes nearest to where it was dropped. The frame fits its items along the layout, and only grows across it. This is the first part of step D of the Canvas Comment project's `spec-design-primitives.md`.

**Why:**
- **On the server:** people and assistants get the same places, and an assistant can build a page by adding items in order, without coordinates.
- **No stored order:** it follows 146, where a frame holds what lies in it. A list of ids would have to be kept right through every add, delete, undo, copy and move between frames. Places already are.
- **Fitting its items:** an item outside the frame wouldn't be in it, so the frame has to reach round them all.

**Cost:**
- **A dropped item** lands where it's let go, then moves to its place when the server answers.
- **Each change to a canvas with a laid out frame** compares where all its items were and are. Fine for hundreds.
- **An item moved by others' changes** counts as last updated by whoever made them, and a lock doesn't hold it back.
- **No stretching, wrapping, or a fixed length along the layout** yet: they came with 157.

**Revisit when:** those are added (part two), or components need an order that places don't give.

### 162. A component's linked copies are ordinary shapes that the server keeps in step

**Decision:** A frame can be made a component. Its linked copies are real frames with real shapes in them. After every change, once the layouts have run, the server makes each copy like its component again with one pure function, `followed()`. Which item stands for which, and what a copy has of its own, is kept on the copy's frame. A copy's words and colours can be its own; everything else is refused. This is the first part of step E of the Canvas Comment project's `spec-design-primitives.md`.

**Why:**
- **Real items, not one item drawn from another:** selecting, commenting on a part, layers, the map, thumbnails, pictures of a frame and the assistants' tools all work without knowing about components.
- **From how things are, not from what changed:** two people can change the component and a copy at the same moment, in any order, and get the same result. Undo needs nothing special either: undoing the component's change makes the copies follow back.
- **The link on the copy's frame:** no other kind of item needs a new field, now or when components can hold them.
- **Words and colours only:** it's what most copies need, and it can't clash with a layout.
- **"Component" and "linked copy":** "instance" is a word only designers know, and "copy" alone already means something else here.

**Cost:**
- **Every copy's items count** towards the canvas's 1,000 shapes. A change that needs more room than there is, is refused.
- **A change to a component sends every copy's changed items** to everyone, in one message.
- **Moving a component over loose shapes** picks them up, as any frame does, and so do all its copies. A notice says so.
- **Deleting a component** leaves its copies as they are. One that's then changed is detached for good.
- **Not yet:** other kinds of item in one, one component in another, and copies with a width of their own (since then: decision 164).

**Revisit when:** canvases need more items than real copies leave room for, or a copy needs more than words and colours of its own.

### 163. A canvas's items are changed one change at a time

**Decision:** `withLayouts()` runs one change at a time for each canvas, in the order they came (`InTurn` in `src/server/inTurn.ts`): the change, the layouts and the linked copies that follow it. Changes to other canvases, and comments, don't wait. Nothing slow belongs in there: making a 3D model asks its service first, and only adds the model in its turn.

**Why:** a change waits for saves along the way. Until this, another one could start meanwhile, and work its layout out from items half moved. The same move was then done twice, and a row or column came out with gaps and overlaps until the next change. It had been so since layouts came (161), and a test of components found it on a slower machine.

**Cost:** many changes at the same moment on one canvas queue up, for as long as a save takes each.

**Revisit when:** saves get slow enough for people to notice the queue. Then change everything in memory first, and save after.

### 164. A component can hold anything, and what's in a copy inside one is flattened

**Decision:** Copies get every kind of item that lies in their component. A component can have linked copies of others in it, but no component itself. The items of such an inner copy are part of the outer component, so the outer one's copies get ordinary items for them. A copy of a row or column can have a width of its own, laid out by the component's own layouts.

**Why:**
- **Every kind by one rule:** `followed()` compares fields by a list for each kind (`LOOK`), and words and colours of its own by another (`OWN_FIELDS`). A new kind of item needs a line in each.
- **Flattened, not nested:** each item stands for one item of one component, whatever's inside what, so refusing, undo, resetting and layers work as before. The inner component's copies follow first (`inOrderOfUse()`), and then the outer one's.
- **Ticks are a copy's own:** a list used in several places is most often ticked in each.
- **Only a width:** a row's or column's height comes from what's in it. Without a layout, there's nothing that says what a wider copy should look like.
- **Dragging, in one place:** `CopyDrag.tsx` catches a drag in a copy before the item does. The nine kinds of item don't know about copies.

**Cost:**
- **In an outer copy, Reset takes what the outer component's inner copy has,** not the inner component's own words. Change the inner copy in the outer component to change them all.
- **What already lay on a component** when this came, such as a note, is in its copies from the next change on that canvas.
- **Live data and 3D models in many copies** cost each browser as much as that many ordinary ones.

**Revisit when:** people want to swap which component an inner copy follows in one copy of the outer one, or a height of its own.

### 165. Assistants add videos by a link they were given, and live data from a list

**Decision:** `add_item`, `add_items` and `update_item` take videos (`url`) and widgets (`feed`, `view`, `key`), by the same rules as people's. A new tool, `list_feeds`, says what live data there is. An assistant is refused a feed that isn't set up on this server, or a key the feed hasn't got. Pictures are left for later.

**Why:**
- **An empty widget tells nobody why:** the app only offers people what works. An assistant writes the ids itself, so it gets an error that says what to do instead.
- **A list, not ids in the description:** there are hundreds of airports, and which feeds work depends on the server's keys.
- **Links only from people:** a model remembers video links wrongly, and nothing here can check that one exists. The tools and the assistant's instructions say so.
- **Pictures need more:** the server would fetch an address someone else chose, which must be kept from reaching its own network, and count it against the upload quota.

**Cost:**
- **An assistant can still add a wrong video:** the instructions make it unlikely, not impossible.
- **It can't read live data's values:** they come over the WebSocket while someone watches. It can show a price, not answer what it is.

**Revisit when:** people ask assistants about the values in live data.

### 166. Assistants add pictures by a link, which the server fetches only from public addresses

**Decision:** `add_item` and `add_items` take pictures (`kind: image`) by an https link. The server fetches the file and keeps it like an upload, within the person's daily limit. `pictureFetch.ts` connects only to public addresses, checked as each connection is made, and to each redirect. It takes only the four picture types the app shows, to 8 MB and 4,096 pixels.

**Why:**
- **A copy, not the link:** pictures vanish from websites, and showing one from elsewhere would tell that site about everyone who opens the canvas.
- **The server fetches, not a browser:** an assistant has none, and browsers can't read most pictures from other sites.
- **The link is anyone's:** an assistant may take it from a canvas or a web page. Without the checks, someone could have the server read its own network.
- **Checked while connecting:** a name can be public when it's looked up and private a moment later.
- **Written here, in some 100 lines, rather than with a package:** Node has the parts, the rules are easy to read and test, and it's one dependency fewer.

**Cost:**
- **A large photo is refused,** as the server can't make it smaller. Doing so needs an image library, with native code.
- **Some websites refuse,** since the request says it's from this app.
- **An assistant could be talked into fetching a link that carries what it knows,** by text on a canvas. In the app, it knows only the canvas and the question. For others, the tools say that they reach outside.

**Revisit when:** people run into the size limit often (then make pictures smaller on the server), or something else needs to fetch links.

### 167. A canvas can be saved as one file, and opened as a new canvas

**Decision:** **Download as a file** gives a whole canvas as readable JSON, `<name>.canvas.json`, with its uploaded pictures and 3D models inside. **Open a file…** makes a new canvas from one. Comments aren't in it, opening never changes a canvas that exists, and anyone who can open a canvas can download it. The format is in `docs-site/docs/technical/canvas-file.md`.

**Why:**
- **No comments:** opening a file with them would put words under people's names on another canvas. **Copy this canvas** leaves them out too.
- **Pictures inside, not links:** the file works anywhere, also when the first canvas is gone.
- **Always a new canvas:** nothing can be overwritten, so there's nothing to undo.
- **Our own format, not JSON Canvas** (`.canvas`, which Obsidian uses): that has no place for layouts, components, live data or 3D models. The ending differs so the two aren't mixed up.
- **Every item goes through the rules for a new one,** as a file can be changed by hand or made to cause harm. What the app doesn't know is refused rather than dropped.
- **The browser takes the file apart** and sends each picture by itself: that uses the checks and daily amounts uploads have, and the server never holds 100 MB. The canvas is then made over the WebSocket, as only a connection knows who someone is who typed a name.

**Cost:**
- **Base64 makes pictures a third larger,** and a file with many isn't pleasant to compare in Git.
- **Opening gives everything new ids,** so a file saved from the new canvas differs from the first in them.
- **A new field of an item has to be added to `FILE_FIELDS` too.** A test fails until it is.

**Revisit when:** people keep canvases in Git: then opening a file into the canvas it came from, with the same ids, is worth its care with undo and with others on the canvas.

### 168. An assistant gets a canvas's file, and sends one, by an address

**Decision:** `get_canvas_file` answers where to download a canvas's file, and `create_canvas_from_file` an address to send one to, each with a `curl` command. The address works for one canvas, for 10 minutes. The file itself can go in a tool's answer or arguments, for assistants that can't run commands.

**Why:**
- **A file through an assistant is slow and costly,** as it reads and writes every character, and a picture as text can't be written without mistakes.
- **An address, not the token:** agents keep the token in their settings and often can't read it, and a command with it in would leave it in logs. An address in a log is worth little: it's used up, or gone in 10 minutes.
- **Only a token that can edit,** and nothing for the canvas's own assistant, which works on one canvas and has nowhere to put a file.

**Cost:**
- **At most 25 MB this way,** since the server reads the file whole. The app takes 100 MB, in parts.
- **An assistant can add canvases but not delete them.** At most 3 a minute, and 100 in all, as for people.

**Revisit when:** people keep canvases in Git, as in 167.

### 169. An assistant can split a job between helpers, each kept to its own frame (taken out)

**Decision:** When the person's comment asks for it, the assistant it mentions can split the job: it makes a frame for each part, and up to 3 helpers, the same assistant with the same key, fill in one each at the same time. It then looks over the result and answers once. The server keeps each helper to its frame. How it worked is in pull request 267.

**Why:**
- **Only when asked:** it spends more of the person's own credit. The tool is offered from the words of their comment, so text on the canvas can't lead to it.
- **Starts at once, without an approval:** they asked, everyone sees the helpers, and **Stop** is there.
- **A frame each, not claims (142):** a claim covers single items, so another assistant could still add to a claimed frame. A frame is also what a layout can make room for while others work beside it.
- **Inside one turn (140):** the thread keeps its order, with one reply and one **Undo changes**.
- **At most 3 helpers with 15 tool calls, and no handover after:** at most 78 requests, where a mention with its handovers can make 108.
- **One kind of assistant:** a mix spends on services the person didn't name.

**Cost:**
- **Speed is the reason for it, and that's unproven.** In the first trial with a real key (24 Dec 2026, one bakery page each way), one assistant took 15 s for 10 items, and a split job 24 s for 21. That's one run of each, and the pages differ too much to settle it. The server logs each job's requests and time.
- **Parts can clash in looks:** helpers don't see each other's work. The lead gives them a common look, and evens it out after.
- **Every new tool that changes items must check the frame,** as `claimToChange()` and `requireInFrame()` do.
- **Lost on restart,** like every turn.

**Also fixed:** in a frame with a layout, an item that was made larger jumped into the frame beside its own when its middle came over it. It now stays. The random test for helpers found it.

**Update, the same day:** Taken out again. In the one trial with a real key it wasn't faster (above), it costs the person more, and the owner chose a simpler app over a longer trial. Kept: the layout fix above, the stand-in for the AI services in the tests, and names like "Claude 2 (for Ada)" as an assistant's, since canvases have them saved. The code is in the history: pull request 267.

**Revisit when:** people ask for it, or for several versions of one design to choose from, which needs nearly the same parts.

### 170. An assistant's new text box is made to fit its words, by an estimate on the server

**Decision:** A text box that an assistant adds without a width or height gets what its words need, worked out on the server from a table of letter widths. How: `docs-site/docs/technical/mcp.md`, Text boxes.

**Why:**
- **It showed in the first trial** with a real key (24 Dec 2026): a large heading in the default 240 × 48 box, of which one word was left. A box cuts off what doesn't fit, and an assistant can't see it.
- **On the server, not in people's browsers:** the layouts run there, and a box measured in a browser would change size once someone looks at it, a little differently for each.
- **An estimate, not a font:** people see their own system's font, so no measurement is exact. A wide font and a little over leaves some room, and words aren't cut off.

**Cost:** in a much wider font a line can still be cut off. A box whose words or letters are changed later keeps its size, as one that a person changes does.

**Revisit when:** assistants' later changes to text get cut off too, or text boxes grow with their words for people.

### 171. A frame as a web page: plain HTML and CSS, by fixed rules

**Decision:** **Download as HTML** saves a frame as one file of HTML and CSS, its pictures inside, and **Copy HTML** copies it. Its rules are fixed (`src/shared/frameHtml.ts`): no AI service is asked. How: `docs-site/docs/technical/canvas.md`, Frames.

**Why:**
- **Plain HTML first,** not React or Tailwind: it opens anywhere without setting anything up, and a coding assistant can turn it into what its project uses.
- **Fixed rules, not an assistant:** the same frame always gives the same page, at no cost, with every size and colour right. An assistant that reads the canvas has to work those out again.
- **Layouts as flexboxes,** which have the same ideas, so the page can get narrower. Places in pixels would match as well, and be no use on a phone.
- **Only the design:** notes and comments are what people say about it, and don't belong on the page. The menu says what's left out before anyone downloads it.
- **A menu, not two more buttons:** the bar of a frame wraps on a phone already.
- **Assistants get the same page** (`get_frame_html`), with links to its pictures. They could only read a canvas's numbers before, and had to guess how rows and columns were meant.

**Cost:** **Download as image** takes one more press. A page isn't a website: nothing in it can be pressed, since the canvas doesn't know what a button does. Linked copies come out in full, each by itself.

**Also fixed:** **Download as image** had given an empty picture since v1.152.0 (pull request 261): the items got a wrapper then, which the picture left out with everything in it. A browser test now looks at the picture.

**Revisit when:** people ask for React or Tailwind, or want to say what's a link or a button.

### 172. A web page as items: read in the person's browser, with layouts that are tried

**Decision:** **Add a web page** takes a page from a file or pasted code and makes frames, shapes, text and pictures of it. The person's own browser lays it out, in a hidden frame without scripts, and the app reads where everything is. How: `docs-site/docs/technical/canvas.md`, Web pages.

**Why:**
- **The person's browser, not one on the server:** it's there already, and draws pages as people see them. A browser on the server is large, slow to start, and would open strangers' pages beside everyone's data.
- **No scripts:** the frame has to share this site's origin to be read, so a script on the page could act as the person. Two things stop them, each enough by itself.
- **Not from an address yet** (it is since decision 173)**:** most sites don't let a page fetch another, so the server would have to, and what it gets is often an empty page that scripts would fill.
- **Real items, not a picture:** a picture can be added already. The point is to change a page together, and to give it back as HTML (decision 171).
- **Layouts are tried with the canvas's own code:** a page's CSS has many ways to make a row, and only some match a canvas's. What counts is that nothing moves, and that can be checked. In 30 random frames sent out as HTML and back, all came back the same, but for texts that had been cut off, which HTML shows in full.
- **One text box for a sentence,** without its bold words and links: boxes for each would come apart at the first change.

**Cost:** Pages made by scripts come out empty or in part. Fonts, shadows and gradients go. Frames lie under everything else, so what covers something on the page may not on the canvas.

**Also:** pictures can be 8 units small instead of 24, for icons. A box without text that's thinner than its padding is drawn as thin as it is. A frame without a name, in another, only shows one while it's selected.

**Revisit when:** people ask to add a page they're signed in to: a browser extension could read what's on the screen.

### 173. A web page by its address: the server fetches its code, and nothing else

**Decision:** **Add a web page** takes an address too. The server fetches the page's code and hands it to the person's browser, which reads it as it does a file (decision 172). `fetchPage()` shares its safeguards with pictures from links (decision 166).

**Why:**
- **Saved files didn't work for real websites.** Most use short addresses for their styles and pictures, which only work on the site. A saved copy came out plain and with grey boxes, and the user guide had told people to save one. With the page's address known, short addresses can be made whole.
- **Only the code:** the browser loads the styles itself, and pictures go the way they went already.
- **As anyone would see it:** no cookies, and `canvas-comments` as its name. Websites that keep apps out are left alone, and the dialog says so. Pretending to be a browser would get more pages, and isn't ours to do.
- **Problems are shown in the dialog,** where the address can be corrected.
- **Pasted code and files** now go by the address a page gives as its own (`canonical`), so those from real websites work more often too.

**Cost:** The server opens addresses people type. It only reaches public ones, on each redirect too, at most 5 MB in 15 seconds and a few a minute per visitor, and answers with JSON, so a fetched page is never shown as one of this site's.

**Revisit when:** many pages come out empty because scripts make them.

### 174. Versions of a design: a tool that copies a frame with changes

**Decision:** Assistants get `copy_frame`: up to 5 copies of a frame in one call, each with a name and only what's different. How: `docs-site/docs/technical/mcp.md`, Copies of a frame.

**Why:**
- **Writing it all again was the cost.** For one more version of this project's front page (165 items), an assistant had to write about 40,000 characters with `add_items`, most of what it can write at once in the app. With `copy_frame` it writes a few hundred, and what it doesn't mention can't come out wrong.
- **The changes go in the same call:** an assistant in the app can make 25 calls for one question, and changing items one by one would use them up.
- **Ordinary copies, not linked ones** (decision 162): in those only words and colours can differ, the original has to become a component, and at most 100 items fit.
- **Nothing new in the app:** people ask in a comment or the assistant's panel, comment on each version, and delete the rest. A button would need a dialog for what should differ, and votes are more than anyone has asked for.

**Cost:** Assistants read sizes, colours and words, not pictures, so a version can look wrong in a way they don't notice. Web pages often have exact places instead of rows and columns, and moving a part of one means giving new places.

**Revisit when:** people want to make copies like this by hand, see what differs, or choose together.

### 175. Ollama: set up by whoever runs the server, for everyone

**Decision:** The AI assistant can answer with an [Ollama](https://ollama.com) the server's owner hosts: on their computer in development, on Railway beside the app, or elsewhere. It's set with environment variables. How: `docs-site/docs/technical/ai-assistant.md`, Ollama.

**Why:**
- **Not an address people type,** as they do keys: the server would then open addresses on its own private network for anyone who asks.
- **Only signed-in people, where there's sign-in:** the computer's time is the owner's, and an open app would give it to everyone. In development nobody can sign in, so anyone may ask: trying the assistant takes no account, key or money.
- **Ollama's own API, not its OpenAI-style one,** which would have reused OpenRouter's code: that one can't set how much the model holds, and Ollama's default (4,096 tokens on most computers) is less than a third of the tools' descriptions.
- **Cut to fit here:** Ollama drops what's too long in silence, and an answer about half a canvas looks like one about all of it. Now the model is told what's missing, and Ollama refuses the rest.
- **All the tools or none:** a shorter list for small models would be a second one to keep right, and they'd get most changes wrong anyway.

- **Last where there's a choice:** a comment box's **Ask** button and the panel start with a service the person has a key for, and with Ollama for those without. It was the other way round for a few hours, as Ollama costs people nothing. On Railway, though, a first answer took about a minute, and the model couldn't change a canvas.

**Cost:** Railway has no graphics cards, so only small models are quick enough there, for questions rather than changes. One model for everyone, with no choice in the app. Checked with the real Ollama (0.40.26) and a tiny model made for the test, which shows that the two understand each other, not how well any real model does.

**Revisit when:** people want to choose between models, or small models get good at calling tools.

### 176. Named colours: one list for the canvas, and shapes keep the real colour

**Decision:** A canvas has a list of named colours. A shape's fill, outline and text colour can each come from one, and all that uses it changes with it. How: `docs-site/docs/technical/canvas.md`, Named colours.

**Why:**
- **Changing a colour was the most work for the least change.** A page for a shop has 6 colours in 33 places. By hand that's 33 choices, and for an assistant thousands of characters.
- **The real colour stays on the shape,** with the name beside it. Everything that draws, copies, exports or reads shapes works as before, and older files and assistants need to know nothing. The server keeps the two the same after every change.
- **Three fields, not one with three in it:** undo, linked copies and files all compare and copy a shape field by field.
- **Starting from a colour that's there:** **Name this colour**, with an offer to use it for all that has the same one. An empty list to fill in first would be one more thing to learn, so there's none until there's a name.
- **Deleting changes nothing on the canvas:** what used the name keeps its colour. Asking for one to use instead is a question most people have no answer to.
- **Only shapes, text, lines and frames.** Notes and highlights have a few colours on purpose, and 3D models have materials.

**Cost:** A change goes over all the canvas's shapes, at most 1,000. The names are the canvas's, so two canvases for one brand have a list each. A colour could at first not differ from one frame to another by the same name; decision 177 changed that.

**Revisit when:** teams ask for one list for several canvases.

### 177. A frame's own values for named colours

**Decision:** A frame can have values of its own for the canvas's named colours. What's in it takes those of the nearest frame that has one, or else the canvas's. How: `docs-site/docs/technical/canvas.md`, Named colours.

**Why:**
- **Versions of a design need it.** With one value for the whole canvas, changing Brand in one version changes them all.
- **No sets to manage.** Figma and pen.dev have named sets of values (light, dark), and a frame picks one. Here the frame has the values itself, which is one thing less to learn, and it's all that a few versions beside each other need.
- **By where things are, as for all that frames do** (decision 146): dragging something into a version gives it that version's colours. That's also why the colours are worked out last, after layouts and linked copies.
- **Shown only where it's of use:** the button is there for a frame with named colours in it.
- **Changed one by one in `shape.update`,** not as a whole, so two people changing different colours of a frame both keep theirs, and each undoes only their own.

**Cost:** The same colour set for three frames is set three times. A change goes through which item is in which frame, once any frame has values of its own.

**Revisit when:** people give many frames the same values, such as a dark version of every page.

### 178. Named colours for assistants: one tool, and names wherever a colour goes

**Decision:** Assistants get `set_colours`, can give a name wherever a tool takes a shape's colour, and can give each of `copy_frame`'s copies colours of its own. How: `docs-site/docs/technical/mcp.md`, Named colours.

**Why:**
- **Recolouring was the most an assistant had to write.** A shop page with 33 places for 6 colours took about 2,100 characters for each version, a long page 12,400. Now naming 6 colours takes about 220, and each version about 130.
- **Naming comes first, and changes nothing people see.** A new name goes on what has the colour already, so an assistant can name a design's colours in one call without listing its items. Pages from the web have no names, and near shades that are meant to be one, hence `replace`.
- **Shapes are shown with the name instead of the colour.** With both, assistants would give back the colour and take shapes off their names without meaning to.
- **One tool, not four,** as every tool's description is sent with every question.
- **Undone as one change with the items,** as people see one change.

**Cost:** `get_canvas` no longer says a named fill's colour beside the shape: it's in the list, or the frame's own. The tools' descriptions got about 2,800 characters longer (5%), and only just fit an Ollama with the default room now.

**Revisit when:** assistants often leave a design without names and recolour item by item.

### 179. A web page brings its own names for its colours

**Decision:** Adding a web page also adds the names its style sheet has for the colours seen on it, such as Brand for `--color-brand`, to the canvas's named colours. How: `docs-site/docs/technical/canvas.md`, Web pages.

**Why:**
- **The page knows best.** Its author named the colours by what they're for. An assistant naming them later guesses from how they look: in a trial it chose "White", which was cream in the next version.
- **Recolouring can start at once,** with no assistant and nothing to set up.
- **By trying, not by reading its rules.** Which variable an element's colour comes from is only known to the browser, after media queries, order and variables made of others. So each variable gets a colour of its own for a moment, and what changes with it uses it.
- **Only what's used,** as frameworks define hundreds. A colour that's mostly written as itself gets no name: "Header" for every white on the page would be wrong.
- **Adding a page changes nothing else.** Where the canvas has that name with another colour, the page's frame gets a value of its own for it.
- **One change with the items,** so one Undo takes both away, but for a name something else uses by then.

**Cost:** A canvas can get ten names nobody asked for, and some are a framework's words ("Foreground"). `items.create`, `items.delete` and `items.restore` carry colours too.

**Revisit when:** people often delete or rename the names a page brought.

### 180. Items stay in their frame when frames overlap, and Undo puts back what layouts did

**Decision:** An item that isn't moved itself stays in its frame, though a smaller frame lies there too. This is settled after every change by `layOut()`, also for frames without a layout. Where places alone would give another answer, the frame notes the item in its `ownSizes`, without a size. The server also remembers, in memory, more of how things lay before a move (`Homes`), so Undo gives back what layouts changed. This adds to 146 and 157.

**Why:**
- **Work was lost.** Web pages as items (172) made large frames with rows and columns common. One dragged partly over another had its cards taken by the other's rows, and Undo left 407 of 410 items elsewhere. A page that grew did the same to its neighbour.
- **The frame lists its items, as 146 foresaw,** but only the few that places get wrong. An ordinary canvas stores nothing new, and an assistant still puts an item in a frame by placing it there.
- **In `ownSizes`, not a field of its own:** it's a list of a frame's items already, goes along in copies and files, and older versions of the app can still open those files.
- **The same places give the same answer.** An item put back exactly where it lay, beside a frame that's still there, isn't in it now either.
- **A frame that grew gets its size back** when what it grew for leaves. Otherwise dragging a wide item in and out made a page wider for good.

**Cost:**
- **More to work out for each change** on a canvas with frames: about 30 ms with 820 items, when it was 20.
- **After a restart of the server,** Undo goes by places again, as in 157. What's in which frame is stored, and stays.
- **A page that grows over a loose item,** such as a note, still takes it in, as there's no frame to note it. So does one that's dropped on it, but then Undo gives it back.
- **A page dropped with its middle in another** goes in it, as before.

**Revisit when:** people expect to choose which frame an item is in.

### 181. A canvas's picture is made in pieces, from only the styles in use

**Decision:** The thumbnail is still a real picture made in the browser (37), but the copy it's made from has only the CSS properties that some style sheet or element on the page sets, and it's made in pieces of 8 ms while the person goes on. It stops when they change or select something, and is hurried when they leave.

**Why:**
- **Large canvases froze.** With 820 items, everyone's page stood still for over 2 seconds, 1.5 seconds after each change, and for 11 on a slow machine. Nearly all of it went to copying about 400 properties for each of 2,700 elements.
- **What nothing sets needn't be copied:** it's as the browser has it, in the copy too. The list comes from the page's own style sheets, so a new style is in it by itself.
- **Not drawn from the items' data,** as the map is: that would be a second way to draw each kind of item, to keep like the first.

**Cost:** About a quarter of a second is still one piece, with 820 items. The picture takes longer to be ready on a slow machine, about 8 seconds, and starts over if something changes meanwhile.

**Revisit when:** a canvas can hold many more than 1,000 shapes.

### 182. A phone shows what's used most, on one row each

**Decision:** On a phone, either way up, the canvas page shows six tools, a selected item's colour, edit and delete, one row at the top, and **Fit** and **Map**. The rest is behind **More** and ⋯, by name. The comments panel starts closed. Nothing changes on a computer.

**Why:**
- **The canvas was what had the least room.** With a box selected on a phone 390 px wide, its options were four rows, and the top was two. All 15 tools stood in two or three columns, as pictures without names, since a phone has no tooltips.
- **The same controls in another place,** not a second version of the app: the bar's own buttons go in the panel, and say their names there. A new option is in both by itself.
- **By size, not by touch:** a tablet has the room, and a very small window on a computer hasn't.

**Cost:** What's under ⋯ takes one tap more, and has to be looked for once. There are no zoom buttons on a phone, only two fingers.

**Since decision 192** a real phone has no tools or bars at all. This is what a small window on a computer shows.

**Revisit when:** people keep opening **More** for the same tool.

### 183. See-through colours: beside the colour, and only the fill

**Decision:** A shape has `fillOpacity` beside its `fill`: how solid the fill is, or a line's colour. Its words and outline stay solid. A web page's see-through backgrounds keep it.

**Why:**
- **Only the fill,** as a dark box over a photo needs words that can be read. The whole of a shape would make it look faint, which few ask for.
- **Beside the colour, not in it:** a named colour changes for all that use it, and each stays as see-through as it was. All that reads `#rrggbb` goes on working, and old canvases open as they are.
- **One thing with the fill in linked copies.** Compared by themselves, a copy could get its colour from one place and its see-through from another.
- **What's behind isn't mixed in any more** when a web page is added. It looked right only until something moved, and over a photo it was wrong from the start.

**Also fixed:** a box over a picture on a web page became a frame, which lies under everything else, so the picture covered it. In the frame's HTML its words were gone too. It's now a box with its content on top.

**Cost:** such a box doesn't keep what's on it in a row or column. An element that's see-through as a whole is still mixed in. Nothing checks that words can be read against what's behind.

**Revisit when:** people ask for fading colours (`fade`, planned as a second part), or for see-through outlines or text.

### 184. SVG files become shapes, or stay pictures

**Decision:** An SVG file that's chosen, dropped or pasted as code becomes shapes in a frame with nothing behind it, or one shape. If shapes can't show it as it is, it's added as a picture, as before, and a message says why. For this, a freeform shape can have several outlines (`starts`), a frame's fill can be all see-through, and a line's thickness goes by tenths.

**Why:**
- **Holes, stored as where each outline starts.** Of 3,480 logos in one free set, 3,129 have several outlines in one path. The points and curves stay flat lists as before, so all that reads them goes on working. This ends "no holes" in 153 and 155.
- **SVG's own rule for holes** (which way round an outline goes), as shapes were drawn by it already. Nothing extra to store, and nothing on a canvas changes.
- **The browser reads the file,** in the hidden frame that web pages use. Style sheets, transforms and nesting are its work, and nothing in the file can run or load.
- **All or a picture.** Half a logo, or one with its gradient gone, is worse than a picture of it.
- **The same everywhere it's added,** with nothing to choose. One Undo removes it.
- **A frame with nothing behind it,** as a logo is mostly put on something. The usual white card would cover it.

**Cost:** lines have round ends and corners, whatever the file says. Resizing a drawing with several parts didn't resize the parts (it does since 185). Someone who wants a picture of an SVG has to save it as a PNG first. An assistant can't draw holes, only keep them.

**Revisit when:** fading colours are built, as gradients are what most often makes a logo stay a picture; or a frame can be resized with what's in it.

### 185. A frame can resize what's in it, by a setting

**Decision:** **Resize what's in it too**, in **Edit frame**, makes a frame's corners resize it and everything in it as one: places, sizes, lines, corners, words, and a layout's gap and padding. It's on for drawings from SVG files, and off for other frames. It goes in one message, `frame.scale`, with each item's new place and measures.

**Why:**
- **A setting on the frame, not a key or a tool.** A page's frame is resized to make room, a logo's to make it larger, and it's the same each time. It works on a phone, takes no room in the bar, and everyone gets the same.
- **Always in proportion,** so turned shapes, words and round corners stay right.
- **Each item's measures, not "1.5 times larger".** Undo sends those from before, so it's exact however often it's done. Dividing again would leave rounding behind.
- **All or none, and one line in the history.** Half a logo resized is broken. So a locked item stops it all, where a moved frame takes it along.
- **Sizes to a tenth** for all shapes, as places were already. Whole units would shift the parts of a small icon.

**Cost:** notes, checklists, highlighter lines and linked copies keep their size and only go along. Comments pinned to an item go as far as its corner. Assistants don't see the setting: when they resize a frame, what's in it stays.

**Revisit when:** people want a selection resized without a frame, or assistants need to resize a drawing.

### 186. A fill fades to one other colour, in a straight line

**Decision:** A shape has `fade` beside its fill: a second colour, with its name if it's a named one, how solid it is, the way it goes, and where it starts and ends. Boxes, ellipses, frames and closed freeform shapes can have one. It's kept from web pages and SVG files, and written to HTML.

**Why:**
- **Two colours and a direction** fit in the editor there is. Several colours, and round ones, need another. Of 725 free logos with gradients, 348 become shapes this way; 173 have several colours and 92 a round one.
- **Flat fields beside the fill, all one thing with it** (`FILL_PARTS`), as with 183. A named colour goes on changing both ends.
- **Measured as in CSS,** which draws most shapes, web pages and the HTML. Freeform shapes are SVG and are made to look the same, compared as pictures in a test.
- **Start and end are stored, but not in the editor.** Logos need them to look right, and few would set them by hand.
- **Pictures instead of a near miss.** SVG and CSS mix colours differently when both the colour and how solid it is change; where that can be seen, an SVG file stays a picture.

**Cost:** lines, outlines and words can't fade. Other gradients on a web page are still the colour they start with. An assistant sees only the colour, how solid it is and the angle.

**Revisit when:** people ask for more colours or round fades: several colours would bring in most of the logos that are left.

### 187. A frame can cut off what sticks out, by a setting

**Decision:** **Cut off what sticks out**, in **Edit frame**, shows what's in a frame only inside its edges and round corners. It's off unless someone turns it on, or an SVG file needs it. Such a frame can also hold something larger than itself, unless it has a layout. A selected item shows whole.

**Why:**
- **Off by default.** Frames so far let things stick out, and canvases must look as they did. A note half over an edge would lose its words.
- **Larger things too, only here.** A frame lies under everything, so one that something larger covers can't be seen, and a picture shouldn't be taken along by a small frame under it (146). Once it's cut off, the frame is what shows, and a photo in a circle is what people want it for. A layout would grow round it instead.
- **Still by where the middle is.** What's in a frame is told from places. "Whatever touches it" would hide most of a note that was dropped beside a frame.
- **A selected item shows whole,** so it can be found, moved and resized by its handles. Only who selected it sees that.
- **A style sheet, not a wrapper round the items.** Each item is an element of its own in one stack, with its kind's own code for dragging. A `clip-path` on each leaves all that alone, and the browser leaves out the clicks.
- **Inside the outline,** as `overflow: hidden` does, so the HTML is the same.

**Cost:** something whose middle is outside the frame isn't in it, and isn't cut off. Where frames in frames have round corners that don't meet, a corner can be a little too square. Adding a web page didn't set it at first (188 does).

**Revisit when:** people want new frames to do this from the start, or a frame should hold what only touches it.

### 188. What a web page cuts off is cut by its card's frame, or else in the picture

**Decision:** When a web page is added, a card that cuts off its content becomes a frame that does (187). A picture with round corners, or in a box that nobody sees, is cut itself before it's uploaded, with see-through corners.

**Why:**
- **A round photo should be one thing to drag.** In a frame that nobody sees, the photo covers all of the frame, so a drag moves the photo out of it.
- **A card is seen,** so there the frame's setting is better: change its corners, and the photo follows.
- **Labels over a corner** would be taken for the card's own, as what's in a frame goes by place (146), and lose a part. Then the pictures are cut instead.
- **Checked by pictures:** a page with crops of each kind is compared with what it becomes, in a test. Three of this project's own pages came out the same as before or a little closer.

**Cost:** what's cut away of a picture is gone from the canvas; the page still has it. A coloured band across the top of a card with a label over its corner keeps square corners.

**Revisit when:** people want to move a photo within its crop.

### 189. A web page's drawings at a link reach the browser as text, never as a file

**Decision:** When someone adds a web page, `POST /api/images/fetch` answers an SVG's code as JSON. The browser makes a picture of it, the size it's shown at, and uploads that. The server still keeps and serves no SVG, and still refuses one from an assistant.

**Why:**
- **Most websites' logos are SVG files,** and all came in as grey boxes: 11 on one page tried on 31 December 2026.
- **An SVG can carry scripts.** As a file at this site's address, opened by itself, those would run as the app. As JSON they're only text, and in an `<img>` a browser runs no scripts and loads nothing else.
- **The browser draws it anyway:** the same way as for an SVG someone chooses, or one in the page's own code.

**Cost:** it can't be enlarged without getting blurred, so it's made twice as large as it's shown.

**Revisit when:** people want to change a page's logo as shapes, as they can with an SVG file.

### 190. What a canvas can't draw of a web page's colours is mixed, or painted into its pictures

**Decision:** When a web page is added, a gradient that a canvas doesn't have becomes one colour: all of it, averaged as the browser paints it. Colour filters, masks, turns and see-through pictures are painted into the picture before it's uploaded. A soft glow, a box that a gradient cuts to a shape, becomes a picture of its own.

**Why:**
- **The first colour was often wrong.** React's light grey sections start dark, outside what's seen. A small glow filled its whole box.
- **The browser knows best.** Working out round, turning and layered gradients ourselves would be a lot of code, and still miss new kinds.
- **Logos and icons are what people notice.** Logos that a site turns white stayed black on dark, and icons were plain squares.
- **Glows were solid blocks** that covered words. As one colour each would still have hard edges.
- **Filters are worked out by hand,** as Safari's canvas has none. They came out the same as Chrome's in 60 tries, to within 1 of 255.

**Cost:** a white logo is a white picture on the canvas: its own colours are gone. Mixing colours that are far apart can give a dull one. Each icon is a picture, and a canvas holds 200.

**Revisit when:** a shape can have a fade of several colours, or people run out of pictures.

### 191. What's new for someone is worked out from the comments, and only when they read each thread is kept

**Decision:** A dot marks threads with something new for you: answers where you've written, your name after `@`, your assistant's answers, and new threads on your canvases. Which those are is worked out each time from the comments. Only when you last read each thread is kept: with your account if you signed in, otherwise in your browser. A thread is read when you open it.

**Why:**
- **No list of notifications to keep right.** A comment that's edited, deleted or restored, or a canvas that's gone, needs nothing extra, and no saved comment changes.
- **Most people only type a name** (decision 2). Keeping theirs on the server would let anyone who types it clear their news.
- **Opening is on purpose.** Marking what has been on the screen for a moment would clear things before they're noticed.
- **Every comment** would soon make the dot mean nothing.
- **It starts from now** for each person, so nobody begins with years of news.

**Cost:** a typed name has it on one device only, and loses it with another name. An agent of your own answers in your name through a token (decision 112), so its answers aren't marked. Nothing reaches someone who doesn't open the app.

**Revisit when:** people want emails or phone notifications, or to follow or mute a thread.

### 192. On a phone, a canvas is for reading and commenting

**Decision:** On a phone (a touch screen of a phone's size, either way up) the tools, the bar for what's selected and the layers are gone, and items can't be changed. A finger always moves the view, also from an item. Comments work in full, with a **New comment** button, and so do the assistants. Tablets and computers don't change, nor does a small window on a computer.

**Why:**
- **Editing on so small a screen is hard, however it's arranged** (decision 182 was the tidiest we got). Reading and answering is what a phone is good for.
- **The canvas gets almost the whole screen,** and nothing's moved by accident while looking around. Before, a finger on an item moved it, and the more items, the less room there was to pan from.
- **A change can still be asked for** in a comment, and an assistant makes it.
- **By touch and size, unlike decision 182:** a small window has a mouse, and a tablet has the room.
- **Only in the app's interface.** It isn't a permission, so the server has no rule for it, and nothing stored changes.

**Cost:** no quick sticky note and no ticking off a checklist on a phone.

**Revisit when:** people miss one of those: each can come back by itself.

### 193. The canvas's top row shows only what changes, and an empty canvas says where to begin

**Decision:** At the right of the top row are the connection's dot, who's here and the comments button. **History**, where threads open, the theme, **Help**, the shortcuts, changing your name and signing out are in the canvas's **⋯** menu, as they already were on phones. In the middle of a canvas with nothing on it are three buttons: **Add a comment**, **Add a sticky note** and **Ask an assistant**.

**Why:**
- **Someone new saw about a dozen things at the top,** themselves twice among them, and nothing that said how to begin. The 15 tools are pictures, and a click on an empty canvas does nothing.
- **What's left in the row changes by itself** (the connection, the people, the comments) or is used all the time. The rest is set once, or looked up now and then.
- **One menu on every screen,** so there's one place to look and one set of items to keep right.
- **Buttons rather than a sentence:** they do what they say, and show the key to learn.

**Cost:** **History** and **Help** take a click more, and the menu is long.

**Revisit when:** people look for **History** and don't find it. It can go back in the row by itself.

## Not done yet

These were left out deliberately for the demo. Each is the next step if its trigger happens.

| Not done | Add when |
|---|---|
| Edit history | Readers need to see what an edited comment said before |
| Changing the items a type of canvas starts with | People want to move or delete those too. They are fixed, in `src/client/canvas/items.tsx`; the ones people add are stored (decision 59). |
| Resizing notes, and merging two people's typing in one note | People need bigger notes, or write in the same note at the same time |
