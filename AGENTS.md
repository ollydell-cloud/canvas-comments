# AGENTS.md

Guidance for AI coding agents and contributors. It's short on purpose, as agents read all of it in every session: the commands, the rules that are easy to break, and where to start. The details are in the technical docs, `docs-site/docs/technical/` (`technical/` below). Read the page for what you're changing first.

## What this is

Canvas Comments: realtime threaded comments, and items such as notes, shapes and live data, on a shared pan-and-zoom canvas that people and AI assistants change together. One Node service serves the website at `/`, the React client (`/dashboard`, `/c/<id>`, `/widgets`), a WebSocket API at `/ws`, an MCP endpoint at `/mcp` and the docs at `/docs/`. It runs on Railway as a single instance: state is in memory and saved to a volume, or to Postgres. The live data feeds can run as a second service.

- Live: https://canvas-comments-production.up.railway.app (the app is at `/dashboard`, the docs at `/docs/`)
- Who it's for, what matters now, what it won't do, and the words to use: `PRODUCT.md`. Read it before deciding what to build.
- How it fits together: `technical/index.md`. What each file is for: `technical/project-structure.md`
- Why things are the way they are: `DECISIONS.md`. Search it before changing anything structural.

## Commands

```bash
npm install && npm ci --prefix docs-site && npm ci --prefix site   # the app, the docs site and the website
npm run dev          # server :3001 + Vite :5173 (open 5173); loads .env if there is one
npm run format       # Prettier; not Markdown or YAML
npm run typecheck    # client, server and tests
npm run lint         # oxlint, React hooks rules included; warnings fail it
npm test             # unit and server tests (Vitest), *.test.ts next to the code
npm run build        # client, server, docs and website; fails on a broken link in the docs
npm run test:browser # the built app in Chrome, two people at once (build first)
npm run seed         # test users, threads and replies in ./data; --help for options
```

**Before finishing a change, run `format`, `typecheck`, `lint`, `test`, `build` and `test:browser`, in that order.** CI runs them on every push and pull request. The rest (previews, benchmarks, and scripts that make pictures, models and airports) are in `technical/local-development.md`.

## To change X, start here

