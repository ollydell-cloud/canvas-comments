# AGENTS.md

Guidance for AI coding agents and contributors working on this repository.

## What this is

Canvas Comments: realtime threaded comments pinned to a pan-and-zoom canvas. One Node service serves the website at `/`, the React client (`/dashboard`, `/c/<id>`, `/widgets`, `/widgets/<feed id>`), a WebSocket API at `/ws`, and the documentation at `/docs/`. Data is one JSON file per thread. Hosted on Railway (single instance, volume at `/data`).

- Website: https://canvas-comments-production.up.railway.app (source in `site/`)
- Live app: https://canvas-comments-production.up.railway.app/dashboard
- Docs: https://canvas-comments-production.up.railway.app/docs/ (source in `docs-site/docs/`)
- Decisions and their reasons: `DECISIONS.md`

## Keep the documentation up to date

**Every change to behaviour, setup or architecture must update the documentation in the same commit.** The task isn't done until the docs match the code.

| If you change… | Update |
|---|---|
| Anything a user sees or does (UI text, controls, shortcuts, limits) | `docs-site/docs/user-guide/`, and its screenshots (`npm run docs-images`); the website's text and screenshots (`npm run site-images`) if it shows it |
| Messages or fields in `src/shared/protocol.ts` | `docs-site/docs/technical/realtime-protocol.md`, `data-model.md`, and `public/asyncapi.yaml` (the AsyncAPI document; `asyncapi.test.ts` checks its message list) |
| Feeds in `src/server/feeds/` or `FEEDS` | `technical/live-data.md`, `user-guide/widgets.md`, and `FeedId` in `public/asyncapi.yaml` |
| Rules in `src/server/threads.ts` | `technical/data-model.md` (Rules), and the user guide |
| Canvas behaviour | `technical/canvas.md`, `user-guide/canvas.md`, `user-guide/shortcuts.md` |
| Files or folders | `technical/project-structure.md` |
| Scripts, environment variables, setup | `technical/local-development.md`, and this file |
| Build, hosting, CI, releases | `technical/deployment.md`, and this file |
| The website (`site/`), or features it describes | `technical/website.md` for how it works; the website's pages for what the app does |
| A significant decision | Add an entry to `DECISIONS.md` |

The docs' picture indexes, **Images and diagrams** (`docs/technical/images.md`, every picture) and the user guide's **Screens at a glance** (`docs/user-guide/screens.md`), are generated from the other pages on every docs build or preview (`scripts/docs-image-index.mjs`): don't edit or commit them. New pictures appear there by themselves, linked to their page and section.

User guide pages are for non-technical readers: plain language, and the exact UI labels in bold. Technical pages are for developers: name files and functions. New pages must be added to `docs-site/sidebars.ts`. Link between pages with relative `.md` paths; the docs build fails on broken links.

## Commands

```bash
npm install && npm ci --prefix docs-site && npm ci --prefix site   # install the app, the docs site and the website
npm run dev          # server :3001 + Vite :5173 (open 5173); it and npm start load .env (ignored by git) if there is one
npm run typecheck    # client, server and tests
npm run lint         # oxlint (.oxlintrc.json), React hooks rules included; warnings fail it
npm run format       # Prettier (.prettierrc.json): formats the code; npm run format:check only checks
npm test             # unit tests (Vitest), *.test.ts next to the code; npm run test:watch while editing
npm run build        # client → dist/client, server → dist/node, docs → docs-site/build, website → site/dist
npm start            # production server on $PORT (default 3001), serves /docs too
npm run docs:dev     # docs live preview at http://localhost:3000/docs/
npm run site:dev     # website live preview at http://localhost:4321/
npm run bench:canvas # canvas performance benchmark in Chrome (after npm run build)
npm run profile:renders # which components re-render per interaction (after npm run build)
npm run icons        # the app icon's sizes from public/favicon.svg
npm run airports     # the airports aircraft widgets can show, src/shared/airports.ts, from OurAirports (rerun after changing CODES in scripts/airports.mjs)
npm run template-previews # pictures of each canvas type into public/templates/ (after npm run build; rerun after changing TEMPLATE_ITEMS)
npm run readme-images # the README's hero and screenshots into assets/readme/ (after npm run build; rerun after visible UI changes)
npm run readme-demo  # the README's demo GIF, assets/readme/demo.gif, and the website's site/public/demo.mp4 (after npm run build; needs ffmpeg)
npm run sample-previews # thumbnails of samples/mermaid/*.mmd into public/samples/mermaid/ (rerun after changing a sample or updating Mermaid)
npm run model-assets # the 3D model library's glTF files, public/models/<id>.glb, from scripts/model-assets.mjs (rerun after changing a model or MODEL_ASSETS)
npm run model-previews # a picture of each library model, public/models/<id>.webp (after model-assets; needs Chrome)
npm run docs-images  # the user guide's screenshots, docs-site/docs/user-guide/img/ (after npm run build)
npm run site-images  # the website's screenshots, light and dark, site/src/assets/shots/ (after npm run build)
npm run seed         # generate test users, threads and replies into ./data (then restart the server); --help for options
```

