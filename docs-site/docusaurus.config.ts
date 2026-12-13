import { themes as prismThemes } from "prism-react-renderer";
import type { Config } from "@docusaurus/types";
import type * as Preset from "@docusaurus/preset-classic";

// Served by the app's own server at /docs (see src/server/index.ts), so the
// docs deploy with the app. Build output: docs-site/build.
const config: Config = {
  title: "Canvas Comments",
  tagline: "Realtime comments pinned to an infinite canvas",
  favicon: "img/favicon.ico",

  future: { v4: true },

  url: "https://canvas-comments-production.up.railway.app",
  baseUrl: "/docs/",
  trailingSlash: true,

  // Broken links fail the build, and CI builds the docs on every push.
  onBrokenLinks: "throw",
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
