---
title: Local development
sidebar_label: Local development
---

# Local development

## Prerequisites

- **Node.js 22** or later. The repository's `.nvmrc` pins 22, so `nvm use` picks it up.
- npm, which comes with Node.

## Install

```bash
npm install                 # the app
npm ci --prefix docs-site   # the documentation site (needed for npm run build)
```

## Run the app

```bash
npm run dev
```

This starts two processes:

| Process | Port | What it does |
|---|---|---|
| `dev:server` | 3001 | The Node server, restarted on change by `tsx watch` |
| `dev:client` | 5173 | Vite with hot reload. Forwards `/ws`, `/api`, `/healthz` and `/docs` to the server |

Open http://localhost:5173. To see realtime behaviour, open a second window, and give it a different username: use a private window, since the username is kept in `localStorage`.

Comments are saved to `./data/threads/`, which git ignores. Delete that folder to start fresh.

## Run the documentation site

```bash
npm run docs:dev
```

Opens http://localhost:3000/docs/ with live reload. See [Maintaining the documentation](documentation.md).

## Checks

```bash
npm run typecheck   # client and server TypeScript projects
npm run build       # client → dist/client, server → dist/node, docs → docs-site/build
```

CI runs both on every push and pull request. The docs build fails on broken links.

## Measure canvas performance

After a change to the canvas, compare its cost before and after on the same machine:

```bash
npm run build
npm run bench:canvas
```

It needs Google Chrome. See [Canvas internals](canvas.md#performance) for what it measures.

## Run a production build locally

```bash
npm run build
npm start           # serves everything on $PORT, default 3001
```

Then open http://localhost:3001 for the app and http://localhost:3001/docs/ for the docs.

## Environment variables

All are optional.

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3001` | HTTP port. Railway sets it. |
| `DATA_DIR` | `RAILWAY_VOLUME_MOUNT_PATH`, then `data` | Folder for `threads/*.json` |
| `RAILWAY_VOLUME_MOUNT_PATH` | Set by Railway when a volume is attached | Used when `DATA_DIR` is not set |
| `CLIENT_DIR` | `dist/client` | Built client files |
| `DOCS_DIR` | `docs-site/build` | Built documentation |
| `SERVER_PORT` | `3001` | Development only: where Vite forwards requests |

## Testing changes

There is no automated test suite yet. Before pushing:

1. Run `npm run typecheck` and `npm run build`.
2. Test in a browser, with two users when the change affects realtime behaviour.
3. For canvas changes, check panning, zooming (wheel, pinch, buttons, keys), and that pins stay on their points.

Driving Chrome with Playwright works well for repeatable checks. Keep such scripts outside the repository, or add a proper test suite (see the "Not done yet" table in `DECISIONS.md`).

## Editor setup

VS Code only reads files named `tsconfig.json`. The root `tsconfig.json` covers the client. `src/server/tsconfig.json` extends `tsconfig.server.json`, so server files get Node's types in the editor. The build uses `tsconfig.server.json` directly.
