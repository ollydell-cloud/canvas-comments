/**
 * Figures about the project, read from the repository when the website is built, so they're never
 * out of date. Only what the files say: nothing here needs git history, which Railway's build
 * doesn't have.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { LIMITS } from "../../src/shared/protocol";
import { DECISIONS } from "./links";

const read = (file: string) => readFileSync(join(__REPO__, file), "utf8");

/** Entries in DECISIONS.md: "### 12. …". */
export const decisions = read("DECISIONS.md").match(/^### \d+\./gm)?.length ?? 0;

/** Pages in the documentation: the Markdown files under docs-site/docs/. */
export const docsPages = readdirSync(join(__REPO__, "docs-site/docs"), { recursive: true }).filter((f) => String(f).endsWith(".md")).length;

/** How far the canvas zooms: 10% to 6400%. */
export const zoom = { min: Math.round(LIMITS.zoomMin * 100), max: Math.round(LIMITS.zoomMax * 100) };

/** Robot users one canvas can have, for demos. */
export const robots = LIMITS.robotsMax;

/**
 * A decision's title and its address on GitHub, from DECISIONS.md. Fails the build when there's
 * no such decision, so links can't go stale.
 */
export function decision(n: number): { title: string; href: string } {
  const line = read("DECISIONS.md").match(new RegExp(`^### ${n}\\. (.+)$`, "m"));
  if (!line) throw new Error(`No decision ${n} in DECISIONS.md`);
  const heading = `${n}. ${line[1]}`;
  return { title: line[1]!.replaceAll("`", ""), href: `${DECISIONS}#${githubSlug(heading)}` };
}

/** The id GitHub gives a Markdown heading: lower case, punctuation dropped, spaces as hyphens. */
export function githubSlug(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}
