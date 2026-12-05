---
title: Realtime protocol
sidebar_label: Realtime protocol
---

# Realtime protocol

Clients talk to the server over one WebSocket at `/ws`. Every message is a JSON object with a `type` field. The exact types are `ClientMessage` and `ServerMessage` in `src/shared/protocol.ts`.

## Connection lifecycle

1. The client opens `ws(s)://<host>/ws`.
2. It sends `hello` with its username.
3. The server replies with `avatars` (everyone's avatar colours), a `snapshot` of all threads and the current `typing` state, and broadcasts `presence` to everyone. If the `hello` set a new colour for that name, `avatars` is broadcast to everyone instead.
4. From then on, the client sends intents and receives updates.

The server sends updates only after it has applied and saved a change. The client never updates its own state ahead of the server, so a change appears for its author at the same moment as for everyone else.

## Client → server

| `type` | Fields | Effect |
|---|---|---|
| `hello` | `author`, `color?` | Sets the connection's username, and optionally its avatar colour (`#rrggbb`). Must come first. |
| `thread.create` | `body`, `anchor` | New thread whose first comment is `body`, pinned at `anchor`. Required: a thread without a position is refused |
| `comment.add` | `threadId`, `parentId`, `body` | New comment; `parentId: null` adds at the top level |
| `comment.edit` | `threadId`, `commentId`, `body` | Author only |
| `comment.like` | `threadId`, `commentId` | Toggles the sender's like |
| `comment.delete` | `threadId`, `commentId` | Author only; see the deletion rules in [Data model](data-model.md#rules) |
| `thread.resolve` | `threadId`, `resolved` | `true` resolves, `false` reopens. The server adds the event to `thread.events` |
| `typing` | `threadId` | The sender is writing a comment in that thread; `null` when they stop. Not saved. Unknown threads count as `null`, without an error |

## Server → client

| `type` | Fields | Sent |
|---|---|---|
| `snapshot` | `threads` | After `hello`, to that client only |
| `thread.upsert` | `thread` | To everyone, after any change to a thread. It carries the **whole** thread |
| `thread.remove` | `threadId` | To everyone, when a thread's last comment is deleted |
| `presence` | `authors` | To everyone, when someone says hello or disconnects. Sorted, unique names |
| `typing` | `typing` | Thread ID → sorted names of people writing in it. To the new client after `hello`, and to everyone when it changes |
| `avatars` | `avatars` | Username → colour for everyone who has chosen one. To the new client after `hello`, or to everyone when a colour changes |
| `error` | `message` | Only to the client whose message failed |

Sending whole threads rather than diffs keeps clients from drifting out of sync. Thread sizes are small, so the extra bytes don't matter. See `DECISIONS.md` for when to revisit this.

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

// server → every client
{ "type": "thread.upsert", "thread": { "id": "…", "anchor": { … }, "resolved": false,
  "comments": [ { "id": "…", "parentId": null, "author": "ada", "body": "Is this colour right?", … } ], … } }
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
| `hello` and every other change (`comment.*`, `thread.resolve`) | Bursts of 30, then 30 a minute | `error`: "You're doing that too quickly. Try again in N s." |
| `typing` | Not limited | Clients already send it at most every 2 s, and it expires by itself |

Each limit is a `TokenBucket`: it holds up to the burst size and refills steadily, so normal use never notices it. `RateLimiter` keeps one bucket per visitor and kind, and the heartbeat drops buckets that have refilled.

**The visitor's address:** behind a proxy, every connection comes from the proxy, so `visitorAddress()` takes the address from a header instead:

- **On Railway** (`RAILWAY_PROJECT_ID` is set): `X-Real-IP`, which Railway's edge sets. `X-Forwarded-For` isn't used there: Railway doesn't document it.
- **With `TRUST_PROXY=1`:** the last `X-Forwarded-For` entry, the one the nearest proxy added. Earlier entries come from the client and could be invented to dodge the limits.
- **Otherwise:** the connection's own address.

## HTTP endpoints

| Path | Returns |
|---|---|
| `GET /healthz` | `{ "ok": true, "threads": <count> }`. Railway uses it as the health check |
| `GET /api/threads` | All threads, newest first (read-only) |
| `GET /docs/…` | This documentation |
| Anything else | The built client; unknown paths get `index.html` |

All writes go through the WebSocket. There are no write endpoints over HTTP.
