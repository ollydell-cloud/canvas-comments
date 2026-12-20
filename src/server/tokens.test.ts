import http from "node:http";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MAX_TOKENS_PER_ACCOUNT, TOKEN_PREFIX, TOKEN_TTL_MS, TokenStore, bearerToken, cleanTokenName, cleanTokenScope, handleTokens } from "./tokens.js";

let dir: string;
let file: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "tokens-"));
  file = path.join(dir, "tokens.json");
});
const opened: TokenStore[] = [];
/** A store on the test's file, flushed before the folder is removed. */
function open(): TokenStore {
  const store = new TokenStore(file);
  opened.push(store);
  return store;
}
afterEach(async () => {
  await Promise.all(opened.splice(0).map((s) => s.flush()));
  await rm(dir, { recursive: true, force: true });
});

const NOW = Date.parse("2026-06-01T00:00:00.000Z");

describe("TokenStore", () => {
  it("makes a token that verifies to its account, and keeps only its hash", async () => {
    const tokens = open();
    const { token, info } = tokens.create("github:1", "  Claude   Code ", NOW);
    expect(token.startsWith(TOKEN_PREFIX)).toBe(true);
    expect(token.length).toBeGreaterThan(40);
    expect(info).toMatchObject({ name: "Claude Code", hint: token.slice(-4), lastUsedAt: null, expiresAt: new Date(NOW + TOKEN_TTL_MS).toISOString() });
    expect(tokens.verify(token, NOW)).toBe("github:1");
    expect(tokens.verify(token + "x", NOW)).toBeNull();
    expect(tokens.verify("nope", NOW)).toBeNull();

    await tokens.flush();
    const saved = await readFile(file, "utf8");
    expect(saved).not.toContain(token);
    expect(JSON.parse(saved)[0]).toMatchObject({ accountId: "github:1", hash: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect((await stat(file)).mode & 0o077).toBe(0);
  });

  it("notes when a token was last used, and never shows its hash or account", () => {
    const tokens = open();
    const { token } = tokens.create("github:1", "a", NOW);
    tokens.verify(token, NOW + 1000);
    const [listed] = tokens.list("github:1", NOW + 2000);
    expect(listed!.lastUsedAt).toBe(new Date(NOW + 1000).toISOString());
    expect(Object.keys(listed!).sort()).toEqual(["createdAt", "expiresAt", "hint", "id", "lastUsedAt", "name", "scope"]);
  });

  it("makes a token that comments, unless it's asked to edit too, and says which", () => {
    const tokens = open();
    const commenting = tokens.create("github:1", "a", NOW);
    const editing = tokens.create("github:1", "b", NOW, "edit");
    expect(commenting.info.scope).toBe("comment");
    expect(editing.info.scope).toBe("edit");
    expect(tokens.check(commenting.token, NOW)).toEqual({ accountId: "github:1", scope: "comment" });
    expect(tokens.check(editing.token, NOW)).toEqual({ accountId: "github:1", scope: "edit" });
    expect(tokens.check("nope", NOW)).toBeNull();
    expect(() => tokens.create("github:1", "c", NOW, "admin")).toThrow(/comment/);
    expect(cleanTokenScope(undefined)).toBe("comment");
  });

  it("keeps a token's scope across a restart, and gives tokens from before scopes `comment`", async () => {
    const tokens = open();
    const { token } = tokens.create("github:1", "a", NOW, "edit");
    await tokens.flush();
    const saved = JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>[];
    expect(saved[0]!.scope).toBe("edit");
    const reloaded = open();
    await reloaded.load(NOW);
    expect(reloaded.check(token, NOW)?.scope).toBe("edit");

    await reloaded.flush(); // checking it noted its use: let that save land first
    const { scope: _scope, ...old } = saved[0]!;
    await writeFile(file, JSON.stringify([old]));
    const older = open();
    await older.load(NOW);
    expect(older.check(token, NOW)?.scope).toBe("comment");
  });

  it("lists only the account's own tokens, newest first", () => {
    const tokens = open();
    tokens.create("github:1", "first", NOW);
    tokens.create("github:1", "second", NOW + 1);
    tokens.create("google:2", "theirs", NOW);
    expect(tokens.list("github:1", NOW).map((t) => t.name)).toEqual(["second", "first"]);
  });

  it("revokes only the owner's token", () => {
    const tokens = open();
    const { token, info } = tokens.create("github:1", "a", NOW);
    expect(tokens.revoke("google:2", info.id)).toBe(false);
    expect(tokens.verify(token, NOW)).toBe("github:1");
    expect(tokens.revoke("github:1", info.id)).toBe(true);
    expect(tokens.verify(token, NOW)).toBeNull();
    expect(tokens.list("github:1", NOW)).toEqual([]);
  });

  it("stops accepting a token once it expires, and drops it on load", async () => {
    const tokens = open();
    const { token } = tokens.create("github:1", "a", NOW);
    expect(tokens.verify(token, NOW + TOKEN_TTL_MS - 1)).toBe("github:1");
    expect(tokens.verify(token, NOW + TOKEN_TTL_MS)).toBeNull();
    await tokens.flush();
    const reloaded = open();
    await reloaded.load(NOW + TOKEN_TTL_MS);
    expect(reloaded.list("github:1", NOW)).toEqual([]);
  });

  it("keeps tokens across a restart", async () => {
    const tokens = open();
    const { token } = tokens.create("github:1", "a", NOW);
    await tokens.flush();
    const reloaded = open();
    await reloaded.load(NOW);
    expect(reloaded.verify(token, NOW)).toBe("github:1");
  });

  it("limits how many tokens an account can have", () => {
    const tokens = open();
    for (let i = 0; i < MAX_TOKENS_PER_ACCOUNT; i++) tokens.create("github:1", `t${i}`, NOW);
    expect(() => tokens.create("github:1", "one more", NOW)).toThrow(/at most/);
    expect(() => tokens.create("google:2", "another account", NOW)).not.toThrow();
  });
});

describe("cleanTokenName", () => {
  it("needs a short, non-empty name", () => {
    expect(cleanTokenName(" Cursor\n")).toBe("Cursor");
    expect(() => cleanTokenName("   ")).toThrow();
    expect(() => cleanTokenName(42)).toThrow();
    expect(() => cleanTokenName("x".repeat(61))).toThrow();
  });
});

describe("bearerToken", () => {
  it("reads a bearer token, and tells a missing header from another kind", () => {
    expect(bearerToken(undefined)).toBeUndefined();
    expect(bearerToken("Bearer ccp_abc")).toBe("ccp_abc");
    expect(bearerToken("bearer  ccp_abc ")).toBe("ccp_abc");
    expect(bearerToken("Basic abc")).toBe("");
    expect(bearerToken("Bearer a b")).toBe("");
  });
});

describe("handleTokens", () => {
  const ORIGIN = "https://example.test";
  let server: http.Server;
  let base: string;
  let tokens: TokenStore;
  let accountId: string | null = "github:1";

  beforeAll(async () => {
    server = http.createServer(async (req, res) => {
      const url = new URL(req.url ?? "/", "http://x");
      if (!(await handleTokens(req, res, url, { tokens, accountId, origin: ORIGIN }))) res.writeHead(418).end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
  beforeEach(() => {
    tokens = open();
    accountId = "github:1";
  });

  const post = (body: unknown, headers: Record<string, string> = {}) =>
    fetch(`${base}/api/tokens`, { method: "POST", headers: { origin: ORIGIN, "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

  it("makes, lists and revokes the signed-in person's tokens", async () => {
    const made = await post({ name: "Claude Code" });
    expect(made.status).toBe(201);
    const { token, info } = (await made.json()) as { token: string; info: { id: string } };
    expect(tokens.verify(token)).toBe("github:1");

    const listed = (await (await fetch(`${base}/api/tokens`)).json()) as { tokens: { id: string; name: string }[] };
    expect(listed.tokens.map((t) => t.name)).toEqual(["Claude Code"]);
    expect(JSON.stringify(listed)).not.toContain(token);
    expect(tokens.check(token)?.scope).toBe("comment");

    expect((await fetch(`${base}/api/tokens/${info.id}`, { method: "DELETE", headers: { origin: ORIGIN } })).status).toBe(200);
    expect(tokens.verify(token)).toBeNull();
    expect((await fetch(`${base}/api/tokens/${info.id}`, { method: "DELETE", headers: { origin: ORIGIN } })).status).toBe(404);
  });

  it("needs a signed-in person", async () => {
    accountId = null;
    expect((await fetch(`${base}/api/tokens`)).status).toBe(401);
    expect((await post({ name: "x" })).status).toBe(401);
  });

  it("refuses changes from another site, or not sent as JSON", async () => {
    expect((await post({ name: "x" }, { origin: "https://evil.example" })).status).toBe(403);
    const form = await fetch(`${base}/api/tokens`, { method: "POST", headers: { origin: ORIGIN, "content-type": "text/plain" }, body: '{"name":"x"}' });
    expect(form.status).toBe(415);
    expect(tokens.list("github:1")).toEqual([]);
  });

  it("makes a token that can edit when asked, and refuses an unknown scope", async () => {
    const made = (await (await post({ name: "Editor", scope: "edit" })).json()) as { token: string; info: { scope: string } };
    expect(made.info.scope).toBe("edit");
    expect(tokens.check(made.token)?.scope).toBe("edit");
    const bad = await post({ name: "x", scope: "everything" });
    expect(bad.status).toBe(400);
  });

  it("says what's wrong with a name", async () => {
    const res = await post({ name: "  " });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toContain("name");
  });

  it("leaves other paths alone", async () => {
    expect((await fetch(`${base}/api/tokensx`)).status).toBe(418);
    expect((await fetch(`${base}/api/threads`)).status).toBe(418);
  });
});
