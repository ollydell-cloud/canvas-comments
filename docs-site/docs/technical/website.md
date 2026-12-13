---
title: The website
sidebar_label: Website
---

# The website

The website introduces Canvas Comments as a portfolio project: what it does, and how it was designed and built. It's served at `/` on the same server as the app (`/dashboard`, `/c/<id>`) and the docs (`/docs/`).

It's an [Astro](https://astro.build/) site in `site/`, with its own `package.json` like `docs-site/`. Astro builds plain HTML and CSS, with no JavaScript beyond the one-line theme script, into `site/dist/`.

## Pages

| Address | File | Contents |
|---|---|---|
| `/` | `site/src/pages/index.astro` | What the app does, with links to the app and to how it's built |
| `/features/` | `site/src/pages/features.astro` | Each feature, with screenshots and links to the user guide |
| `/build/` | `site/src/pages/build.astro` | How it was built: the first afternoon, the architecture, chosen decisions, the engineering |
| `/changelog/` | `site/src/pages/changelog.astro` | The GitHub releases |

Every page uses `site/src/layouts/Base.astro`: the head (title, description, link preview), the navigation and the footer. Addresses the website links to (the app, the docs, GitHub) are in `site/src/links.ts`. A new page needs a link in the navigation in `Base.astro`.

## Styling

The website uses Tailwind CSS v4 and the app's colour tokens, so it looks like the app. The tokens (`bg-card`, `text-muted`, `border-line`, `text-accent`…) and the dark theme are in `src/client/tokens.css`, which both `src/client/styles.css` and `site/src/styles/site.css` import. Change a colour there and both follow.

The theme follows the one chosen in the app (`canvas-comments:theme` in `localStorage`), or the browser's setting, set before the first paint by the script in `Base.astro`. The website has no theme switch of its own.

## How it's served

`serveStatic()` in `src/server/index.ts` serves both the website and the docs. Each page is a folder with an `index.html`, so `/features/` is `features/index.html` and `/features` redirects to `/features/`. Files in `site/dist/_astro/` have hashed names and are cached for a year.

The server tries the website before the app's own files. Any address the website doesn't have goes on to the app as before: `/dashboard`, `/c/<id>`, `/assets/…`, the icons, and the app's own page for anything else. So the website must not have a page at an address the app uses, such as `dashboard` or `c`.

Without a build of the website (`SITE_DIR` doesn't exist), `/` gets the app, which goes to `/dashboard`. Under Vite (`npm run dev`) that's always what happens: preview the website with `npm run site:dev` instead.

## Working on it

```bash
npm ci --prefix site   # once
npm run site:dev       # http://localhost:4321/, with live reload
npm run site:build     # site/dist (npm run build does this too)
```

Under `site:dev` the app's icons and the links to the app and docs don't work, because they're on the app's server. To check them, run `npm run build` and `npm start`, and open http://localhost:3001/.

Prettier and oxlint don't check `.astro` files. Check the pages in a browser, at phone and desktop widths, in light and dark.
