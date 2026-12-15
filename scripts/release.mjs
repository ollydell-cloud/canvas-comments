#!/usr/bin/env node
// Creates the GitHub release for a deployed commit: tags it with the next version and lists the
// PRs merged since the previous release. Run by .github/workflows/release.yml when Railway reports
// a successful production deployment; or by hand.
//
//   node scripts/release.mjs --sha <commit>   release that commit (default: HEAD)
//   node scripts/release.mjs --backfill       a release for each merged PR not yet released, in order
//   add --dry-run to print what would be created
//
// Needs git (with tags fetched) and an authenticated gh (GH_TOKEN in Actions).
import { execFileSync } from "node:child_process";
import { latestVersion, nextVersion, notesOf, titleOf } from "./releaseVersion.mjs";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const backfill = args.includes("--backfill");
const shaArg = args.includes("--sha") ? args[args.indexOf("--sha") + 1] : "HEAD";

const run = (cmd, argv) => execFileSync(cmd, argv, { encoding: "utf8" }).trim();
const git = (...argv) => run("git", argv);
const gh = (...argv) => run("gh", argv);
const repo = process.env.GITHUB_REPOSITORY ?? gh("repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner");

// Every PR merged into main, oldest first.
const merged = JSON.parse(
  gh(
    "pr",
    "list",
    "--repo",
    repo,
    "--state",
    "merged",
    "--base",
    "main",
    "--limit",
    "1000",
    "--json",
    "number,title,body,headRefName,labels,mergeCommit,mergedAt",
  ),
)
  .filter((pr) => pr.mergeCommit)
  .sort((a, b) => a.mergedAt.localeCompare(b.mergedAt));

/** Tags a dry run would have created, so a dry backfill can show every release: tag → sha. */
const planned = new Map();
const isAncestor = (a, b) => {
  try {
    execFileSync("git", ["merge-base", "--is-ancestor", a, b]);
    return true;
  } catch {
    return false;
  }
};
/** Release tags on commits that `sha` contains. */
const releasedBefore = (sha) => [
  ...git("tag", "--merged", sha, "--list", "v*").split("\n").filter(Boolean),
  ...[...planned].filter(([, at]) => isAncestor(at, sha)).map(([tag]) => tag),
];
const tagsAt = (sha) => [
  ...git("tag", "--points-at", sha, "--list", "v*").split("\n").filter(Boolean),
  ...[...planned].filter(([, at]) => at === sha).map(([tag]) => tag),
];

/**
 * This commit's production deployment as Railway recorded it on GitHub: the latest successful one
 * (`at`: when it succeeded), else the latest Railway started but never reported finished
 * (`startedAt`: when it was recorded; Railway sometimes leaves one "in_progress" though it went
 * live), else null if Railway recorded none.
 */
function deploymentOf(sha) {
  const deployments = JSON.parse(gh("api", `repos/${repo}/deployments?sha=${sha}&per_page=100`));
  let started = null;
  for (const d of deployments.filter((d) => /production/i.test(d.environment))) {
    const statuses = JSON.parse(gh("api", `repos/${repo}/deployments/${d.id}/statuses`));
    const ok = statuses.find((s) => s.state === "success");
    if (ok) return { at: ok.created_at, startedAt: null, environment: d.environment };
    // Newest first: one that failed or was replaced did go out, so it isn't "started".
    const failed = statuses.some((s) => ["failure", "error", "inactive"].includes(s.state));
    if (!failed) started ??= { at: null, startedAt: d.created_at, environment: d.environment };
  }
  return started;
}

function release(ref) {
  const sha = git("rev-parse", `${ref}^{commit}`);
  const existing = tagsAt(sha);
  if (existing.length) return console.log(`${sha.slice(0, 7)} is already released as ${existing.join(", ")}`);
  const tags = releasedBefore(sha);
  const last = latestVersion(tags);
  const previous = last ? `v${last.join(".")}` : null;
  const from = previous && (planned.get(previous) ?? previous); // a dry run's tags exist only here
  const range = new Set(
    git("rev-list", from ? `${from}..${sha}` : sha)
      .split("\n")
      .filter(Boolean),
  );
  const prs = merged.filter((pr) => range.has(pr.mergeCommit.oid));
  const version = nextVersion(last, prs);
  if (git("tag", "--list", version) || planned.has(version)) throw new Error(`${version} already exists on another commit`);
  const subject = git("log", "-1", "--format=%s", sha);
  const deployment = deploymentOf(sha);
  const title = titleOf(version, prs, subject);
  const notes = notesOf({
    version,
    previous,
    sha,
    subject,
    deployedAt: deployment?.at ?? null,
    startedAt: deployment?.startedAt ?? null,
    environment: deployment?.environment ?? "",
    prs,
    repo,
  });
  const state = deployment?.at ? "(deployed)" : deployment ? "(deployment not reported finished)" : "(no deployment)";
  console.log(`${version} ← ${sha.slice(0, 7)} ${prs.map((p) => `#${p.number}`).join(" ")} ${state}`);
  if (dryRun) {
    planned.set(version, sha);
    return console.log(`    ${title}\n` + notes.replace(/^/gm, "    "));
  }
  gh("release", "create", version, "--repo", repo, "--target", sha, "--title", title, "--notes", notes);
  // Know the new tag before the next release (in a backfill).
  git("fetch", "--quiet", "--tags", "origin");
}

if (backfill) for (const pr of merged) release(pr.mergeCommit.oid);
else release(shaArg);
