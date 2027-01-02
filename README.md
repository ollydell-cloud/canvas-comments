<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/hero-dark.jpg">
    <img alt="Canvas Comments: realtime comment threads, pinned to any spot on an infinite canvas" src="assets/readme/hero-light.jpg" width="100%">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/ollydell-cloud/canvas-comments/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/ollydell-cloud/canvas-comments/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/ollydell-cloud/canvas-comments/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/ollydell-cloud/canvas-comments"></a>
  <a href="LICENSE.md"><img alt="Licence: FSL-1.1-MIT" src="https://img.shields.io/badge/licence-FSL--1.1--MIT-blue"></a>
</p>

<h3 align="center">A canvas where people and AI assistants work together, live.</h3>

<p align="center">
  <a href="https://canvas-comments-production.up.railway.app/dashboard"><strong>Live demo</strong></a> ·
  <a href="https://canvas-comments-production.up.railway.app">Website</a> ·
  <a href="https://canvas-comments-production.up.railway.app/docs/">Docs</a> (<a href="docs-site/docs/index.md">on GitHub</a>) ·
  <a href="https://canvas-comments-production.up.railway.app/asyncapi">API</a> ·
  <a href="https://github.com/ollydell-cloud/canvas-comments/releases">Releases</a> ·
  <a href="PRODUCT.md">Product</a> ·
  <a href="DECISIONS.md">Decisions</a> ·
  <a href="REVIEWERS.md">For reviewers</a>
</p>

Canvas Comments puts conversation where the work is. Drop a thread on any spot of a pan-and-zoom canvas and say what you want: someone answers, or you mention an assistant, such as @Claude, and it changes the canvas. Everyone there sees each change, pointer and keystroke as it happens. One small Node service, one JSON file per thread, and accounts only if you want them: sign in with Google or GitHub, or just type a name. Built by Oliver Dell.

<p align="center">
  <img alt="Demo: Priya asks Claude, in a comment on a poster, to make it feel more like night; Claude makes it dark blue and yellow with a bigger title, and replies; Jonas answers" src="assets/readme/demo.gif" width="100%">
</p>

<p align="center"><sub>Recorded in the app. What Claude does here is scripted for the demo.</sub></p>

## Feature highlights

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/canvas-dark.jpg">
    <img alt="A ceramics review canvas with 3D vases, pinned comment threads, other people's pointers and an open conversation" src="assets/readme/canvas-light.jpg" width="100%">
  </picture>
</p>

