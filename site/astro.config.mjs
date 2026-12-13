// The website at / (see docs-site/docs/technical/website.md). It builds to site/dist, which the
// app's server serves; /dashboard, /c/<id> and /docs/ belong to the app and the docs site.
import { defineConfig } from "astro/config";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  site: "https://canvas-comments-production.up.railway.app",
  // One folder per page (features/index.html), served at /features/ like the docs.
  build: { format: "directory" },
  trailingSlash: "always",
  server: { port: 4321 },
  vite: { plugins: [tailwindcss()] },
});
