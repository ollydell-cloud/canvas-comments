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
| A significant product or technical decision | `DECISIONS.md`, plus the pages above |

`AGENTS.md` at the repository root repeats this rule for coding agents.

## Layout

```text
docs-site/
├── docs/
│   ├── index.md          Landing page (/docs/)
│   ├── user-guide/       For people using the app
│   │   └── img/          Its screenshots (npm run docs-images)
│   └── technical/        For developers
├── sidebars.ts           Page order: one sidebar per audience
├── docusaurus.config.ts  Site settings (baseUrl /docs/, broken links fail the build)
├── src/css/custom.css    Colours matching the app
└── static/img/           Logo and favicon
```

## Writing

- **User guide:** plain language for non-technical readers. Use the exact labels shown in the app, in bold. Describe what to do and what happens; leave out how it works.
- **Technical:** for developers new to the codebase. Name files and functions so readers can find them. Explain why as well as what, and link to `DECISIONS.md` for the longer reasoning.
- **New pages** need an entry in `sidebars.ts`.
- **Links between pages** use relative file paths, such as `../user-guide/canvas.md`, so the build can check them.
- **Screenshots** in the user guide come from `npm run docs-images` (after `npm run build`), which photographs a made-up review in Chrome and writes `docs/user-guide/img/*.jpg`. Show one with a relative path and a description of what it shows, such as `![The Share dialog: …](img/share.jpg)`, so it works on GitHub too. Rerun the script after a visible change to a screen the guide shows, and commit the pictures; to add one, add a step to `scripts/docs-images.mjs`.

## Commands

```bash
npm ci --prefix docs-site   # once, to install
npm run docs:dev            # live preview at http://localhost:3000/docs/
npm run docs:build          # build to docs-site/build (also part of npm run build)
```

After `npm run build` and `npm start`, the app serves the built docs at http://localhost:3001/docs/, as in production.
