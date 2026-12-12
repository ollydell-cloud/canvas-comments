import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clientVersion } from "./version.js";

describe("clientVersion", () => {
  let dir: string;
  beforeEach(async () => (dir = await mkdtemp(path.join(tmpdir(), "version-"))));
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("is 'dev' without a built client", async () => {
    expect(await clientVersion(dir)).toBe("dev");
  });

  it("is a short hash of index.html: the same for the same build, different for another", async () => {
    await writeFile(path.join(dir, "index.html"), '<script src="/assets/index-a1.js"></script>');
    const first = await clientVersion(dir);
    expect(first).toMatch(/^[0-9a-f]{12}$/);
    expect(await clientVersion(dir)).toBe(first);
    await writeFile(path.join(dir, "index.html"), '<script src="/assets/index-b2.js"></script>');
    expect(await clientVersion(dir)).not.toBe(first);
  });
});
