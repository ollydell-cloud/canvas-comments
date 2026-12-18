---
title: MCP endpoint
sidebar_label: MCP endpoint
---

# MCP endpoint

The server has a [Model Context Protocol](https://modelcontextprotocol.io) (MCP) endpoint at `/mcp`. AI assistants that support remote MCP servers (Claude, ChatGPT, Cursor, VS Code and others) can connect to it and read canvases and their comments. It is **read-only**: no tool changes anything. How people connect is in the user guide, [Use it from an AI assistant](../user-guide/ai-assistants.md).

- Production: `https://canvas-comments-production.up.railway.app/mcp`
- Locally: `http://localhost:3001/mcp` (under `npm run dev` too: the server, not Vite, answers it)

## How it works

`src/server/mcp.ts`, with the official TypeScript SDK (`@modelcontextprotocol/sdk`) and `zod` for the tools' arguments.

- **Transport:** Streamable HTTP, **stateless**. Every `POST /mcp` gets a new `McpServer` and `StreamableHTTPServerTransport` (`sessionIdGenerator: undefined`, `enableJsonResponse: true`), which answer it and are closed when the response ends. No sessions, nothing kept in memory between requests, so there's nothing to clean up and a restart loses nothing. Answers are plain JSON, not an event stream.
- **Other methods:** `GET` (which would open a stream for server messages) and `DELETE` (which would end a session) get 405 with `Allow: POST`, as the spec says for a stateless server.
- **Request body:** at most 64 KB; 413 above that, 400 if it isn't JSON.
- **Rate limit:** 60 requests in a burst, then 60 a minute per visitor (`mcp` in `RATE_LIMITS`), checked in `index.ts` before `handleMcp()`. See [Realtime protocol](realtime-protocol.md#rate-limits).
- **Access:** none needed. The tools return only what `GET /api/canvases` and `GET /api/threads` already serve to anyone, so the endpoint opens nothing new. Who is online is given as a count, not names.
- **Data:** the tools read the stores through `McpData`, built as `MCP_DATA` in `index.ts` (`summaries()`, `store.list()`, and each item store's `live()`), so they see what browsers see, without deleted items. Tests pass plain arrays instead.
- **Links:** each canvas carries its page's address, made from the request's host with `originOf()` (as link previews are).
- **Version:** the server reports itself as `canvas-comments`, version the running release (`RELEASE.version`), or `dev` locally.

## Tools

Every tool is annotated `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, and answers with one text item holding JSON. Canvas positions are world coordinates, rounded to whole units.

| Tool | Arguments | Returns |
|---|---|---|
| `list_canvases` | none | Every canvas, most recently active first: `id`, `name`, `url`, `template`, `locked`, `threads`, `openThreads`, `peopleOnline` (a count), `createdAt`, `updatedAt` |
| `get_canvas` | `canvasId`, `includeResolved` (default false) | The canvas's `id`, `name`, `url`, `template`, `locked`, `updatedAt`; its `threads`, most recently updated first, at most `MAX_THREADS` (200), each with `id`, `resolved`, `resolvedBy`, `pin` (`x`, `y`, and `on`, the item it's pinned to or null), `updatedAt` and `comments` (`id`, `replyTo`, `author`, `text`, `createdAt`, `edited`, `likes` as a count; deleted comments left out); `threadsLeftOut` (`resolved`, `overLimit`); and its `notes` (text, colour), `checklists` (title, tasks), `diagrams` (Mermaid source), `videos` (link), `widgets` (feed, view, key) and `models` (library model id, and `name`: "Bar stool", or "Bar stool legs, piece 2" for a part or piece taken out of one), each with its position. An unknown id is a tool error (`isError: true`) naming `list_canvases` |
| `search_comments` | `query` (1 to 200 characters), `canvasId` (optional), `limit` (1 to `MAX_RESULTS`, 50; default 20) | Comments whose text or author contains the query, case ignored, newest first: `canvasId`, `canvasName`, `url`, `threadId`, `threadResolved`, `commentId`, `replyTo`, `author`, `text`, `createdAt` |

Live data widgets' values aren't included: a widget names its feed, whose data comes over the WebSocket only while someone watches it (see [Live data](live-data.md)).

**Untrusted text:** comments, notes and checklists are written by anyone using the app. The server's instructions and each reading tool's description tell the assistant to treat that text as data, not instructions. That's a hint to the assistant, not a guarantee: assistants with other tools that can act (email, files) should ask before acting on what they read here.

## Trying it

With the server running (`npm run dev`):

```bash
curl -s http://localhost:3001/mcp \
  -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_canvases","arguments":{}}}'
```

Or connect a real client: `claude mcp add --transport http canvas-comments http://localhost:3001/mcp` in Claude Code, or the [MCP Inspector](https://github.com/modelcontextprotocol/inspector) (`npx @modelcontextprotocol/inspector`, transport **Streamable HTTP**). `npm run seed` gives it test content.

Tests are in `src/server/mcp.test.ts`: the tools' results from plain data, and the endpoint over HTTP through the SDK's own client (initialising, listing the tools, calling them), plus the 405 and 400 answers.

## Adding a tool

1. Write the result as a function of `McpData` (add to `McpData` and `MCP_DATA` if it needs another store), and test it in `mcp.test.ts`.
2. Register it in `createMcpServer()` with a `title`, a `description` that says what it returns, a `zod` `inputSchema` with limits on every string and number, and `annotations`.
3. Document it in the table above and, if people would ask for it, in the [user guide](../user-guide/ai-assistants.md).

Tools that **change** data are deliberately not here yet: they need to know who is writing (today a name is typed freely unless someone signs in), and must go through the same rules, saving, `publish()` and `record()` as the WebSocket messages, so changes show up live and in the history. See `DECISIONS.md` (110).
