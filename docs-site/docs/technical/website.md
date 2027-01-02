---
title: The website
sidebar_label: Website
---

# The website

The website introduces Canvas Comments, a canvas where people and AI assistants work together, and as a portfolio project: what it does, and how it was designed and built. It's served at `/` on the same server as the app (`/dashboard`, `/c/<id>`) and the docs (`/docs/`).

It's an [Astro](https://astro.build/) site in `site/`, with its own `package.json` like `docs-site/`. Astro builds plain HTML and CSS into `site/dist/`. The home page's canvas has one script, `site/src/scripts/canvas.ts`; the other pages only have two small inline scripts in `Base.astro`: the theme, and whether the home page shows as a canvas or a page.

## Pages

| Address | File | Contents |
|---|---|---|
| `/` | `site/src/pages/index.astro` | A canvas, like the app's, with everything on it as items: the welcome, the demo video, figures as sticky notes, six features with screenshots, the architecture, decisions, the latest releases. Pinned threads talk about the features (see [The home page's canvas](#the-home-pages-canvas)) |
| `/features/` | `site/src/pages/features.astro` | Each feature, with screenshots and links to the user guide. The text is in `site/src/features.ts` |
| `/build/` | `site/src/pages/build.astro` | How it was built: the first afternoon (from `REVIEWERS.md`), what came after, the architecture (`site/src/components/Architecture.astro`), six decisions, the engineering, how I worked, what's next |
| `/changelog/` | `site/src/pages/changelog.astro` | The GitHub releases, by day, with their notes (`site/src/releases.ts`) |

Every page uses `site/src/layouts/Base.astro`: the head (title, description, link preview), the navigation and the footer. Addresses the website links to (the app, the docs, GitHub) are in `site/src/links.ts`. A new page needs a link in the navigation in `Base.astro`.

## The home page's canvas

The home page shows its content the way the app shows a review: as items on a canvas you can pan and zoom, with comment pins on them. It's not the app: nothing is saved or sent, and it doesn't use React.

- **Items** are placed in world coordinates in `index.astro`, each with `site/src/components/canvas/Item.astro` (position, width, a slight tilt, the label above it as in the app).
- **Threads** are written for the page in `site/src/landing.ts` (`THREADS`, with the made-up people in `PEOPLE`), and shown with `Pin.astro` and `Comment.astro`. Each says so at its foot and links to the app to start a real one. They're scripted rather than live so that nobody's first view of the portfolio is whatever a stranger wrote last.
- **The tour** (`TOUR` in `landing.ts`) flies from one item to the next and opens its thread. Each stop names the items to frame and the thread to open.
- **`site/src/scripts/canvas.ts`** does the camera with the app's maths (`zoomAt()`, `fitBounds()`, `interpolate()` from `src/client/canvas/camera.ts`), batched into one `render()` per animation frame as in `InfiniteCanvas.tsx`. Pins and open threads stay the same size on screen with `scale: calc(1 / var(--zoom))`. Dragging pans (and doesn't select text, except in an open thread); pinching, Ctrl/⌘ + scroll and **+** / **−** zoom; **0** is 100% and **1** fits everything; the map at the bottom left moves the view. Tabbing to a link moves the canvas to it. Reduced motion jumps instead of flying.
- **Two pretend pointers** (Maya and Jonas) wander between items, as other people's do in the app.

**Read as a page** turns the same content into an ordinary page (`data-view="page"` on `<html>`, set before the first paint in `Base.astro`): items one after another, pins hidden, threads not shown. It's the default below 768 px wide, where a canvas is hard work, and the choice is kept in `localStorage` (`canvas-comments:site-view`). Search engines and screen readers get the content in a sensible order either way, because the items are in that order in the HTML. Styles are in `site/src/styles/canvas.css`; `.cc-canvas-only` and `.cc-page-only` show something in one view only.

## The changelog

