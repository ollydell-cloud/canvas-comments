# For reviewers

A guide for anyone reviewing Canvas Comments, for example as an interview assignment. It says what was submitted, where to look first, how it was built, and what came after.

**Author:** Oliver Dell · **Live demo:** https://canvas-comments-production.up.railway.app/dashboard · **Website:** https://canvas-comments-production.up.railway.app · **Docs:** https://canvas-comments-production.up.railway.app/docs/

## The submitted version

The assignment was built in one afternoon, on 5 December 2026, and is tagged [`submitted`](https://github.com/ollydell-cloud/canvas-comments/tree/submitted) (commit `97057b0`):

- **Time:** about 4 hours 15 minutes, from creating the repository at 14:41 to making it public at about 19:55 (CET). Times come from the commit history, so they're elapsed time.
- **Size:** 36 commits, about 4,100 lines of application code, 77 unit tests, 18 documentation pages and 29 recorded decisions.
- **What it did:** realtime threaded comments pinned to spots on a pan-and-zoom canvas with 3D models: replies, likes, edits, deletes, resolve and reopen, "is typing", playback, keyboard and screen-reader support, rate limits, and hosting on Railway with CI.

| Time (CET) | Phase | What was built |
|---|---|---|
| 14:41–15:43 | Foundation | Realtime threaded comments over WebSockets, JSON file storage, styling, Railway hosting with CI, the decisions log |
| 15:51–16:34 | Canvas | Pan-and-zoom canvas with 3D models, comments pinned at the commenter's zoom, editing and resolving, the documentation site, avatars |
| 16:57–17:56 | Collaboration | Faster canvas rendering with a benchmark, comment playback, "is typing", threads beside their pin |
| 18:26–19:11 | Polish and accessibility | Test content generator, screen reader support, keyboard shortcuts |
| 19:26–19:55 | Quality and release | Unit tests and linting, resolve and reopen history, rate limits, public repository |

To see exactly that version: `git checkout submitted`, or [browse it on GitHub](https://github.com/ollydell-cloud/canvas-comments/tree/submitted).

## Where to look first

With 30–60 minutes, these show the most:

1. **[`DECISIONS.md`](DECISIONS.md):** why things are the way they are, with the costs of each choice. Decisions 1–29 are from the submitted version.
2. **[`src/shared/protocol.ts`](src/shared/protocol.ts):** every message between browser and server, and the limits.
3. **[`src/server/threads.ts`](src/server/threads.ts)** and its tests: the comment rules. The server checks every change; browsers only send requests.
4. **[`src/client/canvas/InfiniteCanvas.tsx`](src/client/canvas/InfiniteCanvas.tsx):** panning and zooming outside React, one transform per frame, measured with `npm run bench:canvas`.
5. **[Technical docs](docs-site/docs/technical/index.md):** architecture, data model, realtime protocol and canvas internals.

## How it was built

I built it with [Claude Code](https://claude.com/claude-code) as a pair programmer; every commit carries its co-author line. I set the direction and made the product and technical decisions, reviewed the changes, and checked each feature in a real browser, usually with two or more users. `DECISIONS.md` records those choices and their reasons.

## What came after

After the assignment, the project kept going as a showcase, one pull request at a time, each released automatically on deploy (see [Releases](https://github.com/ollydell-cloud/canvas-comments/releases)). The main additions:

- multiple canvases with a dashboard, thumbnails, owners, locking and link previews;
- live cursors, and robot users for demos;
- undo and redo, including deleted comments, after Figma's multiplayer model;
- canvas history, a panel per person, moving threads, a minimap, and light and dark themes;
- sticky notes, and Mermaid diagrams with a live preview;
- optional sign-in with Google or GitHub, which protects a name;
- reconnecting and catching up after sleep or lost network, and a notice when a new version is deployed;
- automatic GitHub releases, nightly encrypted backups, and an AsyncAPI document for the realtime API;
- a [website](https://canvas-comments-production.up.railway.app) about the project, served at `/`.

[Compare the submitted version with today](https://github.com/ollydell-cloud/canvas-comments/compare/submitted...main).

## What I'd do next

- **A database** in place of JSON files, so it can run on more than one server.
- **Bring your own content:** images, PDFs and web pages on the canvas, not only the built-in items.
- **Automated browser tests** for the main flows; today the interface is checked by hand.