Before finishing a change, run `npm run format`, then `npm run typecheck`, `npm run lint`, `npm test` and `npm run build`. CI runs these on every push and pull request, with `npm run format:check`, which fails on code Prettier would change. Prettier formats the code (TypeScript, JavaScript, JSON, CSS, HTML), not Markdown or YAML (`.prettierignore`).

## Layout

- `src/shared/protocol.ts`: types and limits shared by client and server. Start here for any data or message change.
- `src/server/`: `index.ts` (HTTP, `/docs`, WebSocket), `threads.ts` (rules and validation), `canvases.ts` (canvas rules and the index's summaries), `history.ts` (each canvas's history log), `notes.ts` (sticky note rules), `diagrams.ts` (Mermaid diagram rules), `widgets.ts` (live data widget rules), `models.ts` (3D model rules), `feeds/` (live data: `hub.ts` runs feeds only while watched and batches them, `normalize.ts` checks every event, `simulated.ts` the simulated feeds, `sources.ts` every feed's source, `gtfsVehicles.ts` and `gtfsRealtime.ts` the MBTA's GTFS-Realtime vehicles, `transitRoutes.ts` Boston routes' names, shapes and stops from the MBTA V3 API (`GET /api/transit/route`; `MBTA_API_KEY` optional), `ais.ts` AIS ship types as vehicle kinds, `digitraffic.ts` Finland's ships and trains from Fintraffic's Digitraffic, with `trainTimetables.ts` a train's timetable as its route, `oxyfi.ts` Sweden's trains from Oxyfi's WebSocket (needs `OXYFI_API_KEY`; a key serves one connection, so never use production's locally), `adsbLol.ts` aircraft (one feed per airport, `aircraft.<IATA>`, from `AIRPORTS` in `src/shared/airports.ts`; one per point for "Use my location", `aircraft.at.<lat>,<lon>`, at most 25 running; and one feed per flight, `flight.<callsign>`; metered at 500 requests a day per IP without `ADSBLOL_API_KEY`), `routes.ts` (flights' routes, airports and airlines from the VRS standing data, and the flight search behind `GET /api/flight`; its files kept in `<DATA_DIR>/cache/routes/` between restarts; the maths in `src/shared/geo.ts`), `coinbase.ts` crypto prices over a WebSocket, `presence.ts` the app's own people online, by canvas, `poll.ts` the polling they share; real sources keep any keys in environment variables), `store.ts` (threads, canvases, notes, diagrams, widgets and 3D models: memory plus JSON files), `avatars.ts` (avatar colours, `avatars.json`), `auth.ts` (optional sign-in with Google or GitHub: `/auth` routes, signed cookies, `accounts.json`; a signed-in person's name can't be typed by others), `thumbnails.ts` (canvas thumbnail images), `pageMeta.ts` (link previews for canvas pages), `cursors.ts` (live cursor positions, memory only), `robots.ts` (robot users for demos: pretend people moving pointers and replying, with lines in `robotLines.ts`), `rateLimit.ts` (per-visitor limits; new message types need an entry in `LIMITED` in `index.ts`), `locate.ts` (a visitor's rough location from their IP address, for `GET /api/locate`, in DB-IP's free city database, downloaded monthly into `<DATA_DIR>/cache/` (left out of backups); `IP_LOCATION=off` skips it; its CC BY licence needs the "IP Geolocation by DB-IP" credit shown under **Use my location**), `seed.ts` (test content generator).
- `src/client/`: `App.tsx` (pages and board state), `route.tsx` (addresses), `CanvasIndex.tsx` (the dashboard, with its list of widgets) and `dashboard.ts` (its order), `WidgetPage.tsx` (a widget on its own page, watching its feed with `feed.watch`), `WidgetsIndex.tsx` (the widgets page, `/widgets`: every feed and every airport's aircraft, searchable, a flight number found with `FlightSearch.tsx`, with a world map of the airports in `AirportMap.tsx`) with `WidgetCard.tsx` (a feed's card, shared with the dashboard), `useRealtime.ts` with `connection.ts` and `online.ts` (staying connected: pings, reconnecting, `navigator.onLine`), `undo.ts` and `useUndo.ts` (undo and redo), `CommentsPanel.tsx`, `ThreadCard.tsx`, `Composer.tsx`, `CanvasToolbar.tsx` (tools, note colours), `Tooltip.tsx` (formatted tooltips: use it instead of `title` on controls), `CloseButton.tsx` (the × that closes panels, dialogs and threads: no **Close**, **Done** or close-only **Cancel** buttons), `dragCursor.ts` (the cursor while dragging), `avatar.tsx` (avatars: palette, initials, contrast), `theme.tsx` (light and dark theme), `config.ts` (`useConfig()`: public settings from `GET /api/config`, such as which keyed feeds can run and the CARTO map key, `CARTO_API_KEY`), `media.ts` (`useMediaQuery()` with `WIDE` and `TOUCH`: see `technical/client.md`, Phones and touch screens).
- `src/client/canvas/`: `InfiniteCanvas.tsx` (camera and input), `camera.ts` (maths), `items.tsx`, `Model3D.tsx`, `CommentPins.tsx`, `Notes.tsx` (sticky notes), `Widgets.tsx` and `widgetDraw.ts` (live data widgets: maps and charts drawn on a `<canvas>` once per frame, a map point's summary in `PointSummary.tsx` with an aircraft's route in `FlightRoute.tsx` and a transit vehicle's trip in `TransitSummary.tsx` (its line from `transitPath.ts`, the route from `src/client/transit.ts`), aircraft drawn from their proportions in `aircraftShapes.ts` with their types and airlines in `src/client/aircraft.ts` and the country of their registration in `src/client/registration.ts` (its flat flag from `flags.ts`), every map marker (aircraft, cars, trucks, buses, trains, ships…) in `markers.ts`, their colour by service (a train's type, a line) in `markerGroups.ts`, maps over CARTO's vector basemaps of OpenStreetMap in `MapTiles.tsx` (only with `CARTO_API_KEY`; without it a grid), drawn by one shared, off-screen MapLibre GL JS map in `vectorMap.ts`, loaded only when a map shows (`basemap.ts`: the styles, the key on their requests, and the credit), fed by `FeedStore` in `src/client/feeds.ts`, outside React state), `Models.tsx`, `LibraryModel.tsx`, `modelScene.ts` and `reshape.ts` (3D models from the library, `MODEL_ASSETS` in `src/shared/modelLibrary.ts`, glTF files in `public/models/`: one shared WebGL renderer draws them all, each into its own 2D canvas; reshaping is done in the browser; the library is `ModelBrowser.tsx` and the editor `ModelEditor.tsx` in `src/client/`), `Diagrams.tsx` and `mermaid.ts` (Mermaid diagrams: Mermaid is loaded only when a canvas has one, always with `securityLevel: "strict"`), `RemoteCursors.tsx` (other people's pointers), `minimap.ts` (the map at the bottom left), `thumbnail.ts` (capturing the items for the list's thumbnails).
- `scripts/bench-canvas.mjs`: canvas performance benchmark.
- `docs-site/`: Docusaurus site. Its own `package.json`; it builds to `docs-site/build`, not `dist/`, because the root package is ESM.
- `site/`: the website at `/` (Astro, its own `package.json`, builds to `site/dist`). Pages in `site/src/pages/`, layout in `site/src/layouts/Base.astro`. Colour tokens are shared with the app in `src/client/tokens.css`. The server serves it with `serveStatic()` before the app, so it must not use the app's addresses (`dashboard`, `c`, `assets`).

## Conventions and gotchas

- **The server is the source of truth.** Clients send intents; the server validates (`threads.ts`), saves, and broadcasts the whole thread (`thread.upsert`). Never trust or apply client-side-only rules.
- **Undo:** the canvas page sends changes through `useUndo()` (`changes.send`, not `rt.send`), so each person can undo their own. A new kind of change needs a `Step` in `src/client/undo.ts` (with `undoFor()`, `messageFor()` and `inverse()`) and a `requestId` on its message; every request gets exactly one answer (its message, `error` or `ok`). Deleted comments are kept for a day in `TrashStore` for `comment.restore` (see `technical/client.md`, Undo and redo).
- **Record history:** every change to a canvas or its threads calls `record()` in `index.ts` after it's saved, with a `HistoryType` (see `technical/data-model.md`, History). A new kind of change needs both, and a line in `HistoryPanel.tsx`.
- **New stored fields need a default** in `upgrade()` in `src/server/store.ts`, so existing JSON files on the Railway volume keep loading. There is no migration step.
- **Single instance only.** State is in memory and on one volume.
- **Canvases:** every thread has a `canvasId`. Each connection is on one canvas or on the index (`rooms` in `index.ts`); send thread changes with `publish()` so they reach only that canvas and update the index's counts. Look threads up with `requireThread(ws, id)`, which refuses threads on other canvases. The client has one connection per page: `/dashboard` is the index (`/` is the website; the app redirects it to `/dashboard` only under Vite), `/c/<id>` a canvas (`Board`, keyed by the id). Link between pages with `Link` from `route.tsx`.
- **Canvas performance:** camera changes go through `apply()` in `InfiniteCanvas.tsx`, which batches them into one `render()` per animation frame that writes transforms directly. Don't move camera state into React state, and don't call `getBoundingClientRect()` in input handlers (use `viewRect`). After canvas changes, run `npm run bench:canvas` before and after and update the results in `technical/canvas.md`.
- **Re-rendering:** pins (`PinAt`), list entries, `ThreadCard` and `CommentView` are memoised. Keep their props stable: pass `NOT_TYPING` instead of `[]`, pass stable `useCallback` handlers that take an id instead of inline closures, and don't put the typing list in `ThreadCard`'s context. Comment text stays in `Composer`'s own state. Check with `npm run profile:renders` and update the table in `technical/client.md`.
- **Pins** live in the world's overlay element, which carries `--zoom`, and are placed with `translate(x, y) scale(calc(1 / var(--zoom)))` to keep a constant screen size. Never position anything at a fractional world point with `left`/`top`: Chrome snaps those to whole world pixels, which the zoom magnifies (up to 32 px off at 64×).
- **Layout shift:** content that changes on its own (playback, other users) must not move what's on screen. Key a view that switches content, reserve space instead of inserting lines, and keep centred bars a fixed width (see `technical/client.md`, Layout shift).
- **Don't let the browser scroll the canvas.** Focus text boxes with `preventScroll: true`; the viewport resets any scroll to 0.
- **Elements that should not pan or add comments** when clicked: use a native interactive element or add `data-no-pan`.
- **Styling:** Tailwind v4 utilities with colour tokens from `src/client/tokens.css` (`bg-card`, `text-muted`, `border-line`, `text-accent`…). Shared class strings are in `src/client/ui.ts`.
- **Comments in the UI:** Enter sends, Shift+Enter adds a new line (`Composer.tsx`). On touch screens, which have no Shift + Enter, Enter adds a line and a **Send** button sends.
- **Phones:** check UI changes at phone size too (an iPhone in Playwright's `devices`, both ways up). Under 768 px the comments panel covers the canvas; the `compact:` variant (narrow or short screens) trims the canvas page's header.
- **Showing a person:** use `<Avatar name=… />` next to their name. Colours come from `AvatarContext`; never hard-code text colour on a user colour, use `textColorFor()`.
- **Tests:** rules in `threads.ts` and `canvases.ts`, file handling in `store.ts` and logic in `playback.ts` have unit tests; change or add tests with any change to them. UI has no automated tests: verify UI changes in a real browser, with two users for realtime behaviour. Keep throwaway browser scripts out of the repository.
- **React hooks:** don't leave dependencies out of an effect or assign `ref.current` during render. For "run when X changes, read the latest props", use `useEffectEvent` and pass X in (see `technical/local-development.md`, Lint).

## Deploying

Push to `main`. CI (`.github/workflows/ci.yml`) runs typecheck and build; Railway deploys only after CI passes (Wait for CI). Railway starts `node dist/node/server/index.js` directly, not `npm start`, so the server receives `SIGTERM` and saves pending writes before exiting. Verify with `curl https://canvas-comments-production.up.railway.app/healthz`.

**Ship finished changes without waiting to be asked.** Once a change is done and the checks above pass, carry on to production in the same task: commit on a new branch named for the version bump (below), push it, open a PR with its description written as below, turn on auto-merge with squash (`gh pr merge <n> --auto --squash`; in a Claude Code cloud session, where `gh pr` is refused, `gh api -X PUT repos/ollydell-cloud/canvas-comments/pulls/<n>/ccr/auto_merge -f merge_method=squash`), then delete the local branch and report the PR. Don't wait for CI: `main` requires the CI job `check` (the **CI** ruleset), so GitHub merges the PR once it passes and deletes the branch, and a failure stays unmerged and shows on the PR. Don't wait for the deploy or the release: both follow automatically, Railway after CI on `main` and the release after Railway's deploy, and a failure there shows on GitHub. Check them only when the person asks, or when the change needs a check in production (say, a new environment variable or an outside service). `.claude/settings.json` allows `git checkout -b`, `git add`, `git commit`, `git push` and `gh api` without a permission prompt, so Claude Code sessions can do this unattended. Stop and ask first only when the person said not to ship (or asked only for a draft, a plan or a review), or the change risks production data: deleting or rewriting stored data, changing backups, secrets or Railway's settings.

**Releases are automatic.** When Railway reports a successful production deploy to GitHub, `.github/workflows/release.yml` runs `scripts/release.mjs`, which tags the deployed commit with the next version and publishes a GitHub release listing the PRs merged since the previous one. Each release's notes are built from the PR descriptions, so:

- **Write every PR description for the release notes:** a `## Summary` section (up to the next `##` heading) in plain words about what changed for people using the app; that section is copied into the release. Put checks and test details under later headings.
- **Attach what shows the change:** for anything a user can see (UI, the website, the docs' pictures), add screenshots from the browser check to the PR description, under a `## Screenshots` heading after the summary: before and after when something changed, wide and phone size when the layout differs, light and dark when colours changed. A short GIF or video when the change is movement or an interaction. Show only test data (the simulated feeds, `npm run seed`), never production data or anyone's real name or email. Keep the pictures out of the repository's branches, not as committed files. A person can drop them into the PR's description in GitHub's web editor. `gh` can't upload images, so an agent puts them in a secret gist, one per PR, and embeds them itself rather than leaving the upload to the person: `gh gist create` with a short README (gists can't be created with binary files), clone the gist, push the PNGs, then add `<img src="https://gist.githubusercontent.com/<owner>/<gist id>/raw/<file>.png" alt="…" width="…">` tags, each row of the table on one line, to the description with `gh pr edit --body-file`. A secret gist is unlisted but anyone with its address can see it, so test data only, as above. No screenshots for changes with nothing to see (server rules, scripts, refactors); say how it was checked instead.
- **Name the branch for the version bump:** `feature/…` (or `feat/…`) bumps the minor version; `fix/…`, `chore/…` and Dependabot bump the patch. Add the `breaking` label for a major bump.
- **Delete the branch after a merge**, on GitHub and locally (`git push origin --delete <branch>`, `git branch -D <branch>`), once the PR shows as merged. The release still finds the version bump: it reads the branch name from the merged PR, which keeps it. Remove any worktree on the branch first (`git worktree remove`).
- **Don't create or move `v*` tags by hand.** To release a commit that wasn't released (say the workflow failed), run the **Release** workflow by hand with its SHA, or `node scripts/release.mjs --sha <sha>` (`--dry-run` first).
- The dashboard shows the running release (`GET /healthz` reports `release` and `commit` too). See `technical/deployment.md`, Releases.

**Backups:** `.github/workflows/backup.yml` saves an encrypted copy of the production data every night, from `GET /api/export` (needs `EXPORT_TOKEN`). New data files are included automatically, except under `cache/` (files the server downloads again by itself). Never store a backup unencrypted where others can read it: the repository and its artifacts are public (see `technical/deployment.md`, Backups).

Dependabot (`.github/dependabot.yml`) opens weekly update PRs for the app and the docs site, and monthly ones for GitHub Actions. Nothing merges automatically: review each like any other change, and check client updates in a browser (see `technical/deployment.md`, Dependency updates).
