---
title: Local development
sidebar_label: Local development
---

# Local development

## Prerequisites

- **Node.js 26**, the current LTS (`engines.node` is `^26`; npm only warns on another version). The repository's `.nvmrc` pins 26, so with [nvm](https://github.com/nvm-sh/nvm), `nvm install` then `nvm use` in the repository picks it up; `nvm alias default 26` makes it the default in new terminals. CI uses the same file, and Railway builds with the latest 26.x. Under Node 26 the docs build prints `ExperimentalWarning: localStorage is not available…`: Node 26 has a built-in `localStorage`, and the warning appears when the build checks for it. It's harmless.
- npm, which comes with Node.

## Install

```bash
npm install                 # the app
npm ci --prefix docs-site   # the documentation site (needed for npm run build)
npm ci --prefix site        # the website (needed for npm run build)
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

Comments are saved to `./data/threads/`, canvases to `./data/canvases/`, their thumbnails to `./data/thumbnails/`, uploaded pictures' files to `./data/uploads/`, their history to `./data/history/` and deleted comments (kept a day, for undo) to `./data/trash/`, which git ignores. Delete these folders to start fresh; the default canvas is created again on the next start.

## Ask an AI model on your own computer

With [Ollama](https://ollama.com) running, put `OLLAMA_URL=http://localhost:11434` in `.env`. The AI assistant then answers with your own model, without a key, an account or any cost. See [AI assistant, Ollama](ai-assistant.md#ollama).

## Run a local Postgres

The server saves to JSON files unless `STORAGE=postgres` is set (then `DATABASE_URL` is required). Put both in `.env` to develop against a local database (see DECISIONS.md, 160):

```bash
docker compose up -d        # Postgres 17 on localhost:5432, user, password and database "canvas"
```

The connection string is `postgres://canvas:canvas@localhost:5432/canvas`. To move an existing data folder in, including `secrets/`, run `npm run build` then `DATABASE_URL=… npm run migrate:postgres -- <data folder>` with the server stopped (`scripts/migrate-to-postgres.mjs`, `importData()`), uploaded pictures' files included; it can be repeated and never changes the folder. Keep the same `KEYS_SECRET`: API keys are copied encrypted. `migrate()` in `src/server/migrations.ts` creates the tables; its migrations are listed in `MIGRATIONS` and are never edited once shipped.

## Run the documentation site

```bash
npm run docs:dev
```

Opens http://localhost:3000/docs/ with live reload. See [Maintaining the documentation](documentation.md).

## Run the website

```bash
npm run site:dev
```

Opens the website at http://localhost:4321/ with live reload. Under `npm run dev`, `/` goes to the dashboard as before. See [The website](website.md).

## Checks

```bash
npm run typecheck   # client, server and test TypeScript projects
npm run lint        # oxlint, including the React hooks rules; warnings fail it
npm run format      # Prettier: formats the code (npm run format:check only checks, as CI does)
npm test            # unit tests (Vitest); npm run test:watch reruns them as you edit
npm run test:browser # the built app in Chrome, two people at once (after npm run build)
npm run build       # client → dist/client, server → dist/node, docs → docs-site/build, website → site/dist
```

