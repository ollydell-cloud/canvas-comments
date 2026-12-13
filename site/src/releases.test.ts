import { describe, expect, it } from "vitest";
import { type GitHubRelease, compareVersions, parseRelease } from "./releases";

const release = (tag: string, name: string, body: string): GitHubRelease => ({
  tag_name: tag,
  name,
  body,
  html_url: `https://github.com/x/y/releases/tag/${tag}`,
  published_at: "2026-12-12T17:21:38Z",
  draft: false,
  prerelease: false,
});

describe("parseRelease", () => {
  it("reads each pull request's summary, and the deploy time", () => {
    const parsed = parseRelease(
      release(
        "v1.29.0",
        "v1.29.0: Optional sign-in with Google or GitHub",
        [
          "Deployed to Railway (zooming-fulfillment / production) at 2026-12-13 19:01 UTC.",
          "",
          "In Railway, this is the deployment of commit `32616d2` (“Optional sign-in”).",
          "",
          "## Changes",
          "",
          "- Optional sign-in with Google or GitHub (#45, minor)",
          "- Bump vite (#44, patch)",
          "",
          "### Optional sign-in with Google or GitHub (#45)",
          "",
          "- **Sign in, or just type a name:** the name screen offers **Continue with Google**.",
          "",
          "### Bump vite (#44)",
          "",
          "Bumps vite from 8.4.1 to 8.4.2.",
          "",
          "**Full changes:** https://github.com/x/y/compare/v1.28.0...v1.29.0",
        ].join("\n"),
      ),
    );
    expect(parsed.version).toBe("v1.29.0");
    expect(parsed.title).toBe("Optional sign-in with Google or GitHub");
    expect(parsed.date).toBe("2026-12-13T19:01:00Z");
    expect(parsed.sections.map((s) => [s.title, s.pr])).toEqual([
      ["Optional sign-in with Google or GitHub", 45],
      ["Bump vite", 44],
    ]);
    expect(parsed.sections[0]!.html).toContain("<strong>Continue with Google</strong>");
    expect(parsed.sections[1]!.html).not.toContain("Full changes");
  });

  it("falls back to the list of pull requests for releases without summaries", () => {
    const parsed = parseRelease(
      release(
        "v1.0.0",
        "v1.0.0: Resolve all open threads in one batch",
        "Deployed to Railway (x / production) at 2026-12-11 12:27 UTC.\n\n## Changes\n\n- Resolve all open threads in one batch (#1, minor)\n",
      ),
    );
    expect(parsed.date).toBe("2026-12-11T12:27:00Z");
    expect(parsed.sections).toEqual([{ title: "Resolve all open threads in one batch", pr: 1, html: "" }]);
  });

  it("uses the publish date when the notes don't say when it deployed", () => {
    expect(parseRelease(release("v2.0.0", "v2.0.0", "")).date).toBe("2026-12-12T17:21:38Z");
  });

  it("shows HTML in the notes as text", () => {
    const parsed = parseRelease(release("v1.0.1", "v1.0.1: x", "### Bump x (#2)\n\n<img src=x onerror=alert(1)> and <script>alert(1)</script>\n"));
    expect(parsed.sections[0]!.html).not.toContain("<img");
    expect(parsed.sections[0]!.html).not.toContain("<script");
    expect(parsed.sections[0]!.html).toContain("&lt;script&gt;");
  });

  it("keeps web links and drops others, keeping their text", () => {
    const parsed = parseRelease(release("v1.0.1", "v1.0.1: x", "### Bump x (#2)\n\n[notes](https://example.com/a?b=1&c=2) and [click](javascript:alert(1))\n"));
    expect(parsed.sections[0]!.html).toContain('<a href="https://example.com/a?b=1&amp;c=2">notes</a>');
    expect(parsed.sections[0]!.html).not.toContain("javascript");
    expect(parsed.sections[0]!.html).toContain("click");
  });
});

describe("compareVersions", () => {
  it("compares each number, not the text", () => {
    expect(["v1.9.2", "v1.10.0", "v1.0.4", "v1.0.10", "v2.0.0"].sort(compareVersions)).toEqual(["v1.0.4", "v1.0.10", "v1.9.2", "v1.10.0", "v2.0.0"]);
  });
});
