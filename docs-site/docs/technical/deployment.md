---
title: Deployment and CI
sidebar_label: Deployment and CI
---

# Deployment and CI

## How a change reaches production

1. A commit is pushed to `main`.
2. **GitHub Actions CI** (`.github/workflows/ci.yml`) installs dependencies, then runs `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build`, which includes the docs. A broken link in the docs fails the build.
3. **Railway** is connected to the repository with **Wait for CI** on, so it deploys only once CI has passed.
4. Railway runs the build command from `railway.json`, starts the server, and switches traffic over once `GET /healthz` responds. It then stops the previous version.

Live app: https://canvas-comments-production.up.railway.app. The documentation is at `/docs/` on the same address.

## Railway configuration

`railway.json`:

| Setting | Value |
|---|---|
| Build command | Installs the docs dependencies, then `npm run build` |
| Start command | `node dist/node/server/index.js`: Node directly, not `npm start` (see below) |
| Health check | `/healthz` |
| Restart policy | On failure |

**Node version:** 26, the current LTS. Railway's builder, [Railpack](https://railpack.com/languages/node), takes it from `engines.node` in `package.json` (`^26`: the latest 26.x), which it reads before `.nvmrc`; CI and `nvm` read `.nvmrc` (`26`). So all three run the same major version and pick up its patch releases. Railpack skips releases less than two weeks old, so a new patch reaches Railway a little later. The build log shows the version it installed. A `RAILPACK_NODE_VERSION` variable in Railway would override both. To move to a new major version, change `.nvmrc` and `engines.node` in both `package.json` files together.

On the service:

- **Volume** mounted at `/data`. The server picks it up from `RAILWAY_VOLUME_MOUNT_PATH`. Without it, comments are lost on every deploy.
- **One replica.** State is in memory and on one volume; see [Data model and storage](data-model.md#storage).
- **Settings → Source:** `main` branch, auto-deploy on, **Wait for CI** on.
- **Settings → Networking:** a public domain.

## Clean shutdown

When Railway replaces or stops a version, it sends `SIGTERM` to the container's main process. The server handles it: it closes WebSocket connections with code 1012, waits for queued file writes (`flush()`), logs `SIGTERM received, shutting down`, and exits.

That only works if Node itself receives the signal. Under `npm start`, the chain is npm → `sh -c` → node, and the signal doesn't always get through. The old version's log then ends with `npm error … signal SIGTERM`, which Railway reports as a crash, and writes in progress can be lost. Starting Node directly avoids both.

When checking the logs of a version that was replaced, expect `SIGTERM received, shutting down` and no npm errors.

## Checking a deploy

```bash
gh run list --limit 1                       # CI result for the latest push
gh api repos/<owner>/<repo>/deployments     # Railway records each deployment on GitHub
curl https://canvas-comments-production.up.railway.app/healthz
```

The deployment's status on GitHub turns to `success` once Railway has switched to the new version.

## Open pages after a deploy

The client is a single-page app, so a tab left open keeps running the old code. The server sends its client version (a hash of `dist/client/index.html`) on every WebSocket connection. A deploy restarts the server, open pages reconnect, and any page that started on another version shows **A new version of Canvas Comments is available** with **Reload**. Nothing polls. A deploy that changes only the server keeps the same version, so no notice.

## Rolling back

In Railway, open the service's **Deployments**, choose an earlier deployment and select **Redeploy**. Or revert the commit on `main`; CI and Railway deploy the revert as usual.

## Data on deploys

Thread files stay on the volume across deploys. New fields are added to old files when they're loaded (`upgrade()` in `src/server/store.ts`), so deploys need no migration step. Keep it that way: every new stored field needs a default there.

## Dependency updates

Dependabot (`.github/dependabot.yml`) opens pull requests to update dependencies. CI runs on them like on any other pull request.

| What | When | Pull requests |
|---|---|---|
| The app (`package.json`) | Weekly, Monday | One for all minor and patch updates; one per major update |
| The docs site (`docs-site/package.json`) | Weekly, Monday | One for all `@docusaurus/*` packages together, since they must share a version; one for the other minor and patch updates; one per other major update |
| GitHub Actions in `.github/workflows` | Monthly | One for all |

- **Cooldown:** npm updates wait 3 days after a release, so a broken or compromised version has usually been pulled by then.
- **Nothing merges automatically.** A merge to `main` deploys to Railway, and CI doesn't test the UI. Before merging, read the release notes for major updates, and check the app in a browser for anything that touches the client (React, Vite, Tailwind, three.js).
- **Security alerts** are a repository setting, not part of this file: turn on Dependabot alerts and security updates under **Settings → Code security**. Security updates are opened as soon as a fix is released, outside the weekly schedule.
- **Docs-only advisories:** most `npm audit` findings are in `docs-site`, in packages Docusaurus uses to build the site or run its live preview (`npm run docs:dev`). Production serves the built docs as static files, so that code never runs on Railway. They still matter on developer machines and in CI, so take the Docusaurus updates when they come.

## Why not deploy from GitHub Actions?

An earlier version ran `railway up` from Actions. That needs a Railway project token, which requires a verified Railway account. Railway's own GitHub integration with Wait for CI gives the same guarantee without storing a token. See decision 11 in `DECISIONS.md`.