CI runs all four on every push and pull request. The docs build fails on broken links.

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
npm run bench:canvas -- 3 workshop   # the same on the large workshop canvas
npm run profile:renders     # which components re-render while panning, zooming and typing
```

It needs Google Chrome. See [Canvas internals](canvas.md#performance) for what it measures.

## Update the app icon

The icon is `public/favicon.svg`: the comment pin, on the accent blue with the canvas's dot grid. After editing it, make the other sizes, and commit them:

```bash
npm run icons   # favicon-32.png, apple-touch-icon.png (180 px), icon-512.png and favicon.ico
```

`index.html` links them; `icon-512.png` is also the link-preview image of a canvas without a thumbnail. The docs site uses copies in `docs-site/static/img/` (`favicon.ico`, and `logo.svg` from `favicon.svg`).

## Update the airports

The airports an aircraft widget can show are `src/shared/airports.ts`, made from [OurAirports](https://ourairports.com/data/)' public-domain data. To add or remove one, change `CODES` (IATA codes, by region) in `scripts/airports.mjs`, and `CITIES` if OurAirports names the airport's town rather than the city it serves, then run the script and commit the result:

```bash
npm run airports   # downloads airports.csv from GitHub and writes src/shared/airports.ts
```

It stops if a code isn't found. See [Live data](live-data.md#real-feeds).

## Update the canvas type pictures

The pictures of each canvas type, in the dashboard and the **New canvas** form, are made from real canvases. After changing a type's items (`TEMPLATE_ITEMS` in `items.tsx`):

```bash
npm run build
npm run template-previews   # writes public/templates/<type>.webp and keys.json
npm run build               # copies them into dist/client/templates/
```

Commit what it writes. It needs Google Chrome, and uses its own server and temporary data. The server also gives these pictures to canvases as their thumbnails (see [Data model](data-model.md#thumbnails)).

## Update the sample diagram thumbnails

The diagram editor's **Start from a sample…** menu shows a thumbnail of each file in `samples/mermaid/` (except the invalid one). After adding or changing a sample, or updating Mermaid:

```bash
npm run sample-previews   # writes public/samples/mermaid/<sample>.webp
```

Commit what it writes. It needs Google Chrome, but not a build: it draws each sample with the installed Mermaid, as the app does in the light theme. A test in `mermaid.test.ts` fails until every offered sample has its thumbnail.

## Update the 3D model library

The library's models are generated, not drawn by hand. After adding or changing a model (its builder in `scripts/model-assets.mjs` and its entry in `MODEL_ASSETS`, `src/shared/modelLibrary.ts`):

```bash
npm run model-assets     # writes public/models/<id>.glb (glTF 2.0); --check only builds them
npm run model-previews   # writes public/models/<id>.webp, the library's pictures
```

Commit what they write, and add a new model's id to `ModelAssetId` in `public/asyncapi.yaml`. `model-previews` needs Google Chrome, but not a build. A test in `modelLibrary.test.ts` fails until every model has both files, and nothing else is in `public/models/`.

## Update the background pictures

The pictures a canvas can have behind it (**Background and grid…**, **Picture**) are SVG drawings made by a script, not photos, so there's nothing to license:

```bash
npm run wallpapers       # writes public/wallpapers/<id>.svg
```

Commit what it writes. Each is drawn from a fixed seed, so running it again gives the same files. To add one, add a function to `PICTURES` in `scripts/wallpapers.mjs` and an entry to `CANVAS_WALLPAPERS` in `src/shared/protocol.ts`, with `dark: true` when the grid and captions need to be light on it, and add its id to `CanvasWallpaper` in `public/asyncapi.yaml`.

## Update the README, user guide and website pictures

The README's hero image and screenshots, in light and dark, are taken from the real app with made-up people and threads. After a visible change to the canvas or the dashboard:

```bash
npm run build
npm run readme-images       # writes hero, canvas and dashboard JPEGs to assets/readme/
npm run readme-demo         # records the demo: assets/readme/demo.gif, and site/public/demo.mp4 for the website (needs ffmpeg)
npm run docs-images         # the user guide's screenshots: docs-site/docs/user-guide/img/
npm run site-images         # the website's screenshots, light and dark: site/src/assets/shots/
```

Commit what they write. `readme-demo` records video with Playwright's own ffmpeg: if it says it's missing, run `npx playwright-core install ffmpeg` once. The recording's length depends on how fast the computer runs the scene, so check the GIF before committing it. Like the canvas type pictures, they need Google Chrome and use their own server and temporary data (`scripts/readmeStage.mjs`). Each pretend person connects from its own made-up address, so the rate limits treat them as separate visitors.

## Run a production build locally

```bash
npm run build
npm start           # serves everything on $PORT, default 3001
```

Then open http://localhost:3001 for the website, http://localhost:3001/dashboard for the app and http://localhost:3001/docs/ for the docs.

## Environment variables

All are optional. Locally, put them in a `.env` file at the project's root, one `NAME=value` a line: `npm run dev` and `npm start` load it (Node's `--env-file-if-exists`), and git ignores it. A variable already set in your shell wins over the file. Use development keys there, never production's. Railway sets its variables itself and starts the server without the file.

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3001` | HTTP port. Railway sets it. `0` takes any free one, which the server prints. |
| `DATA_DIR` | `RAILWAY_VOLUME_MOUNT_PATH`, then `data` | Folder for `threads/*.json`, `canvases/*.json`, `thumbnails/`, `history/*.jsonl`, `trash/*.json`, `checklists/*.json`, `images/*.json`, `uploads/`, `assistants/*.json`, `avatars.json`, `accounts.json`, `reads.json`, `tokens.json` and `secrets/api-keys.json` |
| `RAILWAY_VOLUME_MOUNT_PATH` | Set by Railway when a volume is attached | Used when `DATA_DIR` is not set |
| `CLIENT_DIR` | `dist/client` | Built client files |
| `DOCS_DIR` | `docs-site/build` | Built documentation |
| `SITE_DIR` | `site/dist` | Built website. Without it, `/` goes to the app |
| `TRUST_PROXY` | Off | `1`: take the visitor's address for [rate limits](realtime-protocol.md#rate-limits) from `X-Forwarded-For`. Only set it behind a proxy that adds that header. Not needed on Railway, where `X-Real-IP` is used |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | Not set | Turn on **Continue with GitHub** (see [Deployment](deployment.md#sign-in-with-google-and-github)). Both needed, and `SESSION_SECRET` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Not set | Turn on **Continue with Google**. Both needed, and `SESSION_SECRET` |
| `ADSBLOL_API_KEY` | Not set | An [adsb.lol](https://www.adsb.lol/sponsor/feeder) API key for aircraft widgets, sent as `x-api-key`, so their requests count against the key's quota rather than your IP address's 500 a day (see [Deployment](deployment.md#aircraft-adsblol)). Without it, aircraft still work until that allowance runs out |
| `CARTO_API_KEY` | Not set | A [CARTO basemaps key](https://www.carto.com/basemaps/apikey/) for the vector basemaps, passed to browsers as `mapKey` in `GET /api/config` and added to the address of each request to CARTO. Without it maps show a grid. Use a separate key restricted to `localhost` and `127.0.0.1` here (see [Deployment](deployment.md#maps)) |
| `IP_LOCATION` | On | `off` stops the server downloading DB-IP's city database (about 130 MB, into `<DATA_DIR>/cache/`, once a month) for "Use my location" when the browser can't give a location (`GET /api/locate`, see [Live data](live-data.md#real-feeds)). Locally your address is a private one, which the database can't place, so the fallback answers 404 there anyway; turn it off to save the download. Behind the session proxy in a cloud sandbox, Node needs `NODE_USE_ENV_PROXY=1` to reach `download.db-ip.com` |
| `MBTA_API_KEY` | Not set | An [MBTA V3 API](https://api-v3.mbta.com/) key, sent as `x-api-key` when looking up a Boston vehicle's route (see [Deployment](deployment.md#boston-routes-mbta)): raises the limit from 20 requests a minute to 1,000. Without it, routes still load, a little more slowly when many are asked for at once |
| `OXYFI_API_KEY` | Not set | A Trafiklab key for Oxyfi's train positions: turns on the **Trains in Sweden (Oxyfi)** feed (see [Deployment](deployment.md#trains-in-sweden-oxyfi)). A key serves one connection at a time, so don't use production's key on your own computer: it would cut production off. Without it the feed isn't listed |
| `TRAFIKVERKET_API_KEY` | Not set | A [Trafikverket](https://data.trafikverket.se/) open API key: Swedish trains' timetables, for Oxyfi's trains' routes, stops and times (see [Deployment](deployment.md#swedish-trains-timetables-trafikverket)). Without it Oxyfi's trains show without their trip |
| `FEEDS_URL` | Not set | The [feeds service](live-data.md#the-feeds-service)'s address, such as `http://localhost:3002`: the canvas server then gets every feed but **People online**, and the live data lookups, from it. Without it, the canvas server runs the feeds itself, which is all local development needs. To try the two apart, run `npm run dev:feeds` beside `npm run dev`, with `FEEDS_URL=http://localhost:3002` in `.env` |
| `FEEDS_TOKEN` | Not set | The shared secret between the two: the feeds service refuses requests without it when it's set, and the canvas server sends it. Set the same value on both |
| `SESSION_SECRET` | Not set | At least 32 random characters: signs the sign-in cookies. Without it no sign-in button shows. Changing it signs everyone out |
| `KEYS_SECRET` | Not set | At least 32 random characters: encrypts people's own AI API keys and turns on **API keys** and asking [AI assistants](ai-assistant.md). Needs sign-in set up. Use a different one from production's; changing it makes the stored keys unreadable |
| `OLLAMA_URL` | Not set | Your own [Ollama](ai-assistant.md#ollama), such as `http://localhost:11434`: the AI assistant can then answer with it, with no key or sign-in. `OLLAMA_MODEL` (without it, the model last pulled), `OLLAMA_CONTEXT` (`32768`), `OLLAMA_THREADS` and `OLLAMA_API_KEY` go with it |
| `AI_MODEL_ANTHROPIC`, `AI_MODEL_OPENAI`, `AI_MODEL_GEMINI`, `AI_MODEL_OPENROUTER` | `claude-haiku-5-5`, `gpt-6-luna`, `gemini-3.5-flash-lite`, `anthropic/claude-haiku-5.5` | The model each provider answers AI assistants with for people who haven't chosen one (see [AI assistant and API keys](ai-assistant.md#setup)) |
| `TRIPO_MODEL`, `TRIPO_API_URL` | `v3.5-20261108`, `https://openapi.tripo3d.ai/v3` | Which of Tripo's models makes new 3D models, and its API's address (see [Making 3D models](ai-assistant.md#making-3d-models)) |
| `OAUTH_TEST_ISSUER` | Not set | Tests only: a fake provider on `http://localhost:<port>` or `http://127.0.0.1:<port>` replaces Google's and GitHub's addresses (`/<provider>/authorize`, `/token`, and `/userinfo` or `/user`). Any other address is ignored |
| `UPLOAD_QUOTA_MB` | `100` | Megabytes of new files (pictures and 3D models) each person (a signed-in account, or else an address) may upload in any 24 hours (`UploadQuota`) |
| `EXPORT_TOKEN` | Not set | A random string of at least 32 characters: turns on `GET /api/export` for backups, for requests that send it as a bearer token (see [Deployment](deployment.md#backups)) |
| `SERVER_PORT` | `3001` | Development only: where Vite forwards requests |

## Testing changes

Before pushing:

1. Run `npm run format`, then `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` and `npm run test:browser` (needs Chrome).
2. Test in a browser, with two users when the change affects realtime behaviour.
3. For canvas changes, check panning, zooming (wheel, pinch, buttons, keys), and that pins stay on their points.

### Unit tests

Tests sit next to the code they test, as `*.test.ts` (and `*.test.mjs` for `scripts/`), and run in Node with [Vitest](https://vitest.dev). They cover logic that needs no browser:

| File | Covers |
|---|---|
| `src/server/threads.test.ts` | The comment rules: validation and limits, replies, editing, likes, resolving, and every deletion case |
| `src/server/server.test.ts`, `src/server/threadMessages.test.ts`, `src/server/canvasMessages.test.ts`, `src/server/itemMessages.test.ts` | The whole server: see [Server tests](#server-tests) |
| `src/server/rateLimit.test.ts` | Token buckets, per-visitor limits, and which `X-Forwarded-For` entry is trusted |
| `src/server/store.test.ts` | Saving and loading thread files: defaults for older files, positions for threads without one, unreadable files, unsafe ids |
| `src/client/playback.test.ts` | Playback order and finding your place when a comment disappears |
| `src/client/typingState.test.ts` | Leaving out your own typing, and keeping the previous state when nothing else changed |
| `src/client/timeline.test.ts` | Where resolve and reopen events go among a thread's comments |

When you change a rule in `threads.ts`, change or add its test in the same commit. The build leaves test files out (`tsconfig.server.json` excludes them, and `testkit.ts` files, which hold helpers shared by several test files: importing one test file from another would run its tests twice); `tsconfig.test.json` type-checks the server tests, and `tsconfig.json` the client ones.

### Server tests

`src/server/server.test.ts` starts `src/server/index.ts` in a process of its own, on a free port (`PORT=0`) with an empty data folder and none of your `.env` settings. People connect to `/ws` and an assistant to `/mcp`, as in production. It needs no network, and takes about fifteen seconds.

For every kind of item it checks what they have in common: who's told of a change and who gets the answer, comments going along, the history, locked items and canvases, undoing an assistant's change, and that an assistant's change tells everyone the same as a person's. It also restarts the server and checks that everything is still there.

- **A new item kind** needs an entry in `KINDS`.
- **Comments and threads** have a file of their own, `threadMessages.test.ts`: every message about them, who's told and refused, the history, typing, mentions, and what's kept over a restart.
- **Several items at once** are in `itemMessages.test.ts`: a selection, hiding and locking, the eraser, taking 3D models apart, and undoing a frame's layout.
- **Whole canvases** have one too, `canvasMessages.test.ts`: making, copying, renaming, locking and deleting them, their look and thumbnail. `server.filesWith(text)` lists the files in the data folder that mention something, such as a canvas's id, to check that deleting leaves nothing. A new kind of stored data belongs in its test of deleting.
- **Someone signed in** connects with `server.signedIn(name, canvasId)`, after `server.tokens()` has made their account.
- **Helpers** are in `src/server/testkit.ts`: `TestServer.start()`, `server.person(name, canvasId)` with `ask()`, which waits for a request's answer, `sees()`, which waits for a message, and `settled()`, and `server.assistant(token)` with `call()`.
- **AI services:** `TestServer.start({ ai: await FakeAi.start() })` answers for OpenRouter and OpenAI as the test tells it to (`ai.answer`), and keeps what they were asked. People from `server.tokens()` then have a made-up key, so a comment with `@OpenRouter` gets a whole answer, with its tool calls. It's an Ollama too, for a server started with its address: `TestServer.start({ env: { OLLAMA_URL: ai.url } })`.
- **Answered isn't finished:** the server answers a change before it has written the history and laid out frames. Wait for what you check with `sees()`, or with `settled()` to check that something wasn't sent.
- **Tidying up:** `server.clear()` runs after each test and deletes the canvases it made with `server.canvas()`, since a server holds only so many.
- **Rate limits** are real: each person has an address of their own, and each test with an assistant a signed-in owner of its own.

### UI

`npm run build`, then `npm run test:browser`, runs the tests in `browser-tests/`: the built app in your own Chrome, as one or two people, on a server of its own with an empty data folder (`DECISIONS.md`, 158). They cover the main flows:

| File | What it tests |
|---|---|
| `comments.test.ts` | Starting, answering, liking, resolving and deleting a comment, who's typing, and pins as the canvas is zoomed and moved |
| `news.test.ts` | What's new for someone: answers, names after `@` and resolved threads, until they're read, after a reload, on another device and on the dashboard |
| `items.test.ts` | Sticky notes, checklists, several items at once, undo and redo with the keys, Layers |
| `selection.test.ts` | Selecting one item of any kind, or several, and what lets go of them |
| `clipboard.test.ts` | Copying and pasting every kind, a frame with what's in it, onto another canvas, and what comes from other apps or is dropped as a file |
| `clips.test.ts` | Frames that cut off what sticks out: the same on the canvas and as a web page, compared as pictures; the setting, for two people; and an SVG file cut off at its edges |
| `fade.test.ts` | Fades: the same in a box, a freeform shape and a web page, compared as pictures; the editor; and from an SVG file |
| `drawings.test.ts` | SVG files as shapes: a hostile one, a hole changed by its points, and one that stays a picture |
| `drawing.test.ts` | The Highlighter and Eraser, with their sizes, colours and locked lines; shapes; and the Pen: curves, taking back points, and ending a line |
| `dashboard.test.ts` | Making, renaming, locking, copying and deleting a canvas that someone else has open |
| `limits.test.ts` | What people see when the server refuses: a new canvas, a comment, whose words are kept, and a page that connects after too many others |
| `start.test.ts` | Where to begin on an empty canvas, and the page's part of the canvas's ⋯ menu |
| `layout.test.ts` | That the map and what's at the left of the canvas don't meet, in windows of many heights |
| `connection.test.ts` | Catching up after the server restarts, and writing a comment on a phone |

- **Helpers** are in `browserkit.ts`. `App.forTests()` starts the server and Chrome; `app.together("Bo", "Eve")` gives a new canvas and a page for each person on it.
- **Wait for what should show,** with `shows()`, `gone()`, `isAt()` or `expect.poll()`, never for a time.
- **On a slow connection:** `app.openSlowly(name, address, ms)` opens a page whose messages take that long each way, for what goes wrong only when the server answers late.
- **After you change the app,** build again: the tests open `dist/client`.
- **When one fails,** `browser-tests/failures/` has a picture of each person's page. In CI they're with the run, as **browser-test-failures**.
- **An error on any page** fails the test, even if everything else is right.

Check other UI changes by hand in a real browser. Keep throwaway scripts for that outside the repository.

### Lint

`npm run lint` runs [oxlint](https://oxc.rs) with `.oxlintrc.json`. Correctness and suspicious-code rules are errors, and so are the React hooks rules (`rules-of-hooks`, effect and memo dependencies, no ref access during render). A few style rules are turned off there, each by name.

For an effect that should run only when one value changes but read the latest props, use `useEffectEvent` and pass the trigger in, rather than leaving dependencies out:

```tsx
const focusThread = useEffectEvent((_openedId: string) => { if (focusOnOpen) container.current?.focus(); });
useEffect(() => focusThread(thread.id), [thread.id]);
```

To allow one exception, put `// oxlint-disable-next-line <rule>` above the line, with a comment saying why.

### Formatting

[Prettier](https://prettier.io) formats the code: `npm run format` rewrites files, `npm run format:check` (run in CI) fails if any file would change. The settings are in `.prettierrc.json`: Prettier's defaults with lines up to 160 characters, the width the code was already written to. `.prettierignore` leaves out built files, data, Markdown (Prettier would re-pad every table in the docs) and YAML (the workflows and the hand-written AsyncAPI document). Most editors can format on save with the Prettier extension, which reads the same files.

## Editor setup

VS Code only reads files named `tsconfig.json`. The root `tsconfig.json` covers the client. `src/server/tsconfig.json` extends `tsconfig.server.json`, so server files get Node's types in the editor. The build uses `tsconfig.server.json` directly.
