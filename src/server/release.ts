import type { Release } from "../shared/protocol.js";

/**
 * Which release this server is: the GitHub release tag (v1.2.3) on the commit Railway deployed.
 * The release is created after the deploy succeeds (.github/workflows/release.yml), so the build
 * can't contain it: the server asks GitHub's public API for the repository's tags, and until its
 * commit has one, asks again every minute, for up to an hour. Without Railway's commit variables
 * (local development) there's no release.
 */


/** Where to look: from Railway's variables for GitHub deploys. */
export interface Source {
  owner: string;
  repo: string;
  sha: string;
}

/** Railway's git variables, or null when they aren't set. */
export function sourceFromEnv(env: NodeJS.ProcessEnv): Source | null {
  const owner = env.RAILWAY_GIT_REPO_OWNER;
  const repo = env.RAILWAY_GIT_REPO_NAME;
  const sha = env.RAILWAY_GIT_COMMIT_SHA;
  return owner && repo && sha && /^[0-9a-f]{40}$/i.test(sha) ? { owner, repo, sha } : null;
}

/** The release tag on `sha` among GitHub's tags list (`GET /repos/{owner}/{repo}/tags`), the highest if several. */
export function tagFor(tags: unknown, sha: string): string | null {
  if (!Array.isArray(tags)) return null;
  const names = tags
    .filter((t): t is { name: string; commit: { sha: string } } => typeof t?.name === "string" && t?.commit?.sha === sha)
    .map((t) => t.name)
    .filter((name) => /^v\d+\.\d+\.\d+$/.test(name));
  const num = (name: string) => name.slice(1).split(".").map(Number);
  names.sort((a, b) => {
    const [x, y] = [num(a), num(b)];
    return y[0]! - x[0]! || y[1]! - x[1]! || y[2]! - x[2]!;
  });
  return names[0] ?? null;
}

const RETRY_MS = 60_000;
const GIVE_UP_MS = 60 * 60_000;

/**
 * Looks up this server's release, calling `onFound` once it's known. Never throws: if GitHub is
 * unreachable, it tries again later. Returns the release as known now.
 */
export function watchRelease(source: Source | null, onFound: (release: Release) => void, fetchImpl: typeof fetch = fetch): Release {
  const release: Release = { version: null, url: null, commit: source ? source.sha.slice(0, 7) : null };
  if (!source) return release;
  const started = Date.now();
  const look = async () => {
    try {
      const res = await fetchImpl(`https://api.github.com/repos/${source.owner}/${source.repo}/tags?per_page=100`, {
        headers: { accept: "application/vnd.github+json", "user-agent": "canvas-comments" },
      });
      const version = res.ok ? tagFor(await res.json(), source.sha) : null;
      if (version) {
        release.version = version;
        release.url = `https://github.com/${source.owner}/${source.repo}/releases/tag/${version}`;
        onFound(release);
        return;
      }
    } catch {
      // GitHub unreachable: try again below.
    }
    if (Date.now() - started < GIVE_UP_MS) setTimeout(look, RETRY_MS).unref();
  };
  void look();
  return release;
}
