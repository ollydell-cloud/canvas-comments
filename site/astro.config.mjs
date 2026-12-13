// The website at / (see docs-site/docs/technical/website.md). It builds to site/dist, which the
// app's server serves; /dashboard, /c/<id> and /docs/ belong to the app and the docs site.
import { createReadStream } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "astro/config";
import tailwindcss from "@tailwindcss/vite";

/**
 * The app's icons, from the root public/ folder, for `npm run site:dev`. In production the app's
 * server serves them; without this the preview has no favicon, and, with trailing slashes on,
 * Astro redirects /favicon.svg to /favicon.svg/, which doesn't exist either.
 */
const ICONS = { "/favicon.svg": "image/svg+xml", "/favicon-32.png": "image/png", "/apple-touch-icon.png": "image/png" };
const appIcons = {
  name: "app-icons",
  enforce: "pre",
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const path = req.url?.split("?")[0] ?? "";
      if (!(path in ICONS)) return next();
      res.setHeader("content-type", ICONS[path]);
      createReadStream(new URL(`../public${path}`, import.meta.url))
        .on("error", next)
        .pipe(res);
    });
  },
};

export default defineConfig({
  site: "https://canvas-comments-production.up.railway.app",
  // One folder per page (features/index.html), served at /features/ like the docs.
  build: { format: "directory" },
  trailingSlash: "always",
  server: { port: 4321 },
  vite: {
    plugins: [tailwindcss(), appIcons],
    // The repository's root, for figures read from its files at build time (src/facts.ts).
    define: { __REPO__: JSON.stringify(fileURLToPath(new URL("..", import.meta.url))) },
  },
});