`site/src/releases.ts` fetches the repository's GitHub releases when the website is built, and turns each release's notes into HTML with [marked](https://marked.js.org/). The notes' HTML is escaped and only `http`, `https` and `mailto` links are kept. The home page shows the latest three. If the fetch fails (no network, rate limit), the build goes on and the page links to the releases on GitHub. `GITHUB_TOKEN`, when set, raises GitHub's limit; CI sets it. So the changelog is as new as the last deploy: the release for a deploy appears with the next one. `releases.test.ts` covers the parsing.

## Styling

The website uses Tailwind CSS v4 and the app's colour tokens, so it looks like the app. The tokens (`bg-card`, `text-muted`, `border-line`, `text-accent`…) and the dark theme are in `src/client/tokens.css`, which both `src/client/styles.css` and `site/src/styles/site.css` import. Change a colour there and both follow.

The theme follows the one chosen in the app (`canvas-comments:theme` in `localStorage`), or the browser's setting, set before the first paint by the script in `Base.astro`. The website has no theme switch of its own.

## Pictures and figures

- **Screenshots** come from the real app, with the same made-up review as the README's and the user guide's, and the demo's poster: `npm run site-images` (after `npm run build`) writes each one in light and dark to `site/src/assets/shots/<name>-<theme>.jpg`, cropped in 4:3 to the part of the screen it's about. `site/src/components/Shot.astro` puts both versions on the page and the theme shows one; Astro makes WebP versions at several widths. A new screenshot needs a block in `scripts/site-images.mjs`.
- **The demo video** on the home page is the README's demo recording as an MP4 (`site/public/demo.mp4`, with its first frame as `demo-poster.jpg`), written by `npm run readme-demo`. It shows Priya asking @Claude in a comment to change a poster (`scripts/assistantStage.mjs`): the app, the tools and what they change are real, and what Claude says and does is written in the script, which the page says under the video. So recording needs no key and costs nothing. It's a tenth of the GIF's size. It plays on its own without sound, and not at all for people who ask for reduced motion: they get its controls instead.
- **Figures** on the home page are read from the repository when the website is built (`site/src/facts.ts`): the entries in `DECISIONS.md`, the pages in `docs-site/docs/`, and limits from `LIMITS` in `src/shared/protocol.ts`. `__REPO__`, defined in `astro.config.mjs`, is the repository's folder. Nothing may need git history: Railway's build doesn't have it.
- **Decisions** are linked with `decision(n)` from `site/src/facts.ts`, which takes the title from `DECISIONS.md` and makes the link to its heading on GitHub. A number that isn't in `DECISIONS.md` fails the build. The short summaries on the build page are written by hand: update them if a decision changes.

- **Who built it:** `site/src/components/Pair.astro` shows my GitHub avatar (`site/src/assets/oliver.jpg`, a copy of `github.com/ollydell-cloud.png`) and Claude's mark (`site/src/assets/claude.svg`, from [Simple Icons](https://simpleicons.org/)), on the build page and the home page's How I worked note. They're copies, so the website loads nothing from other sites; replace the avatar file to change it.

Rerun `npm run site-images` after a visible change to the screens the website shows: the canvas, a thread, notes and diagrams, History. The build page's architecture matches the [technical overview](index.md#architecture): change both together.

## How it's served

`serveStatic()` in `src/server/index.ts` serves both the website and the docs. Each page is a folder with an `index.html`, so `/features/` is `features/index.html` and `/features` redirects to `/features/`. Files in `site/dist/_astro/` have hashed names and are cached for a year. `serveFile()` answers Range requests (`parseRange()` in `src/server/range.ts`), which Safari needs to play the video.

The server tries the website before the app's own files. Any address the website doesn't have goes on to the app as before: `/dashboard`, `/c/<id>`, `/assets/…`, the icons, and the app's own page for anything else. So the website must not have a page at an address the app uses, such as `dashboard` or `c`.

Without a build of the website (`SITE_DIR` doesn't exist), `/` gets the app, which goes to `/dashboard`. Under Vite (`npm run dev`) that's always what happens: preview the website with `npm run site:dev` instead.

## Working on it

```bash
npm ci --prefix site   # once
npm run site:dev       # http://localhost:4321/, with live reload
npm run site:build     # site/dist (npm run build does this too)
```

Under `site:dev`, a small plugin in `astro.config.mjs` (`appIcons`) serves the app's icons from the root `public/`. The links to the app and docs don't work, because they're on the app's server. To check them, run `npm run build` and `npm start`, and open http://localhost:3001/.

Prettier and oxlint don't check `.astro` files. Check the pages in a browser, at phone and desktop widths, in light and dark.
