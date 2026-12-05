# Decisions

The main product and technical choices behind Canvas Comments, why we made them, and when to revisit them. The [README](README.md) covers how to run and deploy the app; this file covers the reasons behind it.

Each entry says what we chose, why, what it costs, and what would make us change it.

## Product

### 1. Threads now, canvas later

**Decision:** Ship comment threads as a plain list first. Every thread has an `anchor` field (`{ objectId, x, y }` or `null`) that the server already checks and stores. The UI always sends `null` for now.

**Why:** The hard parts of comments are realtime sync, nesting and deletion, and none of them depend on the canvas. Having the anchor in the data model from the start means the canvas can use it without migrating existing data.

**Revisit when:** The canvas exists. It will set the anchor and filter or position threads by it.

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

### 5. Likes are a list of usernames

**Decision:** Each comment stores the usernames that liked it, and liking again removes your like. Hovering over the like count shows who liked it.

**Why:** Storing names makes the toggle and the "who liked this" list straightforward. A plain count can't do either.

## Technical

### 6. One service for client, API and realtime

**Decision:** A single Node process serves the built React app, the `/ws` WebSocket connection and a small read-only API (`/api/threads`, `/healthz`).

**Why:** There is one thing to deploy and no cross-origin setup. In development, Vite forwards `/ws` and `/api` to the server, so the code is the same in both.

### 7. WebSockets, with the server as the only source of truth

**Decision:** All changes are sent over the WebSocket connection. After any change, the server sends every connected client the whole updated thread (`thread.upsert`) rather than just what changed. The client doesn't show a change until the server confirms it, and it disables posting while disconnected.

**Why:** Sending whole threads makes it impossible for clients to drift out of sync. Waiting for the server avoids having to undo changes it rejects. With threads of demo size, the extra data sent is negligible.

**Cost:** Each action takes one round trip before it appears. Very large threads would send more data than necessary.

**Revisit when:** Threads grow large, or the delay becomes noticeable. At that point, send only the changes and show them before the server confirms.

**Supporting details:**
- The server checks and cleans all input: length limits and control characters.
- Errors go only to the client that caused them.
- The server pings each connection every 30 seconds and drops any that stop answering.
- The client reconnects with an increasing delay, up to 10 seconds.

### 8. One JSON file per thread, all threads in memory

**Decision:** All threads are loaded into memory when the server starts. Each thread is saved to its own file, `<DATA_DIR>/threads/<id>.json`. A write goes to a temporary file first and is then renamed into place, and writes to the same thread are queued so they happen in order. On shutdown, the server waits for pending writes to finish.

**Why:** There is no database to run, the files are easy to read and fix by hand, and a crash can't leave a half-written file. One file per thread keeps each write small.

**Cost:** The app can only run as one instance, and all data has to fit in memory. Nothing in the files records a schema version.

**Revisit when:** The app needs more than one instance, search, or more data than fits in memory. Then move to a database. Postgres is the natural choice on Railway.

### 9. Railway, one instance, with a volume

**Decision:** The app is hosted on Railway as a single instance, with a volume mounted at `/data`. The server finds the volume automatically from `RAILWAY_VOLUME_MOUNT_PATH`. `railway.json` sets the build command, start command and health check.

**Why:** It is cheap and quick to set up, and the volume keeps comments across deploys. A single instance is a requirement of decision 8.

**Cost:** Restarting the app briefly disconnects everyone, and clients reconnect on their own.

### 10. Railway deploys from GitHub after CI passes

**Decision:** GitHub Actions runs a typecheck and a build on every push and pull request (`.github/workflows/ci.yml`). Railway deploys `main` itself, using its GitHub connection with **Wait for CI** turned on.

**Why:** We first deployed from GitHub Actions with `railway up`. That needs a Railway project token, and our Railway account can't create one until it is verified. Railway's own GitHub deploys need no token stored in GitHub and give the same protection: a broken build is never deployed.

**Revisit when:** We need deploy steps that Railway can't run, such as preview environments controlled from Actions or extra steps after a deploy. Verify the account, create a project token and bring back a deploy job.

### 11. Tailwind CSS v4, with colours in CSS variables

**Decision:** The app is styled with Tailwind classes. Colours are defined as CSS variables (`--bg`, `--card`, `--accent` and so on), and Tailwind classes such as `bg-card` and `text-muted` refer to them. Dark mode swaps the variable values when the system is in dark mode, so components need no dark-mode classes. Repeated class lists for buttons and fields are kept in `src/client/ui.ts`.

**Why:** Styles sit next to the markup they apply to, and the colour palette is defined once. The move from hand-written CSS kept the existing look exactly.

**Revisit when:** The app gets a design system or a manual dark-mode switch. A manual switch would need Tailwind's class-based `dark:` mode instead of following the system setting.

### 12. TypeScript types shared by client and server

**Decision:** The message types and limits live in `src/shared/protocol.ts` and are used by both sides. The client and server have separate TypeScript configs (`tsconfig.json`, which Vite builds, and `tsconfig.server.json`, which builds to `dist/node`), both in strict mode.

**Why:** If a message type changes, both sides fail to compile until they are updated, instead of failing while the app is running.

## Not done yet

These were left out deliberately for the demo. Each is the next step if its trigger happens.

| Not done | Add when |
|---|---|
| Sign-in | Anyone outside the demo uses the app |
| Rate limiting | The URL is shared publicly |
| Automated tests for the comment rules in `src/server/threads.ts` | The deletion rules change, or before the canvas work starts |
| Backups of the Railway volume | Comments need to be kept |
| Editing comments | Users ask for it. It needs an edited flag and timestamp. |
