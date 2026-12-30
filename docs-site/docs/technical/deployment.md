---
title: Deployment and CI
sidebar_label: Deployment and CI
---

# Deployment and CI

## How a change reaches production

1. A commit is pushed to `main`.
2. **GitHub Actions CI** (`.github/workflows/ci.yml`) runs on every pull request and push. The repository's **CI** ruleset requires its `check` job before anything merges into `main`, so a pull request with auto-merge on merges once it passes, and one that fails stays open. Auto-merge has to be turned on before `check` passes, in little over a minute: GitHub refuses it on a pull request that's ready to merge, so it's turned on as the pull request is opened (see [Opening a pull request](#opening-a-pull-request)). It installs dependencies, then runs `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`, and `npm run build`, which includes the docs and the website. A broken link in the docs fails the build. The build gets `GITHUB_TOKEN`, so the website's changelog can fetch the releases without GitHub's anonymous rate limit; on Railway it fetches without one, and if that fails the changelog links to GitHub instead.
3. **Railway** is connected to the repository with **Wait for CI** on, so it deploys only once CI has passed.
4. Railway runs the [build command](#railway-configuration) from its settings, starts the server, and switches traffic over once `GET /healthz` responds. It then stops the previous version.

Website: https://canvas-comments-production.up.railway.app. The app is at `/dashboard` and the documentation at `/docs/` on the same address.

## Opening a pull request

For AI agents and anyone else shipping a finished change (when to, and when to ask first, is in `AGENTS.md`, Shipping).

**Every PR an agent opens for its own change must merge by itself once its checks pass.** CI takes about two minutes, and GitHub refuses auto-merge on a PR whose checks have already passed, so prepare everything first and turn it on the moment the PR exists:

1. **Before opening the PR,** push the screenshots, if any, to `pr-screenshots` in a folder named after the branch (below), and write the whole description, their `<img>` tags included, to a file.
2. **In one command,** open the PR with that description and turn on auto-merge with squash. In a Claude Code cloud session, where `gh pr` is refused: `N=$(gh api repos/ollydell-cloud/canvas-comments/pulls -f title="…" -f head=<branch> -f base=main -F body=@<file> --jq .number) && gh api -X PUT repos/ollydell-cloud/canvas-comments/pulls/$N/ccr/auto_merge -f merge_method=squash`. Elsewhere: `gh pr create --title "…" --body-file <file> && gh pr merge --auto --squash`.
3. **Check** it's on, or already merged, as below.
4. **If GitHub answers that the PR is in "clean status",** its checks have already passed and there's nothing left to wait for: squash-merge it at once, without asking, at the commit you pushed (`gh api -X PUT repos/ollydell-cloud/canvas-comments/pulls/<n>/merge -f merge_method=squash -f sha=<commit>`). The **CI** ruleset still refuses it if `check` hasn't passed. For any other refusal, don't merge by hand: report it.

**While it waits:** don't edit the PR or push to it. On #142, whose description was edited in that time, GitHub turned auto-merge off as CI passed, without saying why, and the PR sat open. Before reporting, check it's still on (`gh api repos/ollydell-cloud/canvas-comments/pulls/<n> --jq .auto_merge` isn't null, or the PR has merged); if it's off, turn it on again. A change to a PR that's waiting (a fix, an edit the person asked for) is followed by turning auto-merge on again and the same check. If CI fails, the PR stays unmerged and shows it.

`.claude/settings.json` allows `git checkout -b`, `git add`, `git commit`, `git push` and `gh api` without a permission prompt, so Claude Code sessions can do this unattended.

**The description, branch and pictures:**

- **Write every PR description for the release notes:** a `## Summary` section (up to the next `##` heading) in plain words about what changed for people using the app; that section is copied into the release. Put checks and test details under later headings.
- **Attach what shows the change:** for anything a user can see (UI, the website, the docs' pictures), add screenshots from the browser check to the PR description, under a `## Screenshots` heading after the summary: before and after when something changed, wide and phone size when the layout differs, light and dark when colours changed. A short GIF or video when the change is movement or an interaction. Show only test data (the simulated feeds, `npm run seed`), never production data or anyone's real name or email. Keep the pictures out of the repository's branches, not as committed files. A person can drop them into the PR's description in GitHub's web editor. `gh` can't upload images, so an agent puts them in the public repository [ollydell-cloud/pr-screenshots](https://github.com/ollydell-cloud/pr-screenshots) and embeds them itself rather than leaving the upload to the person (in a Claude Code cloud session, attach it with `add_repo`: gist writes are refused there): before opening the PR, push the PNGs to a folder named after its branch with `/` as `-` (`feature-winds-all-heights/`; older ones are `pr-<number>/`), on its `main`, and put `<img src="https://raw.githubusercontent.com/ollydell-cloud/pr-screenshots/main/<folder>/<file>.png" alt="…" width="…">` tags, each row of the table on one line, in the description the PR is opened with. Anyone can see that repository, so test data only, as above, and never move or delete its files: merged PRs link to them. No screenshots for changes with nothing to see (server rules, scripts, refactors); say how it was checked instead.
- **Name the branch for the version bump:** `feature/…` (or `feat/…`) bumps the minor version; `fix/…`, `chore/…` and Dependabot bump the patch. Add the `breaking` label for a major bump.
- **Delete the branch after a merge**, on GitHub and locally (`git push origin --delete <branch>`, `git branch -D <branch>`), once the PR shows as merged. The release still finds the version bump: it reads the branch name from the merged PR, which keeps it. Remove any worktree on the branch first (`git worktree remove`).

## Railway configuration

Entered in the canvas service's **Settings** in Railway, as no file in the repository sets them:

| Setting | Value |
|---|---|
| Custom Build Command | `npm ci --prefix docs-site && npm ci --prefix site && npm run build` |
| Custom Start Command | `node dist/node/server/index.js`: Node directly, not `npm start` (see [Clean shutdown](#clean-shutdown)) |
| Healthcheck Path | `/healthz` |
| Restart Policy | On failure |

They used to be in `railway.json`. Railway's [Config as Code](https://docs.railway.com/deploy/config-as-code) is deprecated, and it stops reading such files on 1 January 2027. Don't add one back: until then it would override these settings, even with the service's config file path empty, because Railway looks for a file with that name by itself.

**Node version:** 26, the current LTS. Railway's builder, [Railpack](https://railpack.com/languages/node), takes it from `engines.node` in `package.json` (`^26`: the latest 26.x), which it reads before `.nvmrc`; CI and `nvm` read `.nvmrc` (`26`). So all three run the same major version and pick up its patch releases. Railpack skips releases less than two weeks old, so a new patch reaches Railway a little later. The build log shows the version it installed. A `RAILPACK_NODE_VERSION` variable in Railway would override both. To move to a new major version, change `.nvmrc` and `engines.node` in both `package.json` files together.

On the service:

- **Volume** mounted at `/data`. The server picks it up from `RAILWAY_VOLUME_MOUNT_PATH`. Without it, comments are lost on every deploy.
- **One replica.** State is in memory and on one volume; see [Data model and storage](data-model.md#storage).
- **Settings → Source:** `main` branch, auto-deploy on, **Wait for CI** on.
- **Settings → Networking:** a public domain.

## The feeds service

The live data feeds can run as a second service in the same Railway project, from the same repository (see [Live data](live-data.md#the-feeds-service)). Until it's set up, the canvas server runs them itself, so nothing breaks before or during the move.

The feeds service's settings are entered in its **Settings** in Railway too:

| Setting | Value |
|---|---|
| **Build → Custom Build Command** | `npm run build:feeds`: the server code only, no client, docs or website |
| **Build → Watch Paths** | `/src/server/**`, `/src/shared/**`, `/package.json`, `/package-lock.json`, `/tsconfig.server.json`: changes to the client, docs or website don't redeploy it |
| **Deploy → Custom Start Command** | `node dist/node/server/feeds/service.js`: Node directly, as on the canvas service ([Clean shutdown](#clean-shutdown)) |
| **Deploy → Healthcheck Path** | `/healthz` |
| **Deploy → Restart Policy** | On failure |
| **Source** | `main` branch, **Wait for CI** on |
| **Networking** | No public domain: the canvas server reaches it at `feeds.railway.internal` on the private network |

To set it up:

1. **New service:** in the Railway project, **New → GitHub Repo**, this repository. Name it `feeds`.
2. **Settings:** enter the ones in the table above. The top of its first build log names any config file it read; it should name none, and run `npm run build:feeds`.
3. **Variables on `feeds`:** `PORT=3002`, so its private address has a known port; `FEEDS_TOKEN`, a random string of 32 characters or more (`openssl rand -hex 32`), and move the feeds' keys here from the canvas service: `ADSBLOL_API_KEY`, `OXYFI_API_KEY`, `TRAFIKVERKET_API_KEY`, `MBTA_API_KEY`. Move Oxyfi's key, don't copy it: a key serves one connection, so two services with it take turns cutting each other off.
4. **Variables on the canvas service:** `FEEDS_URL=http://feeds.railway.internal:3002` and the same `FEEDS_TOKEN`. Railway redeploys it.
5. **Check:** the canvas service's **Deploy Logs** say `Live data feeds from the feeds service at …`, with no `Feeds service link failed` after it; `GET /api/config` lists the keyed feeds in `keyedFeeds`; and a widget, such as `/widgets/sim.aircraft`, moves. The feeds service's logs show `canvas-comments feeds service listening on :3002`.

**Volume:** none needed. The flight routes' files are kept in `<DATA_DIR>/cache/routes/` when there's a volume, and fetched again after each deploy when there isn't.

**Going back:** remove `FEEDS_URL` from the canvas service (and put the keys back there): it runs the feeds itself again.

**Cost:** on Railway's Free plan, a project has 3 services; the canvas server, the feeds service and Postgres use them all. Free services sleep when idle, which the canvas server's live connections don't suit: plan on Hobby.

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

The client is a single-page app, so a tab left open keeps running the old code. The server sends its client version (a hash of `dist/client/index.html`) on every WebSocket connection. A deploy restarts the server, open pages reconnect, and any page that started on another version shows **New version ready** with **Reload**. Nothing polls. A deploy that changes only the server keeps the same version, so no notice.

## Releases

Every successful production deploy becomes a GitHub release, without anyone doing anything:

1. Railway records each deploy on GitHub as a deployment of its commit, with statuses.
2. A `success` status for the production environment runs `.github/workflows/release.yml` (`deployment_status`), one run at a time.
3. It runs `scripts/release.mjs --sha <deployed commit>`:
   - It finds the previous `v*` tag on an earlier commit.
   - It collects the PRs whose merge commits fall between that tag and this commit. Several PRs merged in quick succession share one release, because Railway deploys only the latest.
   - It bumps the version from their branches: `feature/` or `feat/` (or an `enhancement` label) bumps the minor version, a `breaking` label bumps the major version, and anything else bumps the patch. It reads each branch's name from its merged PR (`headRefName`), so branches are deleted after merging: the repository keeps only open work. The first release was v1.0.0.
   - It tags the commit and publishes the release.
4. The release notes say when Railway deployed the commit and which commit it was (Railway's dashboard lists deployments by commit SHA and message). If Railway recorded the deployment but never reported it finished (it sometimes leaves one `in_progress` though it went live, so no release is made until someone runs the workflow by hand), they say when it started instead; if Railway recorded none, they say so (`deploymentOf()` in `release.mjs`, `notesOf()` in `releaseVersion.mjs`). They then list the PRs with their bumps, each PR's `## Summary` section, and a link comparing it with the previous release. `@` names are defused so nobody is notified.

**In the app:** at startup, the server asks GitHub's public API (`/repos/<owner>/<repo>/tags`) which tag points at its commit (`RAILWAY_GIT_COMMIT_SHA`, `RAILWAY_GIT_REPO_OWNER`, `RAILWAY_GIT_REPO_NAME`). Until the release exists, it asks once a minute, for up to an hour (`watchRelease()` in `src/server/release.ts`). Once it knows, it sends `version` again to every page:

- The dashboard's footer shows **Canvas Comments v1.16.0**, linking to the release notes. Until the release exists it shows the commit; locally it shows "development build".
- `GET /healthz` reports `release` and `commit`.

**By hand:** run the **Release** workflow from the Actions tab (`workflow_dispatch`, optionally with a SHA), or locally with an authenticated `gh`:

```bash
node scripts/release.mjs --sha <commit> --dry-run   # what it would create
node scripts/release.mjs --backfill --dry-run       # a release for each merged PR that has none, in order
```

The backfill created v1.0.0 to v1.16.0 for PRs #1 to #25. GitHub dates them when they were created, so their notes give the real deploy time. #4 and #5 were merged within a minute of #6, so Railway deployed only #6, and their notes say so.

Don't create or move `v*` tags by hand: the next version is worked out from them.

## Rolling back

In Railway, open the service's **Deployments**, choose an earlier deployment and select **Redeploy**. Or revert the commit on `main`; CI and Railway deploy the revert as usual.

## Data on deploys

Thread files stay on the volume across deploys. New fields are added to old files when they're loaded (`upgrade()` in `src/server/store.ts`), so deploys need no migration step. Keep it that way: every new stored field needs a default there. With `STORAGE=postgres`, new tables come from `MIGRATIONS` in `src/server/migrations.ts`, applied when the server starts (migration 3 adds `uploads`, for uploaded pictures' files).

Uploaded pictures' files are on the volume too, in `/data/uploads/` (or the `uploads` table), each once by its content. Files no picture uses are deleted 6 hours after they were uploaded (see [Data model](data-model.md#uploaded-files)), so the folder grows only with the pictures on canvases: at most 8 MB a file and 200 pictures a canvas.

## Sign in with Google and GitHub

Signing in is optional, and off until it's set up: each **Continue with …** button shows only when its two variables and `SESSION_SECRET` are set on the service. Set them in Railway (the service's **Variables**); never commit them or paste them anywhere public. Railway redeploys after a change.

1. **Session secret:** run `openssl rand -hex 32` and set the result as `SESSION_SECRET`. Changing it later signs everyone out.
2. **GitHub:** on GitHub, open **Settings → Developer settings → OAuth Apps → New OAuth App**. Homepage URL: `https://canvas-comments-production.up.railway.app`. Authorization callback URL: `https://canvas-comments-production.up.railway.app/auth/github/callback`. Create it, then **Generate a new client secret**. Set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`.
3. **Google:** in Google Cloud Console, pick or create a project. Under **APIs & Services → OAuth consent screen**, set it up as **External** with the app's name and your contact email (scopes: `openid` and `profile` only), and publish it. Under **Credentials → Create credentials → OAuth client ID**, choose **Web application**, with the authorised redirect URI `https://canvas-comments-production.up.railway.app/auth/google/callback`. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
4. **Check:** `curl https://canvas-comments-production.up.railway.app/auth/me` lists the providers that are on, for example `{"account":null,"providers":["google","github"]}`. Then sign in once with each.

For your own computer, make a second OAuth app of each kind with `http://localhost:5173/auth/<provider>/callback`, and set the variables when running `npm run dev`. Each deployment's callback address must be registered with the provider; the server builds it from the request's host (`originOf()`), so it must match exactly.

How it works: `src/server/auth.ts`. `GET /auth/<provider>` saves a random state in a signed cookie for 10 minutes and goes to the provider; `/auth/<provider>/callback` checks the state, swaps the code for a token, reads the profile, saves the account in `accounts.json`, and sets `cc_session`: the account id and an expiry, signed with HMAC-SHA256, `HttpOnly`, `SameSite=Lax`, `Secure` on https, for 30 days. The WebSocket reads it when it connects. `GET /auth/me` says who's signed in and which providers are on; `GET /auth/check?name=` whether a name is an account's; `POST /auth/signout` clears the cookie. Tokens are used once and not kept; neither are emails.

## AI assistants (API keys)

[AI assistants](ai-assistant.md) answer with each person's own API key, kept encrypted on the volume. They're off until `KEYS_SECRET` is set on the service, and need sign-in (above):

1. Run `openssl rand -base64 48` and set the result as `KEYS_SECRET` in Railway (the service's **Variables**). Keep a copy in a password manager: **changing or losing it makes every stored key unreadable**, and people have to add theirs again.
2. Optionally, set `AI_MODEL_ANTHROPIC`, `AI_MODEL_OPENAI`, `AI_MODEL_GEMINI` or `AI_MODEL_OPENROUTER` to change a provider's default model without a release (people can still choose another under **API keys**).
3. New 3D models need nothing more here: each person adds their own [Tripo](ai-assistant.md#making-3d-models) key. The files are kept with the uploaded pictures (`/data/uploads`, or the `uploads` table), a few MB each (one a person uploads, up to 25 MB), so watch the volume's size. `TRIPO_MODEL` changes which of Tripo's models makes them.
4. **Check:** `curl https://canvas-comments-production.up.railway.app/api/config` includes `"apiKeys":true`, and the dashboard shows **API keys** once signed in.

The keys are in `/data/secrets/api-keys.json`, or with `STORAGE=postgres` in the `secrets` table, still encrypted under `KEYS_SECRET`; the nightly backup leaves either out ([Backups](#backups)). Nothing about them is logged: a failed answer logs only the provider and the error's name.

## Ollama

The AI assistant can also answer with your own [Ollama](ai-assistant.md#ollama), without anyone's key. Railway has no graphics cards, so choose where it runs:

- **On Railway, beside the app:** simple and private, but only small models are quick enough, such as `llama3.2:3b`. Good for questions about a canvas. Expect them to be poor at changing one.
- **On a computer of your own with a graphics card:** larger models, which can change the canvas too. The computer has to be on, and reachable.

Where people can sign in, only those who have can ask it. Anyone can sign in to an open app, though, and each question takes the computer's time: at most 30 a minute per person, one after another in Ollama's queue.

### On Railway

This is how it's set up in production. Railway charges for the memory a service holds, and Ollama holds about 2 GB even before anyone asks (5 GB with this model loaded), so let it sleep.

1. **New service:** in the same Railway project, **New → Docker Image**, `ollama/ollama` with a version, such as `ollama/ollama:0.40.26`. Name it `ollama`, and give it the canvas service's region.
2. **Volume** of 5 GB mounted at `/root/.ollama`, for the models. Without it, they're downloaded again after each deploy.
3. **Variables on `ollama`:** `OLLAMA_HOST=[::]:11434`, so that it answers on Railway's private network; `PORT=11434`; `OLLAMA_NO_CLOUD=1`, so that nothing is passed on to Ollama's own cloud; `OLLAMA_KEEP_ALIVE=10m`, how long a model stays in memory; `OLLAMA_CONTEXT_LENGTH=8192`; `OLLAMA_NUM_PARALLEL=1` and `OLLAMA_MAX_LOADED_MODELS=1`.
4. **Custom Start Command,** which gets the model if it isn't there yet:

   ```bash
   /bin/sh -c "ollama serve & until ollama list >/dev/null 2>&1; do sleep 1; done; ollama show llama3.2:3b >/dev/null 2>&1 || ollama pull llama3.2:3b; echo MODEL_READY; wait"
   ```

5. **Resource limits:** 6 GB of memory and 8 processors.
6. **Serverless** on: it sleeps some minutes after the last question, and the next one wakes it (the app waits: [Ollama](ai-assistant.md#ollama), When it's asleep).
7. **No public domain** for it: Ollama has no password.
8. **Variables on the canvas service:**

   | Variable | Value |
   |---|---|
   | `OLLAMA_URL` | `http://ollama.railway.internal:11434` |
   | `OLLAMA_MODEL` | `llama3.2:3b` |
   | `OLLAMA_CONTEXT` | `8192`: a small model answers questions only, and needs less memory |
   | `OLLAMA_THREADS` | The processors the `ollama` service may use: `8`. Without it, Ollama counts the whole machine's and can be many times slower |

9. **Check:** `GET /api/config` includes `"ollama":"signed-in"`. Then open a canvas, choose **Ollama** in the assistant's panel, and ask something. The first question about a busy canvas took a minute, nearly all of it reading the canvas (about 120 tokens a second).

**Set a usage limit** for the workspace too (**Usage → Set Usage Limits**). At the hard limit Railway stops everything, the app included, so leave room and set an email alert below it.

### On your own computer, for the app on Railway

**Never put Ollama itself on the internet:** it has no password, and whoever finds it can use it and delete its models. Put a proxy that checks a key in front, and give the tunnel the proxy's address. With [Caddy](https://caddyserver.com), a `Caddyfile`:

```text
:8080 {
	@key header Authorization "Bearer {$OLLAMA_API_KEY}"
	handle @key {
		reverse_proxy localhost:11434 {
			header_up Host localhost:11434
		}
	}
	handle {
		respond 401
	}
}
```

1. Make a key with `openssl rand -hex 32`, and start Caddy with it: `OLLAMA_API_KEY=<key> caddy run`. Without a key there, anyone would get in. Check that `curl -i http://localhost:8080/api/tags` and the same with `-H "Authorization: Bearer "` both answer 401.
2. Give port 8080 an `https` address with a tunnel, such as Cloudflare Tunnel or ngrok. Some tunnels give up when the first word of an answer takes more than a minute or two.
3. **Variables on the canvas service:** `OLLAMA_URL` with that address, `OLLAMA_API_KEY` with the key, and `OLLAMA_MODEL`.

**Turning it off:** remove `OLLAMA_URL`. Conversations with it stay readable, and people choose another service to go on.

## Maps

Maps are CARTO's vector basemaps of OpenStreetMap data, drawn in each browser with MapLibre GL JS and fetched with a CARTO basemaps key (see [Live data](live-data.md#basemap)). Without `CARTO_API_KEY` the maps show the app's own faint grid instead.

1. **Get two keys** at [carto.com/basemaps/apikey](https://www.carto.com/basemaps/apikey/), one for production and one for your own computer: a key restricted to `localhost` can't also list public sites.
2. **Restrict each key** in CARTO's dashboard (**Website restrictions**): production's to the app's host, `canvas-comments-production.up.railway.app` (and any custom domain, each listed exactly: `www.` is separate); the local one to `localhost` and `127.0.0.1`. Hosts are written without `https://`, path or port. Requests from any other site are refused.
3. **Set it:** add `CARTO_API_KEY` to the service's **Variables** in Railway, then deploy; locally, put the local key in `.env`.
4. **Check it:** a map widget shows streets, not a grid. `GET /api/config` returns the key as `mapKey`: it's in every request's address, so it's public by nature, and the website restriction is what protects it.

The key is free up to CARTO's monthly limits (1 million requests a month for commercial use, 5 million otherwise, counted across all your keys). If the app outgrows them, take their paid plan or change `styleUrl()` in `src/client/canvas/basemap.ts` to another MapLibre style, and `MAP_CREDIT` to its credit.

## Trains in Sweden (Oxyfi)

The **Trains in Sweden (Oxyfi)** feed needs a free Trafiklab key in `OXYFI_API_KEY`; without it the server has no source for it and the app doesn't list it (`keyedFeeds` in `GET /api/config`).

1. **Key:** sign in at [Trafiklab](https://www.trafiklab.se/), create a project, and add an API key for **Oxyfi-Realtidspositionering**.
2. **Set it:** add `OXYFI_API_KEY` to the service's **Variables** in Railway, then deploy.
3. **Check:** `curl https://canvas-comments-production.up.railway.app/api/config` lists `oxyfi.trains` in `keyedFeeds`, and `/widgets/oxyfi.trains` shows trains. Few or none run at night.
4. **If no trains show**, open `/widgets/oxyfi.trains` (the feed runs only while someone watches it), then search the service's **Deploy Logs** in Railway for `Feed Oxyfi`:
   - `Feed Oxyfi connected` and nothing after: the connection is open, but no equipped train is sending.
   - `closed the connection …; Oxyfi said "authincorrect": check OXYFI_API_KEY`: Oxyfi refused the key. Check it in Trafiklab and in Railway's Variables.
   - `closed the connection` again and again with no reason: something else may be connected with the same key.
   - `sent a position it couldn't read`: Oxyfi's message format has changed; the line shows one.

A key serves **one connection at a time**: Oxyfi closes the open one when another connects with the same key. Use a second key for your own computer, or production loses its trains while yours runs (and the two take turns reconnecting). The key is in the WebSocket's address, so the server never logs the address.

### Swedish trains' timetables (Trafikverket)

A Swedish train's route, stops and times come from Trafikverket's open API, which needs a free key in `TRAFIKVERKET_API_KEY`. Without it Oxyfi's trains still show, without their journey (`journeys` in `oxyfiTrains()`), so their summaries have no trip.

1. **Key:** register at [Trafikverket's open data](https://data.trafikverket.se/) and create a key.
2. **Set it:** add `TRAFIKVERKET_API_KEY` to the service's **Variables** in Railway, then deploy.
3. **Check:** open `/widgets/oxyfi.trains`, click a train, and its summary shows its route and next stop. Or ask for one directly: `curl 'https://canvas-comments-production.up.railway.app/api/transit/route?feed=oxyfi.trains&id=<date>_<number>'`, with a train running today.
4. **If it answers 503**, search the **Deploy Logs** for `couldn't fetch … from Trafikverket`: the error after it is Trafikverket's own message, such as `Trafikverket: Invalid authentication` for a wrong key. The key goes in the body of each request, never in a log line.

## Boston routes (MBTA)

Opening a Boston vehicle's summary shows its route, from the [MBTA V3 API](https://api-v3.mbta.com/)'s route patterns: one request per route, kept a day (`TransitRouteBook` in `src/server/feeds/transitRoutes.ts`). Without a key the API allows **20 requests a minute** per IP address, and the server spaces its requests 3 seconds apart to stay within it, so the first visitors after a restart may wait a few seconds for a route. With `MBTA_API_KEY` set (free, from the [MBTA's developer portal](https://api-v3.mbta.com/register)), the limit is 1,000 a minute. If a route never appears, search the **Deploy Logs** for `Transit routes: couldn't fetch`.

## Aircraft (adsb.lol)

Aircraft widgets poll [adsb.lol](https://www.adsb.lol)'s `/v2/point` every 15 seconds for each airport someone is watching, 240 requests an hour. adsb.lol meters `/v2/`: **500 requests a day per IP address** without a key, so a watched airport uses that up in about two hours, and the maps then stop updating until adsb.lol's daily window resets (the server waits as long as each 429's `Retry-After` says). On Railway the outgoing address may be shared with other services.

With a key in `ADSBLOL_API_KEY`, the server sends it as `x-api-key` and the requests count against the key's quota instead.

1. **Key:** get one on adsb.lol's [API keys](https://www.adsb.lol/sponsor/feeder) page: **anonymous** (one puzzle, 500 a day, valid for 30 days), **something else** (a short form, 1,000 a day), or **receiver** (by feeding the network, 7,200 a day). Larger quotas come with a [sponsor plan](https://www.adsb.lol/sponsor).
2. **Set it:** add `ADSBLOL_API_KEY` to the service's **Variables** in Railway, then deploy. Use a different key on your own computer, so testing doesn't spend production's quota.
3. **Check:** open an aircraft widget, such as `/widgets/aircraft.LHR`. If it shows no aircraft, search the **Deploy Logs** for `adsb.lol`: `asked to slow down` means the quota is spent; `HTTP 401` or `403` means adsb.lol refused the key.

An anonymous key expires after 30 days: renew it on the same page and update the variable, or adsb.lol refuses the requests until it is.

**Aircraft around a point** ("Use my location", `aircraft.at.<lat>,<lon>`) poll the same way, each from the same quota, and at most 25 run at once. When a browser can't give its location, the server looks the visitor's address up in [DB-IP](https://db-ip.com)'s free city database (`GET /api/locate`), which it downloads itself (about 130 MB, from `download.db-ip.com`) into `/data/cache` on the volume and replaces each month. The **Deploy Logs** say `IP location database 2026-12 loaded` when a new one arrives, or `IP location database download failed`, in which case the server keeps the one it has and tries again a day later. Until the first download finishes after a deploy to an empty volume, the fallback answers 404. The database stays in memory, about 130 MB of the service's memory. The cache folder isn't in the nightly backup ([Backups](#backups)): it's downloaded again.

## Backups

The volume holds the only copy of the data. There are two kinds of backup, but only the second is available on Railway's current plan:

1. **Railway volume backups** need Railway's **Pro** plan. On other plans, the volume's **Backups** tab says "Upgrade to Pro to create new backups, set up automated schedules, or enable point-in-time recovery", and can only show backups made before. On Pro: open the service's volume, then **Backups**, and turn on a schedule (daily, weekly or monthly). Railway keeps snapshots of the whole volume and can restore one in place. Nothing in the repository controls it.
2. **A nightly copy outside Railway**, the backup in use: `.github/workflows/backup.yml` runs at 03:17 UTC (or by hand from **Actions → Backup**). It downloads every data file from `GET /api/export` (uploaded pictures' files included, as `uploads/<name>`; except `cache/`, which the server downloads again by itself, and `secrets/`, people's encrypted API keys, which are kept out of copies on purpose: after a restore, people add their keys again), encrypts the bundle with `BACKUP_PASSPHRASE`, and keeps it as a workflow artifact for 90 days, the longest GitHub allows for a public repository. The repository is public, so anyone signed in to GitHub can download artifacts: the bundle is only ever stored encrypted.

With `STORAGE=postgres`, `GET /api/export` builds the same bundle from the database (`exportDatabase()` in `backup.ts`), so the workflow is unchanged; the Postgres service's own backups are a further layer. Before switching production, run `npm run migrate:postgres` against a copy of the data folder and compare a fresh export with the last nightly one.

**Setting up the nightly copy**, once:

```bash
# A random export token: into GitHub, and onto the clipboard for Railway. It's never printed.
TOKEN=$(openssl rand -hex 32); gh secret set EXPORT_TOKEN --body "$TOKEN"; printf %s "$TOKEN" | pbcopy; unset TOKEN
# In Railway: the service's Variables, add EXPORT_TOKEN and paste. Railway redeploys.

# The encryption passphrase: keep your own copy somewhere safe (a password manager).
# Without it the backups can't be opened.
gh secret set BACKUP_PASSPHRASE
```

A new variable reaches the server only with a new deployment. If Railway shows the variable change as staged, deploy it; a deploy from GitHub (merging to `main`) also picks it up. Then run **Actions → Backup → Run workflow** once to check it. Without `EXPORT_TOKEN` on the server, `/api/export` answers 404; with it, a request without the token gets 401.

**Restoring from a nightly copy:**

```bash
gh run download <run id> -n canvas-comments-2026-12-12          # from Actions → Backup
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -in canvas-comments-2026-12-12.json.gz.enc -out backup.json.gz
npm run build && node scripts/restore-backup.mjs backup.json.gz restored-data
```

`restore-backup.mjs` writes the files into the folder given; check them locally (`DATA_DIR=restored-data npm start`). To put them back in production, restore a Railway volume backup if there is one (Pro plan); otherwise copy the folder onto the volume with the service stopped, since the server holds the data in memory and would write over restored files.

## Dependency updates

Dependabot (`.github/dependabot.yml`) opens pull requests to update dependencies. CI runs on them like on any other pull request.

| What | When | Pull requests |
|---|---|---|
| The app (`package.json`) | Weekly, Monday | One for all minor and patch updates; one per major update |
| The docs site (`docs-site/package.json`) | Weekly, Monday | One for all `@docusaurus/*` packages together, since they must share a version; one for the other minor and patch updates; one per other major update |
| The website (`site/package.json`) | Weekly, Monday | One for all minor and patch updates; one per major update |
| GitHub Actions in `.github/workflows` | Monthly | One for all |

- **Cooldown:** npm updates wait 3 days after a release, so a broken or compromised version has usually been pulled by then.
- **Nothing merges automatically.** A merge to `main` deploys to Railway, and CI doesn't test the UI. Before merging, read the release notes for major updates, and check the app in a browser for anything that touches the client (React, Vite, Tailwind, three.js).
- **Security alerts** are a repository setting, not part of this file: turn on Dependabot alerts and security updates under **Settings → Code security**. Security updates are opened as soon as a fix is released, outside the weekly schedule.
- **Docs-only advisories:** most `npm audit` findings are in `docs-site` and `site`, in packages Docusaurus and Astro use to build the site or run its live preview (`npm run docs:dev`). Production serves the built docs and website as static files, so that code never runs on Railway. They still matter on developer machines and in CI, so take the Docusaurus and Astro updates when they come.
- **Security overrides:** when an advisory's fix is a major version that Docusaurus or Astro don't allow yet, `overrides` in that site's `package.json` force the fixed version. Each override is checked by building the site and comparing its output with the previous build. Remove an override once the parent packages depend on a fixed version themselves (`npm ls <package>` shows it without the override).

  | Package | Override | Where | Brought in by | Advisories |
  |---|---|---|---|---|
  | `tinypool` | `^2.1.2` | `docs-site` | `@docusaurus/core` (page rendering in worker threads) | Prototype pollution leading to code execution |
  | `websocket-driver` | `^0.8.3` | `docs-site` | webpack-dev-server → sockjs (`npm run docs:dev` only) | Denial of service, memory exhaustion |
  | `serialize-javascript` | `^7.1.3` | `docs-site` | copy-webpack-plugin, css-minimizer-webpack-plugin | Code execution, cross-site scripting, CPU exhaustion |
  | `uuid` | `^11.1.1` | `docs-site` | webpack-dev-server → sockjs (`npm run docs:dev` only) | Missing buffer bounds check |
  | `css-what` | `^8.1.0` | `docs-site`, `site` | svgo, css-select, cheerio-select | Stack overflow, CSS injection |
  | `parse5` | `^8.1.1` | `docs-site` | Docusaurus's blog plugin (off here) → cheerio | Denial of service |
  | `domutils` | `^4.1.0` | `docs-site`, `site` | css-select, cheerio (Docusaurus's blog plugin, off here), svgo | Stack overflow, CPU exhaustion |

  `tinypool` 2, `css-what` 8, `parse5` 8 and `domutils` 4 are ES modules only, loaded with `require()` by their parents; that needs Node 20.19 or later (the project pins Node 26).

  `domutils` 4 no longer has `isTag()`, which cheerio and pretty-error (html-webpack-plugin's error messages) still call. So an error in a docs page template is shown plain rather than formatted, and the blog plugin's feeds would fail: before turning the blog on, check that cheerio works with it.

  An advisory Dependabot can't fix by itself also stops deploys: its failed job on `main` counts as a failed check for Railway's Wait for CI, which then skips that commit ("Skipped - CI check suite failed"). An override closes the advisory, so the job isn't run again.

  **A commit that Railway skipped stays skipped,** also when its checks are run again and pass, as with #264. The next merge to `main` deploys both, or someone can deploy it by hand in Railway.

## Why not deploy from GitHub Actions?

An earlier version ran `railway up` from Actions. That needs a Railway project token, which requires a verified Railway account. Railway's own GitHub integration with Wait for CI gives the same guarantee without storing a token. See decision 11 in `DECISIONS.md`.
