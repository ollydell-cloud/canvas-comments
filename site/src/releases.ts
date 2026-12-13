/**
 * The GitHub releases, for the changelog: fetched when the website is built, and read into what
 * people care about. scripts/release.mjs writes each release's notes: a line saying when it was
 * deployed, a "## Changes" list of the pull requests, then each pull request's summary under
 * "### <title> (#<number>)". Releases made for older pull requests have only the list.
 */
import { Marked } from "marked";

export type ReleaseSection = { title: string; pr: number | null; html: string };
export type Release = {
  version: string;
  title: string;
  /** When it was deployed (ISO), from the notes when they say, otherwise when it was published. */
  date: string;
  url: string;
  /** One per pull request: its summary when the notes have one, otherwise its line from the list. */
  sections: ReleaseSection[];
};
/** The fields of GitHub's release object that are used. */
export type GitHubRelease = {
  tag_name: string;
  name: string | null;
  body: string | null;
  html_url: string;
  published_at: string;
  draft: boolean;
  prerelease: boolean;
};

const REPO = "ollydell-cloud/canvas-comments";

// Release notes include pull requests that Dependabot wrote, so HTML in them is shown as text, and
// links keep only web and email addresses (no javascript:).
const markdown = new Marked({ gfm: true, breaks: false }).use({
  renderer: {
    html: ({ text }) => escapeHtml(text),
    link({ href, title, tokens }) {
      const text = this.parser.parseInline(tokens);
      if (!/^(https?:|mailto:)/i.test(href)) return text;
      return `<a href="${escapeHtml(href)}"${title ? ` title="${escapeHtml(title)}"` : ""}>${text}</a>`;
    },
  },
});

export function escapeHtml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

const render = (text: string) => markdown.parse(text.trim(), { async: false });

/** Reads one release's notes. */
export function parseRelease(release: GitHubRelease): Release {
  const body = (release.body ?? "").replaceAll("\r\n", "\n");
  const deployed = /^Deployed to .+ at (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) UTC\./m.exec(body);
  const version = release.tag_name;
  const title = (release.name ?? version).replace(new RegExp(`^${version.replaceAll(".", "\\.")}:\\s*`), "");

  // Each pull request's summary: from "### Title (#12)" to the next heading or the closing link.
  const sections: ReleaseSection[] = [];
  const summaries = body.split(/^### /m).slice(1);
  for (const part of summaries) {
    const [heading = "", ...rest] = part.split("\n");
    const text = rest
      .join("\n")
      .split(/^\*\*Full changes:\*\*/m)[0]!
      .split(/^## /m)[0]!;
    const pr = /\(#(\d+)\)\s*$/.exec(heading);
    sections.push({ title: heading.replace(/\s*\(#\d+\)\s*$/, "").trim(), pr: pr ? Number(pr[1]) : null, html: render(text) });
  }
  // Without summaries: the list of pull requests, "- Title (#12, minor)".
  if (sections.length === 0) {
    const changes = body.split(/^## Changes\s*$/m)[1]?.split(/^(?:## |\*\*Full changes)/m)[0] ?? "";
    for (const line of changes.split("\n")) {
      const item = /^- (.+?)(?: \(#(\d+)(?:, \w+)?\))?\s*$/.exec(line);
      if (item) sections.push({ title: item[1]!, pr: item[2] ? Number(item[2]) : null, html: "" });
    }
  }

  return {
    version,
    title,
    date: deployed ? `${deployed[1]}T${deployed[2]}:00Z` : release.published_at,
    url: release.html_url,
    sections,
  };
}

/** Orders "v1.10.0" after "v1.9.2": by each number, not as text. */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => v.replace(/^v/, "").split(".").map(Number);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}

/** A pull request's address. */
export const pullUrl = (pr: number) => `https://github.com/${REPO}/pull/${pr}`;

/**
 * Every published release, newest first; null when GitHub can't be reached or refuses (its limit
 * without a token is 60 requests an hour per address), so the page can say so instead of failing
 * the build. GITHUB_TOKEN, when set (as in CI), raises the limit.
 */
export async function fetchReleases(): Promise<Release[] | null> {
  const releases: GitHubRelease[] = [];
  const headers: Record<string, string> = { accept: "application/vnd.github+json", "user-agent": "canvas-comments-website" };
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  try {
    for (let page = 1; page <= 10; page++) {
      const response = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=100&page=${page}`, { headers, signal: AbortSignal.timeout(15_000) });
      if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
      const batch = (await response.json()) as GitHubRelease[];
      releases.push(...batch);
      if (batch.length < 100) break;
    }
  } catch (error) {
    console.warn(`[changelog] Couldn't fetch the releases, so the changelog links to GitHub instead: ${String(error)}`);
    return null;
  }
  return releases
    .filter((r) => !r.draft && !r.prerelease)
    .map(parseRelease)
    .sort((a, b) => compareVersions(b.version, a.version));
}

let cached: Promise<Release[] | null> | undefined;
/** fetchReleases(), once per build: the changelog and the landing page share the answer. */
export const releases = () => (cached ??= fetchReleases());