- **Ask an assistant in a comment:** mention @Claude, @ChatGPT, @Gemini or @OpenRouter, with your own API key, or the server's own model with @Ollama. It changes what you pinned the comment to, replies with what it did, and **Undo changes** takes it back. Or [connect your own](docs-site/docs/user-guide/ai-assistants.md) over MCP.
- **Draw and lay out:** shapes, text, frames with rows and columns, a pen, components with linked copies, and named colours. Add a web page or an SVG as items to edit, and download a frame as a picture or a web page.
- **Infinite canvas:** pan and zoom with mouse, trackpad, touch or keyboard, over notes, images, checklists and live 3D models, with a minimap for large canvases.
- **Pinned threads:** click any spot to comment. A pin remembers the item under it and your zoom, and can be dragged somewhere else.
- **Sticky notes:** add notes in six colours from the toolbar or with **N**, type straight away, and drag them around. Everyone sees them live, and comments pinned to a note move with it.
- **Diagrams:** flowcharts, sequence diagrams, mind maps and more, written in Mermaid with a live preview. Paste Mermaid text or drop a `.mmd` file to bring one in; download it as `.mmd`.
- **Conversations:** replies, likes, edits, deletes, resolve and reopen, **Resolve all**, and "… is typing".
- **Live presence:** everyone's pointer, name and colour, and who's online on each canvas.
- **Undo and redo** for your own changes, even deletes, following [Figma's multiplayer model](https://www.figma.com/blog/how-figmas-multiplayer-technology-works/).
- **Many canvases:** a dashboard with thumbnails, canvas types to start from, owners who can lock or delete, and links that preview in Slack.
- **History and people:** every change to a canvas, and everything one person has done, with links back to the thread.
- **Playback:** steps through the comments in the order they were written.
- **Robot users:** up to 50 pretend people who move, type and reply, for demos.
- **Stays current:** open pages offer a reload after a deploy, and each deploy publishes a [GitHub release](https://github.com/ollydell-cloud/canvas-comments/releases).
- **Keyboard and screen readers:** every action works without a mouse. Press **?** for the shortcuts. Light and dark themes.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/dashboard-dark.jpg">
    <img alt="The dashboard: canvas types to start from, and every canvas with its thumbnail, who's online, when it was last active and its owner" src="assets/readme/dashboard-light.jpg" width="100%">
  </picture>
</p>

## Quick start

Requires Node 26 (`nvm install` reads `.nvmrc`).

```sh
npm install
npm ci --prefix docs-site   # the documentation site, needed by npm run build
npm run dev                 # server on :3001, Vite on :5173
```

Open http://localhost:5173 in two browser windows with different names to see it update live. Data is written to `./data/`, which git ignores. `npm run seed` fills it with test people, threads and replies.

## How it's built

- **One TypeScript service:** a Node server for the React client, the WebSocket API at `/ws`, and the docs at `/docs/`. The server checks every change, saves it and sends it to everyone on that canvas.
- **Client:** React 19, Vite, Tailwind CSS v4, three.js. Panning and zooming write one CSS transform per frame, outside React, and stay within 16.7 ms a frame at 4× CPU slowdown.
- **Storage:** one JSON file per thread, per canvas, and per canvas's sticky notes and diagrams, held in memory, on a Railway volume.

```sh
npm run typecheck && npm run lint && npm run format:check && npm test && npm run build && npm run test:browser   # what CI runs; the last needs Chrome
```

The realtime API is described in [AsyncAPI 3.0](public/asyncapi.yaml); [browse it in AsyncAPI Studio](https://canvas-comments-production.up.railway.app/asyncapi). The [technical docs](docs-site/docs/technical/index.md) cover the architecture, data model, realtime protocol, canvas, client, local development and deployment. [`DECISIONS.md`](DECISIONS.md) records why things are the way they are, and [`AGENTS.md`](AGENTS.md) is the guide for contributors and coding agents.

## Deploying to Railway

1. Create a Railway project with **Deploy from GitHub repo**. In its **Settings**, enter the build command, start command, health check and restart policy from [Railway configuration](docs-site/docs/technical/deployment.md#railway-configuration).
2. Add a **Volume** mounted at `/data`. Without it, comments are lost on every deploy.
3. Generate a public domain under **Settings → Networking**.
4. Under **Settings → Source**, keep auto-deploys on for `main` and turn on **Wait for CI**.

Keep it at **one replica**: state lives in memory and on one volume. Each successful deploy is tagged and released on GitHub automatically, with notes from the merged pull requests; see [Releases](docs-site/docs/technical/deployment.md#releases).

## Limitations

This is a demo, by design:

- Signing in is optional. Signed-in names are protected; typed names are honour-system, so for them "only the author" and "only the owner" aren't security.
- One instance, with everything in memory.
- Rate limits and caps keep the public demo usable; they're not a defence against a determined attacker.
- Canvas items come from the canvas type; they can't be added or edited yet.
- No automated UI tests: unit tests cover the rules, and the interface is checked in a browser.

## Author

Built by **Oliver Dell**, with [Claude Code](https://claude.com/claude-code) as a pair programmer. Reviewing it, for example as an interview assignment? Start with [For reviewers](REVIEWERS.md).

## Licence

[Functional Source License 1.1, MIT Future License](LICENSE.md) (FSL-1.1-MIT): you may use, copy and change it for any purpose except offering a competing product or service, and each version becomes MIT-licensed two years after it's released. Versions up to v1.17.1 were released under MIT, and stay MIT.
