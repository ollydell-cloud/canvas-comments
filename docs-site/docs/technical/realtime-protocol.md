---
title: Realtime protocol
sidebar_label: Realtime protocol
---

# Realtime protocol

Clients talk to the server over one WebSocket at `/ws`. Every message is a JSON object with a `type` field. The exact types are `ClientMessage` and `ServerMessage` in `src/shared/protocol.ts`.

## Connection lifecycle

1. The client opens `ws(s)://<host>/ws`.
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
| `canvas.create` | `name`, `template`, `requestId?` | New canvas. `template` is `"blank"` (only the grid) or `"demo"` (the demo items). Answered with `canvas.upsert` |
| `canvas.rename` | `canvasId`, `name` | Anyone can rename an unlocked canvas; on a locked one, only its owner |
| `canvas.lock` | `canvasId`, `locked` | Owner only. While locked, the server refuses every change to the canvas or its threads from anyone else. Answered with `canvas.upsert` |
| `canvas.delete` | `canvasId` | Owner only. Deletes the canvas, its threads and its thumbnail. Answered with `canvas.remove` |
| `canvas.thumbnail` | `canvasId`, `key`, `image` | A picture of the canvas's items (see [Canvas internals](canvas.md#thumbnails)). From someone on that canvas; on a locked canvas, its owner. Ignored if the stored thumbnail already has this `key`. Answered with `canvas.upsert` |
| `thread.create` | `body`, `anchor`, `requestId?` | New thread whose first comment is `body`, pinned at `anchor`. Required: a thread without a position is refused. `requestId` is optional (see [Request ids](#request-ids)) |
| `comment.add` | `threadId`, `parentId`, `body` | New comment; `parentId: null` adds at the top level |
| `comment.edit` | `threadId`, `commentId`, `body` | Author only |
| `comment.like` | `threadId`, `commentId` | Toggles the sender's like |
| `comment.delete` | `threadId`, `commentId` | Author only; see the deletion rules in [Data model](data-model.md#rules) |
| `thread.resolve` | `threadId`, `resolved` | `true` resolves, `false` reopens. The server adds the event to `thread.events` |
| `thread.move` | `threadId`, `anchor`, `requestId?` | Moves a thread's pin: a new anchor (position, item, zoom). Its starter or the canvas's owner (see [Data model](data-model.md#rules)). Answered with `thread.upsert`, carrying the `requestId` to the sender; an unchanged anchor is answered to the sender only |
| `history.get` | `requestId?` | The canvas's history; answered with `history` |
| `threads.resolve` | `threadIds`, `requestId?` | Resolves many threads in one request (**Resolve all**). Threads still open are resolved; missing or already resolved ones are skipped, not an error. 1 to 500 ids (`LIMITS.batchMax`) |
| `typing` | `threadId` | The sender is writing a comment in that thread; `null` when they stop. Not saved. Unknown threads count as `null`, without an error |

## Server → client

| `type` | Fields | Sent |
|---|---|---|
| `snapshot` | `canvas`, `threads` | After a `hello` with a canvas, to that client only: the canvas and its threads |
| `canvases` | `canvases` | To clients on the index: every canvas with `threads`, `open`, `updatedAt` (latest activity) and `online` (who has it open), oldest first (by `createdAt`), so new canvases add to the end |
| `canvas.upsert` | `canvas`, `requestId?` | After `canvas.create`, `canvas.rename`, `canvas.lock` or `canvas.thumbnail`, to clients on that canvas; the creator's copy carries its `requestId` |
| `canvas.remove` | `canvasId`, `by` | After `canvas.delete`, to clients on that canvas. They're then on no canvas: their next `hello` takes them elsewhere |
| `thread.upsert` | `thread`, `requestId?` | To everyone, after any change to a thread. It carries the **whole** thread. The sender of a `thread.create` with a `requestId` gets its own copy with that id |
| `threads.upsert` | `threads`, `requestId?` | To everyone, after a `threads.resolve`: every thread it changed, in one message, so clients update once. The sender's copy carries its `requestId`; if nothing changed, only the sender gets it, with `threads: []` |
| `thread.remove` | `threadId`, `by` | To everyone, when a thread's last comment is deleted. `by` is who deleted it, so their own client can remove it at once while others keep it in their list until they choose |
| `history` | `entries`, `since`, `requestId?` | To the sender of `history.get`: up to 500 entries, latest first, recorded and rebuilt (see [Data model](data-model.md#history)). `since` is when recording began, or null |
| `history.add` | `entry` | To everyone on a canvas, after a change is recorded |
| `presence` | `authors` | To everyone on a canvas, when someone opens or leaves it. Sorted, unique names |
| `typing` | `typing` | Thread ID → sorted names of people writing in it, on one canvas. To the new client after `hello`, and to everyone on the canvas when it changes |
| `avatars` | `avatars` | Username → colour for everyone who has chosen one. To the new client after `hello`, or to everyone when a colour changes |
| `error` | `message`, `requestId?`, `code?` | Only to the client whose message failed, with the message's `requestId` if it had one. `code: "canvas-not-found"` marks a `hello` for a canvas that doesn't exist |

Sending whole threads rather than diffs keeps clients from drifting out of sync. Thread sizes are small, so the extra bytes don't matter. See `DECISIONS.md` for when to revisit this.

## Request ids

Updates are broadcast, so a client can't otherwise tell which change answers its own request. A `thread.create`, `thread.move`, `threads.resolve`, `history.get` or `canvas.create` can carry a `requestId`: any string of 1 to 64 characters (`LIMITS.requestIdMax`), chosen by the client and unique on its connection.

- **Server:** `cleanRequestId()` in `src/server/threads.ts` reads it, and leaves out anything invalid rather than refusing the message. When the change is saved, `publish()` in `src/server/index.ts` sends everyone else the plain `thread.upsert` or `threads.upsert`, and the sender the same message with its `requestId`. If the message fails, including at the rate limit, the `error` carries it.
- **Client:** `request()` in `useRealtime` numbers its requests (`t1`, `t2`, …) and returns a promise of the answer, or rejects with the error message. `createThread(body, anchor)` resolves with the saved thread; `resolveThreads(threadIds)` sends `threads.resolve` in batches of `LIMITS.batchMax` and resolves with the threads the server changed. It returns `null` if the socket isn't open (nothing was sent). If the connection drops first, the promise rejects: ids belong to one connection, and the reconnect `snapshot` will include the thread if it was saved.

The ids aren't stored, and no other message uses them yet.

## Batches

`threads.resolve` resolves many threads as one request rather than one message per thread:

- **Rate limit:** it counts as one action, however many threads it holds, so **Resolve all** works with hundreds of open threads.
- **All at once:** `resolveThreads()` in `src/server/threads.ts` changes every thread in memory before anything is saved or sent, so no other message lands between them, and they share one time. The files are then written in parallel, and one `threads.upsert` goes out.
- **Skipping, not failing:** a thread that was deleted or resolved in the meantime is left out, and the rest still go through. The reply lists only the threads that changed.
- **Size:** at most `LIMITS.batchMax` (500) ids, which keeps the message well under the 64 KB limit. The client splits larger sets.

## Typing indicators

"Ann is typing…" uses the `typing` messages. They are signals, not data: the server keeps them in memory (`typing` map and `setTyping()` in `src/server/index.ts`) and never writes them to disk.

- **Client:** `useTypingSignal()` in `src/client/typing.tsx` sends `typing` with the thread ID when the text in a reply or **Add to thread** box changes, at most once every 2 seconds. It sends `threadId: null` once when the box is emptied, sent, cancelled, left (blur) or removed. Edits don't count. It uses `notify()` from `useRealtime`, which drops the message silently when offline instead of showing an error.
- **Server:** each signal starts a timer of `LIMITS.typingTtlMs` (5 seconds). A repeat resets it; when it runs out, or the sender disconnects or adds a comment, the entry goes. The server broadcasts the whole `typing` state, only when it changes, so repeats cost nothing for other clients.
- **Display:** `App.tsx` removes your own name, then shows the rest in the thread (above the reply box), on the list entry, and as a bubble on the pin.

So the indicator disappears at most 5 seconds after someone stops typing, even if their browser closes without saying so.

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

- **Heartbeat:** every 30 seconds the server pings each connection, and terminates any that didn't answer the previous ping, such as a laptop that went to sleep.
- **Reconnection:** `useRealtime` reconnects with backoff: 0.5 s, 1 s, 2 s, … up to 10 s. On reconnect it sends `hello` again and receives a fresh `snapshot`, so missed updates are recovered.
- **While disconnected**, the UI disables sending and shows the connection state in the header.
- **Restarts:** on shutdown the server closes sockets with code 1012 ("Server restarting"), and clients reconnect when it's back.

## Rate limits

The app is public with no sign-in, so `src/server/rateLimit.ts` limits each visitor, identified by IP address. Every tab from the same address shares the limits. Values are in `RATE_LIMITS`:

| What | Limit | When exceeded |
|---|---|---|
| Open connections | 10 at once | The connection is closed with code 1008, "Too many connections" (the client keeps retrying with backoff) |
| `thread.create` | Bursts of 5, then 5 a minute | `error`: "You're adding comments to new spots too quickly. Try again in N s." |
| `canvas.create` | Bursts of 3, then 3 a minute | `error`: "You're creating canvases too quickly. Try again in N s." |
| `hello` and every other change (`comment.*`, `thread.resolve`, `thread.move`, `threads.resolve`, `history.get`, `canvas.rename`, `canvas.lock`, `canvas.delete`, `canvas.thumbnail`) | Bursts of 30, then 30 a minute. A `threads.resolve` counts once, however many threads it holds | `error`: "You're doing that too quickly. Try again in N s." |
| `typing` | Not limited | Clients already send it at most every 2 s, and it expires by itself |

Each limit is a `TokenBucket`: it holds up to the burst size and refills steadily, so normal use never notices it. `RateLimiter` keeps one bucket per visitor and kind, and the heartbeat drops buckets that have refilled.

**The visitor's address:** behind a proxy, every connection comes from the proxy, so `visitorAddress()` takes the address from a header instead:

- **On Railway** (`RAILWAY_PROJECT_ID` is set): `X-Real-IP`, which Railway's edge sets. `X-Forwarded-For` isn't used there: Railway doesn't document it.
- **With `TRUST_PROXY=1`:** the last `X-Forwarded-For` entry, the one the nearest proxy added. Earlier entries come from the client and could be invented to dodge the limits.
- **Otherwise:** the connection's own address.

## HTTP endpoints

| Path | Returns |
|---|---|
| `GET /` | A redirect (302) to `/dashboard` |
| `GET /favicon.svg`, `/favicon.ico`, `/favicon-32.png`, `/apple-touch-icon.png`, `/icon-512.png` | The app's icon (from `public/`) |
| `GET /healthz` | `{ "ok": true, "threads": <count>, "canvases": <count> }`. Railway uses it as the health check |
| `GET /api/threads` | All threads, newest first (read-only); `?canvas=<id>` for one canvas |
| `GET /api/canvases` | The same list as the `canvases` message (read-only) |
| `GET /thumbnails/<canvasId>` | The canvas's thumbnail image, cached for a year (its address has `?v=`); 404 if it has none |
| `GET /docs/…` | This documentation |
| `GET /c/<canvasId>` | The built client's `index.html`, with the canvas's title and link-preview tags (Open Graph and Twitter: name, comment counts, thumbnail as `og:image`, or the app's icon, `/icon-512.png`, as a small card without one) added by `withPageMeta()` in `src/server/pageMeta.ts`, so apps such as Slack can preview the link without running the app. Unknown canvases get the plain page |
| Anything else | The built client; unknown paths get `index.html` |

All writes go through the WebSocket. There are no write endpoints over HTTP.
