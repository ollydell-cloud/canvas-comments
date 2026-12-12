---
title: AsyncAPI specification
sidebar_label: AsyncAPI specification
---

# AsyncAPI specification

The WebSocket API is described in an [AsyncAPI 3.0](https://www.asyncapi.com/docs/reference/specification/v3.0.0) document, so other tools and people can read it without the source code:

- **The document:** [`/asyncapi.yaml`](pathname:///asyncapi.yaml) on the running app, for example https://canvas-comments-production.up.railway.app/asyncapi.yaml. It's served with `Access-Control-Allow-Origin: *`, so tools on other sites can fetch it.
- **Browse it:** open it in [AsyncAPI Studio](https://studio.asyncapi.com/?url=https://canvas-comments-production.up.railway.app/asyncapi.yaml) for a readable view of every message, with its fields and examples.
- **The source:** `public/asyncapi.yaml` in the repository. Vite copies it into the build.

## What it covers

- **Servers:** production (`wss://canvas-comments-production.up.railway.app/ws`) and local development (`ws://localhost:3001/ws`).
- **One channel,** `/ws`, carrying every message both ways.
- **Operations,** from the server's side: a `receive` operation for each of the 19 messages a client sends, with the messages it's answered with (`reply`), and a `send` operation for each of the 19 messages the server sends.
- **Schemas** for threads, comments, anchors, canvases, history entries, cursors and the release, with the limits from `LIMITS` (name and comment lengths, batch sizes, zoom range).
- **The rules around messages,** in its description: the connection lifecycle, request ids and their single answer, rate limits, the heartbeat and close codes. This page and [Realtime protocol](realtime-protocol.md) explain them in more detail.

## Keeping it up to date

`src/shared/protocol.ts` is the source of truth. `src/server/asyncapi.test.ts` fails if a `ClientMessage` or `ServerMessage` type is missing from the document, or one is there that no longer exists, so `npm test` catches a forgotten update. It also checks a few limits. It doesn't check every field: when you change a message's fields or a limit, update its schema in `public/asyncapi.yaml` too.

To check the document against the AsyncAPI specification, use the [AsyncAPI CLI](https://www.asyncapi.com/tools/cli): `asyncapi validate public/asyncapi.yaml`.
