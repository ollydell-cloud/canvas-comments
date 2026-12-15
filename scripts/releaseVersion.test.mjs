import { describe, expect, it } from "vitest";
import { bumpOf, latestVersion, nextVersion, notesOf, parseVersion, summaryOf, titleOf } from "./releaseVersion.mjs";

const pr = (number, headRefName, labels = [], title = `PR ${number}`) => ({ number, headRefName, labels: labels.map((name) => ({ name })), title });

describe("versions", () => {
  it("reads release tags and picks the highest by number, not text", () => {
    expect(parseVersion("v1.10.0")).toEqual([1, 10, 0]);
    expect(parseVersion("1.0.0")).toBeNull();
    expect(parseVersion("v1.0")).toBeNull();
    expect(latestVersion(["v1.9.0", "v1.10.0", "v1.2.3", "nightly"])).toEqual([1, 10, 0]);
    expect(latestVersion([])).toBeNull();
  });

  it("bumps minor for features, patch for fixes, chores and Dependabot, major for breaking", () => {
    expect(bumpOf(pr(1, "feature/x"))).toBe("minor");
    expect(bumpOf(pr(1, "feat/x"))).toBe("minor");
    expect(bumpOf(pr(1, "fix/x"))).toBe("patch");
    expect(bumpOf(pr(1, "chore/node-26"))).toBe("patch");
    expect(bumpOf(pr(1, "dependabot/npm_and_yarn/x", ["dependencies"]))).toBe("patch");
    expect(bumpOf(pr(1, "fix/x", ["enhancement"]))).toBe("minor");
    expect(bumpOf(pr(1, "feature/x", ["breaking"]))).toBe("major");
  });

  it("starts at v1.0.0 and takes the largest bump among the PRs in a release", () => {
    expect(nextVersion(null, [pr(1, "fix/x")])).toBe("v1.0.0");
    expect(nextVersion([1, 4, 2], [pr(2, "fix/x")])).toBe("v1.4.3");
    expect(nextVersion([1, 4, 2], [pr(2, "fix/x"), pr(3, "feature/y")])).toBe("v1.5.0");
    expect(nextVersion([1, 4, 2], [pr(2, "feature/y", ["breaking"])])).toBe("v2.0.0");
    expect(nextVersion([1, 4, 2], [])).toBe("v1.4.3"); // a direct push
  });
});

describe("summaryOf", () => {
  it("takes the Summary section of a PR description, up to the next heading, without the Claude Code line", () => {
    const body = "## Summary\n\n- Adds A\n- Fixes B\n\n## Checks\n\nAll pass.\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)\n";
    expect(summaryOf(body)).toBe("- Adds A\n- Fixes B");
    expect(summaryOf("## Summary\nOnly this.\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)")).toBe("Only this.");
    expect(summaryOf("Bumps x from 1 to 2.")).toBeNull();
    expect(summaryOf(null)).toBeNull();
  });
});

describe("titles and notes", () => {
  it("names the release after its first PR, counting the rest", () => {
    expect(titleOf("v1.2.0", [pr(7, "feature/a", [], "Add A")], "x")).toBe("v1.2.0: Add A");
    expect(titleOf("v1.2.0", [pr(7, "feature/a", [], "Add A"), pr(8, "fix/b")], "x")).toBe("v1.2.0: Add A (and 1 more)");
    expect(titleOf("v1.2.1", [], "Fix typo")).toBe("v1.2.1: Fix typo");
  });

  it("says where and when it was deployed, the commit Railway shows, the PRs, and the comparison", () => {
    const notes = notesOf({
      version: "v1.2.0",
      previous: "v1.1.0",
      sha: "cd9098cff32db003195f576aee45dd719a087aa5",
      subject: "Tell open pages",
      deployedAt: "2026-12-12T17:14:05Z",
      environment: "app / production",
      prs: [
        {
          ...pr(25, "feature/update-notice", [], "Tell open pages when a new version is deployed"),
          body: "## Summary\n\n- The notice, thanks to @someone\n\n## Checks\nok",
        },
      ],
      repo: "o/r",
    });
    expect(notes).toContain("Deployed to Railway (app / production) at 2026-12-12 17:14 UTC.");
    expect(notes).toContain("commit `cd9098c`");
    expect(notes).toContain("- Tell open pages when a new version is deployed (#25, minor)");
    expect(notes).toContain("https://github.com/o/r/compare/v1.1.0...v1.2.0");
    expect(notes).toContain("### Tell open pages when a new version is deployed (#25)\n\n- The notice, thanks to @\u200bsomeone");
    expect(notes).not.toMatch(/@[a-z]/);
  });
});

describe("notes without a deployment", () => {
  it("says so, without calling the commit a Railway deployment", () => {
    const notes = notesOf({
      version: "v1.0.4",
      previous: "v1.0.3",
      sha: "e353b66aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      subject: "Bump x",
      deployedAt: null,
      environment: "",
      prs: [],
      repo: "o/r",
    });
    expect(notes).toContain("Railway didn't record a deployment of this commit");
    expect(notes).toContain("Its commit is `e353b66`");
    expect(notes).not.toContain("this is the deployment");
  });
});

describe("notes for a deployment Railway didn't report finished", () => {
  it("says when it started, not that there was none", () => {
    const notes = notesOf({
      version: "v1.46.0",
      previous: "v1.45.0",
      sha: "e5584c2aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      subject: "Map trails",
      deployedAt: null,
      startedAt: "2026-12-15T18:18:05Z",
      environment: "zooming-fulfillment / production",
      prs: [],
      repo: "o/r",
    });
    expect(notes).toContain("Railway (zooming-fulfillment / production) started deploying this commit at 2026-12-15 18:18 UTC but didn't report it finished");
    expect(notes).not.toContain("didn't record");
    expect(notes).toContain("Its commit is `e5584c2`");
  });
});