| To change… | Start at | Mind |
|---|---|---|
| Any data or message | `src/shared/protocol.ts` | A new stored field needs a default in `upgrade()` in `src/server/store.ts`: old files must keep loading, and there's no migration step |
| Comments and threads | `src/server/threads.ts` (rules), `threadMessages.ts` | A new message needs its type in `TYPES` and a case in `handleThreadMessage()` |
| Whole canvases | `src/server/canvases.ts` (rules), `canvasMessages.ts` | Anything new saved per canvas must be deleted in `deleteCanvas()` |
| Canvases as files | `src/shared/canvasFile.ts`, `src/server/canvasFiles.ts` | A new stored field of an item goes in `FILE_FIELDS` too, and older files must keep opening (`technical/canvas-file.md`) |
| Items on a canvas | `src/server/<kind>s.ts` (rules), `sharedItems.ts`, `itemMessages.ts` | Every kind is changed, deleted and restored by `SharedItems`, for people and assistants alike |
| A new kind of item | The checklist in `technical/project-structure.md`, A new kind of item | |
| Several items at once | `src/server/items.ts`, `itemMessages.ts` | A message that takes several ids, or an area, must refuse locked items itself |
| Frames, rows and columns | `src/shared/frames.ts`, `autoLayout.ts`, `scaleFrame.ts` | Whatever moves items goes through `carried()`; server code that adds, moves, resizes or deletes them runs in `withLayouts()`, one change at a time per canvas, so nothing slow in there |
| Components and linked copies | `src/shared/components.ts`, `src/server/componentMessages.ts`, `followOriginals()` in `index.ts` | What copies get is worked out from how things are now, never from what changed. A tool or message that changes items needs `requireOwn()` |
| Named colours | `src/shared/colours.ts`, `src/server/colourMessages.ts`, `followColours()` in `index.ts` | A shape's colour and its name (`fill`, `fillName`) go together in whatever compares, copies or undoes them. The same name can be another colour in another frame: compare names, not colours |
| AI assistants' tools | `src/server/mcp.ts`, `MCP_WRITES` in `index.ts` | Same rules, `broadcast()` and `record()` as the matching message, plus `claimToChange()`, `refuseLocked()` and a line in `MCP_WRITES` |
| The assistant in the app | `src/server/assistants.ts`, `aiProviders.ts`, `ollama.ts`; `AssistantPanel.tsx` | Show answers as plain text, never HTML. Never send a person's API key to a browser, or log it |
| 3D models made by Tripo | `src/server/modelMaker.ts`, `modelJobs.ts` | Each one costs the person credits: never retry a start (`technical/ai-assistant.md`) |
| Live data | `src/server/feeds/`, `src/client/feeds.ts`, `canvas/Widgets.tsx` | Try aircraft with `sim.aircraft`, not a real airport. Never use production's `OXYFI_API_KEY` locally: it serves one connection |
| The canvas page | `Board` in `src/client/App.tsx`, and its hooks `use*.ts` | `live` has every item, `rt` only those shown |
| Selecting, copying, drawing | `useSelection.ts`, `useClipboard.ts`, `useHighlighter.ts`, `useEraser.ts`, `usePen.ts` | Select items only through `useSelection()` |
| Undo | `src/client/undo.ts`, `useUndo.ts` | Below |
| Camera and input | `src/client/canvas/InfiniteCanvas.tsx`, `camera.ts` | Below, Canvas performance |
| How an item is drawn | `src/client/canvas/<Kind>s.tsx` | Mark what only belongs on screen `data-ring` or `data-control`, to leave it out of pictures of a frame |
| 3D models | `src/client/canvas/modelScene.ts`, `Models.tsx` | Open every glTF file with `gltfLoader()`; one shared renderer draws them all |
| SVG files | `src/client/svgReader.ts`, `src/shared/svgPath.ts` | Read in a hidden frame: never add `allow-scripts`, and never keep or show the file. What shapes can't show makes it a picture, saying why |
| Diagrams | `src/client/canvas/mermaid.ts` | Always `securityLevel: "strict"` |
| Colours and styles | `src/client/tokens.css`, `src/client/ui.ts` | Tailwind v4 with these tokens, shared with the website |
| The website | `site/src/` | It's served before the app, so it can't use the app's addresses (`dashboard`, `c`, `assets`) |

## Rules

### Server

- **The server is the source of truth.** Clients send intents; the server checks, saves and broadcasts. Never trust or apply a rule only in the client.
- **Every request gets exactly one answer:** its message, `error` or `ok`.
- **Record history:** after a change is saved, call `record()` with a `HistoryType`. A new kind of change also needs a line in `HistoryPanel.tsx`.
- **Rate limits:** a new message that people can repeat needs an entry in `LIMITED` in `index.ts`.
- **Each connection is on one canvas, or on the index.** Send thread changes with `publish()`, and look threads up with `requireThread(ws, id)`, which refuses other canvases' threads.
- **Assistants never hold people back:** claims (`claims.ts`) stop other assistants, not people.

### Client

- **Undo:** the canvas page sends changes with `changes.send` from `useUndo()`, not `rt.send`. A new kind of change needs a `Step` in `undo.ts` (`undoFor()`, `messageFor()`, `inverse()`) and a `requestId`.
- **Canvas performance:** the camera isn't React state. Change it through `apply()` in `InfiniteCanvas.tsx`, which draws once a frame, and don't call `getBoundingClientRect()` in input handlers (use `viewRect`). After such a change, run `npm run bench:canvas` before and after, and update `technical/canvas.md`.
- **Re-rendering:** pins, list entries, `ThreadCard` and `CommentView` are memoised, so keep their props stable: `useCallback` handlers that take an id, and `NOT_TYPING` rather than `[]`. Check with `npm run profile:renders`, and update `technical/client.md`.
- **Positions:** place things on the canvas with `transform`, never `left`/`top` at a fractional point, which Chrome snaps to whole pixels before zooming.
- **Presses:** an element on the canvas that shouldn't pan it or add a comment is a native interactive element, or has `data-no-pan`.
- **Focus** text boxes with `preventScroll: true`, so the browser never scrolls the canvas.
- **Layout shift:** what changes on its own (other people, playback) must not move what's on screen. Reserve the space.
- **React hooks:** leave no dependencies out, and don't write `ref.current` during render. To read the latest props in an effect, use `useEffectEvent`.
- **Use what's there:** `Tooltip` instead of `title`; `CloseButton` (×) to close, with no **Close**, **Done** or close-only **Cancel** buttons; `<Avatar name=… />` beside a person's name, and `textColorFor()` on their colour; `Link` between pages; `clock()` and `dateTime()` from `time.ts` for times, never `toLocaleTimeString()`; `isAircraftFeed()`, not the feed's prefix.
- **Comment boxes:** Enter sends and Shift + Enter adds a line. On touch screens, Enter adds a line and **Send** sends.
- **Phones:** canvases are for reading and commenting there. What changes items checks `readOnly`, comments `isLocked`. Check UI changes on a phone's screen too, both ways up (`technical/client.md`, Phones and touch screens).
- **Credits** for map, weather and location data are required by their licences: keep them on screen.

