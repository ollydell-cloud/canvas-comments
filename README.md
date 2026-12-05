# Canvas Comments

A prototype of realtime threaded comments. Several people can post, reply, like and delete, and everyone sees the changes immediately over WebSockets. The long-term goal is to attach these threads to objects on an infinite canvas.

This is a demo. There are no accounts: you pick a username, and anyone can pick any name.

**Live demo:** https://canvas-comments-production.up.railway.app

## Stack

- **One TypeScript service**: a Node HTTP server that serves the built React client, a `/ws` WebSocket endpoint and a small read-only API.
- **Client**: React + Vite.
- **Storage**: one JSON file per thread in `<DATA_DIR>/threads/<threadId>.json`. Threads are loaded into memory at startup and written back after every change. Each write goes to a temp file and is renamed into place, and writes to the same thread are queued so they land in order.
- **Hosting**: Railway, with a volume for the JSON files.

```
src/
  shared/protocol.ts   Types for threads, comments and WebSocket messages (used by both sides)
  server/index.ts      HTTP + WebSocket server, presence, heartbeat
  server/threads.ts    Comment rules: create, add, reply, like, delete
  server/store.ts      In-memory store persisted as JSON files
  client/              React UI (username gate, thread list, composer)
  client/canvas/       Infinite canvas: camera maths, input handling, placeholder items, 3D models
```

## Running locally

Requires Node 22+.

```sh
npm install
npm run dev        # API/WebSocket server on :3001, Vite on :5173 (proxies /ws and /api)
```

Open http://localhost:5173 in two browser windows with different usernames to see realtime updates. Data is written to `./data/threads/`, which git ignores.

```sh
npm run typecheck
npm run build      # client -> dist/client, server -> dist/node
npm start          # production server on $PORT (default 3001)
```

## Behaviour

- **Create** a thread: click anywhere on the canvas (a click, not a drag), type, and press Enter. The thread is pinned at that point in canvas coordinates, and remembers which item it was dropped on and your zoom level. The canvas pans so the new comment box sits in the centre.
- **Open** a thread: click its pin, or click it in the comments list. From the list, the canvas centres the pin at the zoom the commenter used, so you see what they saw. **Show on canvas** in the thread view does the same.
- **Edit**: only the author can edit a comment. Edited comments show "(edited)".
- **Resolve / Reopen**: anyone can resolve a thread or reopen it. The list filters by **Open**, **Resolved** or **All**, and the canvas shows only the pins that match.
- **Add to** a thread: a new top-level comment in it.
- **Reply** to a specific comment: comments nest.
- **Like**: toggles your like; hover to see who liked.
- **Delete**: only the author can delete a comment. A comment that has replies becomes a "Comment deleted" placeholder. One without replies is removed, along with any placeholders that are left with no replies. A thread disappears when its last comment goes.
- **Presence**: the header shows how many people are connected.
- **Sending**: Enter sends a comment; Shift + Enter adds a new line. Escape closes the new comment box, then the open thread.
- **Pins** stay the same size on screen at every zoom. They show the author's initial, a ✓ when resolved, and the number of comments when there are replies.
- Threads created before pins existed have no position. They appear in the list as "Not on the canvas".

## Canvas

The main area is a pan-and-zoom canvas with five placeholder items: two 3D models (three.js), a sticky note, an image and a checklist component. Comments sit in a side panel, which the header button shows or hides. The panel shows either the list of threads or one open thread.

| Action | Input |
|---|---|
| Pan | Drag the background, scroll with a trackpad or wheel, or drag with one finger |
| Zoom at the pointer | Pinch (trackpad or touch), or ⌘/Ctrl + scroll |
| Zoom in / out | `+` / `−`, or the buttons at the bottom left |
| Reset to 100% | `0`, or click the zoom percentage |
| Fit all items | `1`, or **Fit** |

Zoom ranges from 10% to 6400%. The 3D models render sharper as you zoom in, up to a 4096-pixel drawing size each (about 680% for the larger model on a high-resolution screen), then soften slightly. The code is in `src/client/canvas/`: `camera.ts` holds the pan and zoom maths, `InfiniteCanvas.tsx` the input handling and controls, `items.tsx` the placeholder items, and `CommentPins.tsx` the pins and the new comment box. The side panel is `src/client/CommentsPanel.tsx`.

## WebSocket protocol

Connect to `/ws` and send `hello` first. Every message is JSON. See `src/shared/protocol.ts` for the exact types.

| Client → server | Fields |
|---|---|
| `hello` | `author` |
| `thread.create` | `body`, `anchor?` (`{ objectId, x, y, zoom }`) |
| `comment.add` | `threadId`, `parentId` (`null` adds to the thread), `body` |
| `comment.edit` | `threadId`, `commentId`, `body` (author only) |
| `comment.like` | `threadId`, `commentId` |
| `comment.delete` | `threadId`, `commentId` |
| `thread.resolve` | `threadId`, `resolved` (`true` resolves, `false` reopens) |

| Server → client | Fields |
|---|---|
| `snapshot` | `threads` (sent after `hello`) |
| `thread.upsert` | `thread` (the whole thread after any change) |
| `thread.remove` | `threadId` |
| `presence` | `authors` |
| `error` | `message` (sent only to the client that caused it) |

HTTP: `GET /healthz` and `GET /api/threads`.

## Deploying to Railway

1. In Railway, create a project, choose **Deploy from GitHub repo** and pick this repository. `railway.json` sets the build command, start command and health check.
2. On the service, add a **Volume**, mounted at `/data`. The server uses `RAILWAY_VOLUME_MOUNT_PATH` automatically. Without a volume, comments are lost on every deploy.
3. Under **Settings → Networking**, generate a public domain.
4. Under **Settings → Source**, keep auto-deploys on for `main` and turn on **Wait for CI**. Railway then deploys each push only after the GitHub Actions `CI` workflow (typecheck + build) passes.

Keep the service at **one replica**: the volume and the in-memory state both belong to a single instance.

Optional environment variables: `DATA_DIR` (overrides the storage folder), `PORT` (Railway sets it), `CLIENT_DIR`.

## Limitations (by design, for a demo)

- No authentication. Usernames are honour-system, so "only the author can delete" is not security.
- Everything is in memory on a single instance, which is fine for demo-scale data.
- No rate limiting.
