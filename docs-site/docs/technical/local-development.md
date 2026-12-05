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

## Generate test content

To try the app with many people and comments, generate them into your local data folder:

```bash
npm run seed                                   # 50 users, 100 threads, up to 20 replies each
npm run seed -- --users 50 --threads 100 --max-replies 20
npm run seed -- --threads 500 --clear          # replace what's there
npm run seed -- --help                         # all options
```

Then restart the server (stop `npm run dev` and start it again): it reads the data folder only when it starts.

| Option | Default | Meaning |
|---|---|---|
| `--users` | 50 | People commenting. Names are made up from first and last names; about 1 in 6 is a single name |
| `--threads` | 100 | Threads, each started by one comment |
| `--max-replies` | 20 | Most replies in one thread. Most threads get a few; some get close to this |
| `--days` | 14 | Timestamps are spread over this many days before now, so lists and [playback](../user-guide/playback.md) have a realistic order |
| `--resolved` | 0.2 | Share of threads that are resolved |
| `--nesting` | 0.4 | Share of replies that answer another reply instead of the thread |
| `--seed` | 1 | Same seed, same content. Change it for different content |
| `--clear` | off | Delete the existing threads first. Avatar colours are kept |
| `--data-dir` | `DATA_DIR`, else `./data` | Folder to write to |

How it's generated (`src/server/seed.ts`):

- Some people comment much more than others (a long-tail weighting), so a few users have many comments and most have a handful.
- Every pin is on one of the canvas items, at a random spot inside it (kept 8% in from the edges), with that item's `objectId`. Bigger items get more pins, in proportion to their area. Each pin has a saved zoom between 50% and 400%, mostly 100%.
- Text comes from built-in design-feedback phrases. A thread's first comment is mostly about the item it's on (the lighting on the 3D models, the wording on the note, the crop of the image, the progress bar on the checklist). Some replies mention the person they answer (`@Name`). About 30% of comments have likes and 5% are edited.
- Each user gets an avatar colour from the palette, saved to `avatars.json`.
- Threads are written with the same `ThreadStore` as the server, so the files are in the normal format.

It refuses to run on Railway (`RAILWAY_ENVIRONMENT` or `RAILWAY_VOLUME_MOUNT_PATH` set) or with `NODE_ENV=production`.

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
