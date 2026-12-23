---
title: Maintaining the documentation
sidebar_label: Maintaining the docs
---

# Maintaining the documentation

This site is built with [Docusaurus](https://docusaurus.io/) from `docs-site/`, and served by the app at `/docs/`.

## The rule

**Every change to behaviour, setup or architecture updates the documentation in the same commit.** A change isn't finished until the docs match it.

| If you change… | Update |
|---|---|
| Anything a user sees or does (UI text, controls, shortcuts, limits) | The matching page in `docs-site/docs/user-guide/` |
| Messages or fields | [Realtime protocol](realtime-protocol.md), [Data model](data-model.md) |
| Rules (who can do what) | [Data model → Rules](data-model.md#rules), and the user guide |
| Canvas behaviour | [Canvas internals](canvas.md), [Moving around the canvas](../user-guide/canvas.md), [Keyboard and gestures](../user-guide/shortcuts.md) |
| Files or folders | [Project structure](project-structure.md) |
| Scripts, environment variables, setup | [Local development](local-development.md) |
| Build, hosting, CI | [Deployment and CI](deployment.md) |
| The website | [The website](website.md) |
| A goal finished or changed, or a new word in the interface | `PRODUCT.md` |
| A significant product or technical decision | `DECISIONS.md`, plus the pages above |

`AGENTS.md` at the repository root repeats this rule for coding agents.

## Layout

```text
docs-site/
├── docs/
│   ├── index.md          Landing page (/docs/)
│   ├── user-guide/       For people using the app
│   │   ├── img/          Its screenshots (npm run docs-images)
│   │   └── screens.md    Screens at a glance: generated, git-ignored (see below)
│   └── technical/        For developers
│       └── images.md     Images and diagrams: generated, git-ignored (see below)
├── sidebars.ts           Page order: one sidebar per audience
├── docusaurus.config.ts  Site settings (baseUrl /docs/, broken links and anchors fail the build), and writes images.md and screens.md
├── src/css/custom.css    Colours matching the app
└── static/img/           Logo and favicon
```

## Writing

- **User guide:** plain language for non-technical readers. Use the exact labels shown in the app, in bold. Describe what to do and what happens; leave out how it works.
- **Technical:** for developers new to the codebase. Name files and functions so readers can find them. Explain why as well as what, and link to `DECISIONS.md` for the longer reasoning.
- **New pages** need an entry in `sidebars.ts`.
- **Links between pages** use relative file paths, such as `../user-guide/canvas.md`, so the build can check them.
- **Screenshots** in the user guide come from `npm run docs-images` (after `npm run build`), which photographs a made-up review in Chrome and writes `docs/user-guide/img/*.jpg`. Show one with a relative path and a description of what it shows, such as `![The Share dialog: …](img/share.jpg)`, so it works on GitHub too. Rerun the script after a visible change to a screen the guide shows, and commit the pictures; to add one, add a step to `scripts/docs-images.mjs`.

## Images and diagrams

Two pages list the documentation's pictures, each with a thumbnail (select it for the full picture), its description, and links to each page and section it appears in:

- [Images and diagrams](images.md), at the end of the technical sidebar: every picture in the docs, with its file, for maintainers.
- [Screens at a glance](../user-guide/screens.md), at the end of the user guide's sidebar: only the user guide's pictures, in plain words and without files, so readers can find the screen in front of them and jump to the part of the guide that explains it.

Both are generated, never edited: `docusaurus.config.ts` calls `writeImageIndex()` from `scripts/docs-image-index.mjs` once for each (`variant: "technical"`, and `"user"` with `only: "user-guide"`; the wording is in `VARIANTS`) each time the docs are built or previewed, before Docusaurus reads the pages, so they can't fall behind. Each reads the pages under `docs/` (not the two indexes) in the sidebars' order and finds:

- Markdown images (`![…](img/x.jpg)`) and HTML `<img>` tags, but not ones quoted in code;
- Mermaid diagrams (fenced `mermaid` blocks), listed as diagrams;
- for each, the nearest heading above it from `##`, as the section to link to, with the anchor Docusaurus gives it (`createSlugger()`, the same rules as github-slugger, or an explicit `{#id}`).

The pages are written to `docs/technical/images.md` and `docs/user-guide/screens.md`, which are in `.gitignore`, and only when their text changed. A live preview (`npm run docs:dev`) lists new pictures after a restart. `onBrokenAnchors: "throw"` makes the build fail on any link to a section that doesn't exist, these pages' included. Tests are in `scripts/docs-image-index.test.mjs`.

## Commands

```bash
npm ci --prefix docs-site   # once, to install
npm run docs:dev            # live preview at http://localhost:3000/docs/
npm run docs:build          # build to docs-site/build (also part of npm run build)
```

After `npm run build` and `npm start`, the app serves the built docs at http://localhost:3001/docs/, as in production.
