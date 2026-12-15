// Pure helpers for scripts/release.mjs: which version comes next, and the release's notes.

/** "v1.2.3" → [1, 2, 3]; null if it isn't a release tag. */
export function parseVersion(tag) {
  const m = /^v(\d+)\.(\d+)\.(\d+)$/.exec(tag);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** The highest release tag, or null. */
export function latestVersion(tags) {
  const versions = tags.map(parseVersion).filter(Boolean);
  versions.sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2]);
  return versions[0] ?? null;
}

/**
 * What a merged PR changes: "major" with a `breaking` label, "minor" from a feature branch
 * (feature/ or feat/) or an `enhancement` label, otherwise "patch" (fixes, chores, Dependabot).
 */
export function bumpOf(pr) {
  const labels = (pr.labels ?? []).map((l) => (typeof l === "string" ? l : l.name));
  if (labels.includes("breaking")) return "major";
  if (/^feat(ure)?\//.test(pr.headRefName ?? "") || labels.includes("enhancement")) return "minor";
  return "patch";
}

/** The next version after `last` ([major, minor, patch] or null) for these PRs. The first release is v1.0.0. */
export function nextVersion(last, prs) {
  if (!last) return "v1.0.0";
  const bumps = prs.map(bumpOf);
  const [major, minor, patch] = last;
  if (bumps.includes("major")) return `v${major + 1}.0.0`;
  if (bumps.includes("minor")) return `v${major}.${minor + 1}.0`;
  return `v${major}.${minor}.${patch + 1}`;
}

/**
 * A PR description's "## Summary" section (up to the next "## " heading), without its heading and
 * the "Generated with" line; null if there's none. It becomes the PR's part of the release notes.
 */
export function summaryOf(body) {
  const m = /^##\s+Summary\s*$([\s\S]*?)(?=^##\s|$(?![\s\S]))/m.exec(body ?? "");
  const text = m?.[1]
    .split("\n")
    .filter((line) => !/Generated with \[Claude Code\]/.test(line))
    .join("\n")
    .trim();
  return text || null;
}

/** The release's title: its version and what's in it. */
export function titleOf(version, prs, subject) {
  if (prs.length === 0) return `${version}: ${subject}`;
  return `${version}: ${prs[0].title}${prs.length > 1 ? ` (and ${prs.length - 1} more)` : ""}`;
}

/**
 * The release's notes: where and when it was deployed, its commit (what Railway shows for the
 * deployment), the PRs it contains, and a link to compare with the previous release. No @mentions.
 * `deployedAt`: when Railway reported the deployment successful; else `startedAt`: when Railway
 * recorded one it never reported finished; neither: Railway recorded none.
 */
export function notesOf({ version, previous, sha, subject, deployedAt, startedAt = null, environment, prs, repo }) {
  const short = sha.slice(0, 7);
  const minute = (at) => `${at.replace("T", " ").slice(0, 16)} UTC`;
  const lines = [];
  lines.push(
    deployedAt
      ? `Deployed to Railway (${environment}) at ${minute(deployedAt)}.`
      : startedAt
        ? `Railway (${environment}) started deploying this commit at ${minute(startedAt)} but didn't report it finished, so this release was made by hand.`
        : "Railway didn't record a deployment of this commit: it went out with a later one, or hasn't been deployed yet.",
  );
  lines.push("");
  lines.push(deployedAt ? `In Railway, this is the deployment of commit \`${short}\` (“${subject}”).` : `Its commit is \`${short}\` (“${subject}”).`);
  lines.push("");
  lines.push("## Changes");
  lines.push("");
  if (prs.length === 0) lines.push(`- ${subject} (\`${short}\`)`);
  for (const pr of prs) lines.push(`- ${pr.title} (#${pr.number}, ${bumpOf(pr)})`);
  // Each PR's own summary, from its description.
  for (const pr of prs) {
    const summary = summaryOf(pr.body);
    if (!summary) continue;
    lines.push("");
    lines.push(`### ${pr.title} (#${pr.number})`);
    lines.push("");
    lines.push(summary.replace(/(^|[\s(])@(?=[A-Za-z0-9])/g, "$1@\u200b")); // no notifications from quoted @names
  }
  if (previous) {
    lines.push("");
    lines.push(`**Full changes:** https://github.com/${repo}/compare/${previous}...${version}`);
  }
  return lines.join("\n") + "\n";
}
