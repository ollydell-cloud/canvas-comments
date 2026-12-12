import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * The client's version: a short hash of its built index.html, which names every hashed asset, so
 * it changes exactly when the client does. "dev" when there's no build (npm run dev, where Vite
 * serves the client). Sent on every connection; a page that sees a different one from its first
 * offers to reload (UpdateNotice).
 */
export async function clientVersion(clientDir: string): Promise<string> {
  try {
    const html = await readFile(path.join(clientDir, "index.html"));
    return createHash("sha256").update(html).digest("hex").slice(0, 12);
  } catch {
    return "dev";
  }
}