### Tests

- **Change or add tests with the code.** Rules have unit tests. A message or tool is tested on the running server, in `server.test.ts` or the `*Messages.test.ts` for its area.
- **Browser tests** (`browser-tests/`) are for main flows and bugs they missed: keep them few and quick. Wait for what should show, never for a time.
- **Check other UI changes in a real browser,** as two people if it's realtime. Keep throwaway scripts out of the repository.

## Keep the documentation up to date

**Every change to behaviour, setup or architecture updates the documentation in the same commit.** The task isn't done until they match.

| If you change… | Update |
|---|---|
| Anything a user sees or does | `user-guide/`, with its screenshots (`npm run docs-images`); the website, if it shows it (`npm run site-images`) |
| Messages or fields in `protocol.ts` | `technical/realtime-protocol.md`, `technical/data-model.md` and `public/asyncapi.yaml` |
| MCP tools or access tokens | `technical/mcp.md`, `user-guide/ai-assistants.md` |
| Feeds | `technical/live-data.md`, `user-guide/widgets.md`, and `FeedId` in `public/asyncapi.yaml` |
| Rules for comments or items | `technical/data-model.md`, and the user guide |
| Canvas behaviour | `technical/canvas.md`, `user-guide/canvas.md`, `user-guide/shortcuts.md` |
| Files or folders | `technical/project-structure.md` |
| Scripts, settings or setup | `technical/local-development.md` |
| Build, hosting, CI or releases | `technical/deployment.md` |
| The website | `technical/website.md` |
| A goal, or a new word in the interface | `PRODUCT.md` |
| A significant decision | A new entry in `DECISIONS.md`, with the next number |
| A rule or starting point in this file | This file. Keep it short: details go in the docs |

User guide pages are for non-technical readers: plain language, with the exact UI labels in bold. How to add pages, and which are generated (don't edit those), is in `technical/documentation.md`.

## Shipping

Railway deploys `main` after CI passes, and a release follows by itself.

**Ship finished changes without waiting to be asked.** Once the checks pass, carry on in the same task: commit on a new branch, open a PR that merges by itself, delete the local branch and report the PR. **Before opening one, read `technical/deployment.md`, Opening a pull request:** it has the commands, and what goes wrong. In short:

- **Name the branch for the version bump:** `feature/…` bumps the minor version, `fix/…` and `chore/…` the patch.
- **Write the description first,** with a `## Summary` in plain words for people using the app: it becomes the release notes. For anything visible, add screenshots with test data only.
- **Turn on auto-merge (squash) as you open the PR,** and check it's still on before reporting. Don't edit or push to a PR while it waits for CI.
- **Don't wait** for CI, the deploy or the release, unless the person asks or the change needs a check in production.

**Stop and ask first** when the person said not to ship, or asked only for a draft, a plan or a review; or when the change risks production data: deleting or rewriting stored data, or changing backups, secrets or Railway's settings.

**Never:**

- Create or move `v*` tags by hand.
- Store a backup unencrypted where others can read it: the repository and its artifacts are public.
- Show production data, or anyone's real name or email, in a screenshot, or move or delete files in the `pr-screenshots` repository.
- Merge by hand when GitHub refuses, except when it says "clean status" (`technical/deployment.md`).
