import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { exportAuthorized, exportData, restoreData, restorePath } from "./backup.js";

const TOKEN = "t".repeat(40);
const dirs: string[] = [];
const temp = async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "backup-test-"));
  dirs.push(dir);
  return dir;
};
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

describe("exportAuthorized", () => {
  it("accepts the token as a bearer token", () => {
    expect(exportAuthorized(`Bearer ${TOKEN}`, TOKEN)).toBe(true);
  });
  it("refuses a wrong, missing or differently sent token", () => {
    expect(exportAuthorized(`Bearer ${TOKEN}x`, TOKEN)).toBe(false);
    expect(exportAuthorized(undefined, TOKEN)).toBe(false);
    expect(exportAuthorized(TOKEN, TOKEN)).toBe(false);
  });
  it("is off without a long enough token on the server", () => {
    expect(exportAuthorized("Bearer ", undefined)).toBe(false);
    expect(exportAuthorized("Bearer ", "")).toBe(false);
    expect(exportAuthorized("Bearer short", "short")).toBe(false);
  });
});

describe("exportData and restoreData", () => {
  it("round-trips text and binary files, and skips temporary ones, the cache and secrets", async () => {
    const from = await temp();
    await mkdir(path.join(from, "threads"));
    await mkdir(path.join(from, "thumbnails"));
    await writeFile(path.join(from, "threads", "a.json"), '{"id":"a"}');
    await writeFile(path.join(from, "threads", "b.json.tmp"), "half");
    await writeFile(path.join(from, "history.jsonl"), "{}\n{}\n");
    await writeFile(path.join(from, "thumbnails", "c.webp"), Buffer.from([0, 255, 1, 128]));
    // The cache folder (the IP location database) is downloaded again, so it isn't backed up.
    await mkdir(path.join(from, "cache"));
    await writeFile(path.join(from, "cache", "dbip-city-lite-2026-12.mmdb"), Buffer.from([1, 2, 3]));
    // Nor are secrets (people's API keys), even encrypted.
    await mkdir(path.join(from, "secrets"));
    await writeFile(path.join(from, "secrets", "api-keys.json"), "[]");

    const backup = await exportData(from, new Date("2026-12-12T00:00:00Z"));
    expect(backup.exportedAt).toBe("2026-12-12T00:00:00.000Z");
    expect(backup.files.map((f) => [f.path, f.encoding])).toEqual([
      ["history.jsonl", "utf8"],
      ["threads/a.json", "utf8"],
      ["thumbnails/c.webp", "base64"],
    ]);

    const to = await temp();
    expect(await restoreData(JSON.parse(JSON.stringify(backup)), to)).toBe(3);
    expect(await readFile(path.join(to, "threads", "a.json"), "utf8")).toBe('{"id":"a"}');
    expect([...(await readFile(path.join(to, "thumbnails", "c.webp")))]).toEqual([0, 255, 1, 128]);
  });

  it("exports nothing from a missing folder", async () => {
    expect((await exportData(path.join(await temp(), "none"))).files).toEqual([]);
  });

  it("refuses files outside the data folder, and other formats", async () => {
    const root = await temp();
    expect(() => restorePath(root, "../evil.json")).toThrow();
    expect(() => restorePath(root, "threads/../../evil.json")).toThrow();
    expect(() => restorePath(root, "/etc/passwd")).toThrow();
    expect(restorePath(root, "threads/a.json")).toBe(path.join(root, "threads", "a.json"));
    await expect(restoreData({ format: "other" } as never, root)).rejects.toThrow("Not a Canvas Comments backup");
  });
});
