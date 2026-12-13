/**
 * Figures about the project, read from the repository when the website is built, so they're never
 * out of date. Only what the files say: nothing here needs git history, which Railway's build
 * doesn't have.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { LIMITS } from "../../src/shared/protocol";

const read = (file: string) => readFileSync(join(__REPO__, file), "utf8");

/** Entries in DECISIONS.md: "### 12. …". */
export const decisions = read("DECISIONS.md").match(/^### \d+\./gm)?.length ?? 0;

/** Pages in the documentation: the Markdown files under docs-site/docs/. */
export const docsPages = readdirSync(join(__REPO__, "docs-site/docs"), { recursive: true }).filter((f) => String(f).endsWith(".md")).length;

/** How far the canvas zooms: 10% to 6400%. */
export const zoom = { min: Math.round(LIMITS.zoomMin * 100), max: Math.round(LIMITS.zoomMax * 100) };

/** Robot users one canvas can have, for demos. */
export const robots = LIMITS.robotsMax;
