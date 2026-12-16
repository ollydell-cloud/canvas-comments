import { themes as prismThemes } from "prism-react-renderer";
import type { Config } from "@docusaurus/types";
import type * as Preset from "@docusaurus/preset-classic";
import sidebars from "./sidebars";
import { writeImageIndex } from "../scripts/docs-image-index.mjs";

const baseUrl = "/docs/";

// The picture indexes, generated: Images and diagrams (docs/technical/images.md: every picture in the
// docs, for maintainers) and Screens at a glance (docs/user-guide/screens.md: the user guide's, in
// plain words), each with links to the page and section a picture appears in. Written here, before
// the docs are read, each time they're built or previewed, in the sidebars' order; both are in
// .gitignore, so they can't go stale. A preview picks up new pictures when restarted.
const docsDir = new URL("./docs", import.meta.url).pathname;
const indexes = {
  technical: new URL("./docs/technical/images.md", import.meta.url).pathname,
  user: new URL("./docs/user-guide/screens.md", import.meta.url).pathname,
};
const order = Object.values(sidebars)
  .flat()
  .filter((item): item is string => typeof item === "string");
const skip = Object.values(indexes);
writeImageIndex({ docsDir, outFile: indexes.technical, order, baseUrl, variant: "technical", skip });
writeImageIndex({ docsDir, outFile: indexes.user, order, baseUrl, variant: "user", only: "user-guide", skip });

// Served by the app's own server at /docs (see src/server/index.ts), so the
// docs deploy with the app. Build output: docs-site/build.
const config: Config = {
  title: "Canvas Comments",
  tagline: "Realtime comments pinned to an infinite canvas",
  favicon: "img/favicon.ico",

  future: { v4: true },

  url: "https://canvas-comments-production.up.railway.app",
  baseUrl,
  trailingSlash: true,

  // Broken links, and links to a section that isn't there, fail the build; CI builds the docs on every push.
  onBrokenLinks: "throw",
  onBrokenAnchors: "throw",
  markdown: { hooks: { onBrokenMarkdownLinks: "throw" } },

  i18n: { defaultLocale: "en", locales: ["en"] },

  presets: [
    [
      "classic",
      {
        docs: {
          routeBasePath: "/",
          sidebarPath: "./sidebars.ts",
          showLastUpdateTime: false,
        },
        blog: false,
        theme: { customCss: "./src/css/custom.css" },
      } satisfies Preset.Options,
    ],
  ],

  themeConfig: {
    colorMode: { respectPrefersColorScheme: true },
    navbar: {
      title: "Canvas Comments",
      logo: { alt: "Canvas Comments", src: "img/logo.svg" },
      items: [
        { type: "docSidebar", sidebarId: "userGuide", position: "left", label: "User guide" },
        { type: "docSidebar", sidebarId: "technical", position: "left", label: "Technical" },
        { href: "https://canvas-comments-production.up.railway.app/dashboard", label: "Open the app", position: "right", target: "_self" },
      ],
    },
    footer: {
      style: "light",
      copyright: "Canvas Comments · a demo of realtime threaded comments on an infinite canvas.",
    },
    prism: {
      theme: prismThemes.github,
      darkTheme: prismThemes.dracula,
      additionalLanguages: ["bash", "json"],
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
