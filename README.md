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
  client/canvas/       Infinite canvas: camera maths, input handling, placeholder items, 3D models, pins
docs-site/             Documentation site (Docusaurus), served at /docs
```

## Running locally

Requires Node 22+.

```sh
npm install
npm ci --prefix docs-site   # documentation site, needed by npm run build
npm run dev        # API/WebSocket server on :3001, Vite on :5173 (proxies /ws, /api and /docs)
```

Open http://localhost:5173 in two browser windows with different usernames to see realtime updates. Data is written to `./data/threads/`, which git ignores.

```sh
npm run typecheck
npm run build      # client -> dist/client, server -> dist/node, docs -> docs-site/build
npm start          # production server on $PORT (default 3001), docs at /docs/
```

## Documentation

Full documentation is served by the app at [`/docs/`](https://canvas-comments-production.up.railway.app/docs/), built from `docs-site/` with Docusaurus:

- **User guide**: how to use the canvas and comments.
- **Technical**: architecture, data model, realtime protocol, canvas internals, deployment.

Run `npm run docs:dev` for a live preview. Contributors and coding agents: see [`AGENTS.md`](AGENTS.md); every behaviour change must update the docs.

## Deploying to Railway

1. In Railway, create a project, choose **Deploy from GitHub repo** and pick this repository. `railway.json` sets the build command, start command and health check.
2. On the service, add a **Volume**, mounted at `/data`. The server uses `RAILWAY_VOLUME_MOUNT_PATH` automatically. Without a volume, comments are lost on every deploy.
3. Under **Settings → Networking**, generate a public domain.
4. Under **Settings → Source**, keep auto-deploys on for `main` and turn on **Wait for CI**. Railway then deploys each push only after the GitHub Actions `CI` workflow (typecheck + build) passes.

Keep the service at **one replica**: the volume and the in-memory state both belong to a single instance.

Optional environment variables: `DATA_DIR` (overrides the storage folder), `PORT` (Railway sets it), `CLIENT_DIR`, `DOCS_DIR`.

## Limitations (by design, for a demo)

- No authentication. Usernames are honour-system, so "only the author can delete" is not security.
- Everything is in memory on a single instance, which is fine for demo-scale data.
- No rate limiting.
