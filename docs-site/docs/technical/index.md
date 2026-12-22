---
title: Technical overview
sidebar_label: Overview
---

# Technical overview

Canvas Comments is a realtime commenting prototype. People pin comment threads to points on a pan-and-zoom canvas, and every connected browser sees changes immediately over WebSockets.

This section is for developers. For how to use the app, see the [user guide](../user-guide/index.md).

## Architecture

One Node.js process does everything:

```text
 Browser (React + Vite build)                    Node server (one process)
┌──────────────────────────────┐   GET /, /assets/*   ┌──────────────────────────────┐
│ App                          │ ───────────────────▶ │ static files: dist/client,   │
│  ├─ InfiniteCanvas           │   GET /docs/*        │ docs-site/build, site/dist   │
│  │   ├─ items (DOM + three)  │ ───────────────────▶ │                              │
│  │   └─ CommentPins          │                      │ GET /api/threads, POST /mcp  │
│  └─ CommentsPanel            │   WebSocket /ws      │                              │
│ useRealtime ◀──────────────▶ │ ◀──────────────────▶ │ ws handler ─▶ threads.ts     │
└──────────────────────────────┘   JSON messages      │              (rules)         │
                                                      │            ─▶ ThreadStore    │
                                                      │               (memory+files) │
                                                      └──────────────┬───────────────┘
                                                                     ▼
                                                      <DATA_DIR>/threads/<id>.json
```

- **The server** is the single source of truth. Clients send intents ("add this comment"), the server validates them, applies them, saves the thread, and broadcasts the whole updated thread to everyone. See [Realtime protocol](realtime-protocol.md).
- **Storage** is one JSON file per thread, with every thread also held in memory. See [Data model and storage](data-model.md).
- **The canvas** is plain DOM moved with one CSS transform, with three.js only for the 3D models. See [Canvas internals](canvas.md).
- **The client** is React 19 with Tailwind CSS v4. See [Client application](client.md).
- **Hosting** is a single Railway instance with a volume for the JSON files. Railway deploys `main` after GitHub Actions CI passes. See [Deployment and CI](deployment.md).

## Tech stack

| Area | Choice |
|---|---|
| Language | TypeScript (strict), shared types in `src/shared/protocol.ts` |
| Server | Node 26 (LTS), `node:http`, [`ws`](https://github.com/websockets/ws) |
| Client | React 19, Vite, Tailwind CSS v4, three.js (3D models, loaded lazily) |
| Storage | JSON files on disk |
| Hosting | Railway, with a volume mounted at `/data` |
| Tests | Vitest: unit tests for the rules and logic, and tests of the running server over `/ws` and `/mcp`. See [Local development](local-development.md#unit-tests) |
| Lint | oxlint, with the React hooks rules as errors |
| CI | GitHub Actions: typecheck, lint, formatting, tests, build (app and docs) |
| Docs | Docusaurus, served by the app at `/docs` |
| Website | Astro, served by the app at `/`. See [The website](website.md) |

## Design decisions

The reasoning behind the main choices, with their costs and when to revisit them, is recorded in `DECISIONS.md` at the root of the repository. Read it before changing anything structural, and add to it when you make a decision of similar weight.

## Known limitations

These are deliberate for a demo:

- No authentication: usernames are an honour system, so author-only actions are not security.
- One instance only: state lives in memory and on one volume.
- Rate limits are per IP address, so people behind one office network share them. See [Rate limits](realtime-protocol.md#rate-limits).
- No automated UI tests: the interface is checked by hand in a browser. Unit tests cover the rules and logic.
- Canvas items are hard-coded in `src/client/canvas/items.tsx`.
