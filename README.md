# Canvas Comments

Realtime threaded comments pinned to a pan-and-zoom canvas. People drop comment threads on exact spots of the canvas, reply, like, edit, delete and resolve them, and everyone sees each change immediately over WebSockets.

This is a demo. There are no accounts: you pick a username and an avatar colour, and anyone can pick any name.

**Live demo:** https://canvas-comments-production.up.railway.app · **Docs:** [/docs/](https://canvas-comments-production.up.railway.app/docs/)

## Features

- **Infinite canvas** with pan and zoom (mouse, trackpad, touch, keyboard) and example items, including two 3D models.
- **Pinned threads:** click any spot to comment. Each pin remembers the item under it and your zoom level.
- **Conversations:** nested replies, likes, editing, deletion, resolve and reopen, and "… is typing" indicators.
- **Two ways to read threads:** in the side panel, or in a card beside the pin.
- **Playback** steps through every comment in the order it was written, moving the canvas to each pin.
- **Keyboard and screen readers:** every action works without a mouse. Press **?** to see the shortcuts.

## Stack

- **One TypeScript service:** a Node HTTP server that serves the built React client, a `/ws` WebSocket endpoint, the docs at `/docs`, and a small read-only API.
- **Client:** React 19, Vite, Tailwind CSS v4, three.js for the 3D models.
- **Storage:** one JSON file per thread in `<DATA_DIR>/threads/<threadId>.json`, also held in memory. Writes go to a temp file and are renamed into place, queued per thread.
- **Hosting:** Railway, single instance, with a volume for the JSON files.

```text
src/
  shared/          Types, limits and messages shared by client and server (protocol.ts)
  server/          HTTP + WebSocket server, comment rules (threads.ts), storage (store.ts), test content (seed.ts)
  client/          React UI: board state (App.tsx), panel, thread cards, composer, playback, dialogs
  client/canvas/   Infinite canvas: camera maths, input, items, 3D models, pins
scripts/           Canvas performance benchmark
docs-site/         Documentation site (Docusaurus), served at /docs
```

See [Project structure](docs-site/docs/technical/project-structure.md) for every file.

## Running locally

Requires Node 22+.

```sh
npm install
npm ci --prefix docs-site   # documentation site, needed by npm run build
npm run dev                 # server on :3001, Vite on :5173 (proxies /ws, /api and /docs)
```

Open http://localhost:5173 in two browser windows with different usernames to see realtime updates. Data is written to `./data/`, which git ignores.

To fill the canvas with test users, threads and replies:

```sh
npm run seed                # then restart npm run dev; npm run seed -- --help for options
```

## Checks

```sh
npm run typecheck   # client, server and tests
npm run lint        # oxlint, including the React hooks rules
npm test            # unit tests (Vitest): comment rules, storage, playback order
npm run build       # client -> dist/client, server -> dist/node, docs -> docs-site/build
npm start           # production server on $PORT (default 3001), docs at /docs/
```

CI runs typecheck, lint, tests and build on every push and pull request. After canvas changes, also run `npm run bench:canvas` (after `npm run build`).

## Documentation

Full documentation is served by the app at [`/docs/`](https://canvas-comments-production.up.railway.app/docs/), built from `docs-site/` with Docusaurus:

- **User guide:** how to use the canvas and comments, in plain language. [Read it on GitHub](docs-site/docs/user-guide/index.md).
- **Technical:** architecture, data model, realtime protocol, canvas internals, client, local development, deployment. [Read it on GitHub](docs-site/docs/technical/index.md).

The pages also read well on GitHub, without the docs site's sidebar and note styling.

Run `npm run docs:dev` for a live preview. The reasons behind the main design choices are in [`DECISIONS.md`](DECISIONS.md). Contributors and coding agents: see [`AGENTS.md`](AGENTS.md). Every behaviour change must update the docs in the same commit.

## Deploying to Railway

1. In Railway, create a project, choose **Deploy from GitHub repo** and pick this repository. `railway.json` sets the build command, start command and health check.
2. On the service, add a **Volume**, mounted at `/data`. The server uses `RAILWAY_VOLUME_MOUNT_PATH` automatically. Without a volume, comments are lost on every deploy.
3. Under **Settings → Networking**, generate a public domain.
4. Under **Settings → Source**, keep auto-deploys on for `main` and turn on **Wait for CI**. Railway then deploys each push only after the GitHub Actions `CI` workflow passes.

Keep the service at **one replica**: the volume and the in-memory state both belong to a single instance.

Optional environment variables: `DATA_DIR` (overrides the storage folder), `PORT` (Railway sets it), `CLIENT_DIR`, `DOCS_DIR`, `TRUST_PROXY` (only behind a non-Railway proxy that sets `X-Forwarded-For`).

## How long it took

Built in one afternoon: **about 4 hours 15 minutes**, from creating the repository at 14:41 to making it public at about 19:55 on 5 December 2026 (CET). That covers 36 commits, about 4,100 lines of application code, 77 unit tests, 18 documentation pages and 29 recorded decisions. It was built with [Claude Code](https://claude.com/claude-code) as a pair programmer: commits carry its co-author line.

Times come from the repository's creation date and the commit history, so they measure elapsed time, not time spent typing.

| Time (CET) | Took | Phase | What was built |
|---|---|---|---|
| 14:41–15:43 | ~1 h | Foundation | Realtime threaded comments over WebSockets, JSON file storage, Tailwind styling, Railway hosting with CI, the decisions log |
| 15:51–16:34 | ~45 min | Canvas | Pan-and-zoom canvas with 3D models, comments pinned to spots at the commenter's zoom, editing and resolving, the documentation site, avatars |
| 16:57–17:56 | ~1 h | Collaboration | Faster canvas rendering with a benchmark, comment playback, "is typing" indicators, a styled delete dialog, threads beside their pin (Pinned view), a position required for every thread |
| 18:26–19:11 | ~45 min | Polish and accessibility | Test content generator, text sizing, a less jumpy new comment box, screen reader support, the **+** button, the keyboard shortcuts dialog |
| 19:26–19:55 | ~30 min | Quality and release | Unit tests and linting, resolve and reopen history in conversations, rate limits, MIT licence, public repository |

## Licence

[MIT](LICENSE).

## Limitations (by design, for a demo)

- No authentication. Usernames are honour-system, so "only the author can delete" is not security.
- Everything is in memory on a single instance, which is fine for demo-scale data.
- Rate limits per IP address (connections, new threads, other changes), and caps on threads and comments, keep the public demo usable. They're not a defence against a determined attacker.
- Canvas items are fixed examples; they can't be added or moved.
- No automated UI tests. Unit tests cover the rules and logic; the interface is checked by hand.
