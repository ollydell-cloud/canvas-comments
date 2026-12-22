import http from "node:http";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { KeyProvider } from "../shared/ai.js";
import { ApiKeyError, ApiKeyStore, cleanApiKey, cleanModel, handleApiKeys } from "./apiKeys.js";

const SECRET = "a-test-secret-that-is-long-enough-1234";
const KEY = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz-WXYZ";

let dir: string;
let file: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "apikeys-"));
  file = path.join(dir, "secrets", "api-keys.json");
});
const opened: ApiKeyStore[] = [];
function open(secret = SECRET): ApiKeyStore {
  const store = new ApiKeyStore(file, secret);
  opened.push(store);
  return store;
}
afterEach(async () => {
  await Promise.all(opened.splice(0).map((s) => s.flush()));
  await rm(dir, { recursive: true, force: true });
});

describe("ApiKeyStore", () => {
  it("refuses a short secret", () => {
    expect(() => new ApiKeyStore(file, "short")).toThrow(/at least 32/);
  });

  it("keeps a key encrypted, shows only its last four characters, and gives it back", async () => {
    const keys = open();
    await keys.load();
    const info = keys.set("github:1", "anthropic", KEY, new Date("2026-12-01T00:00:00Z"));
    expect(info).toEqual({
      provider: "anthropic",
      hint: "WXYZ",
      addedAt: "2026-12-01T00:00:00.000Z",
      checkedAt: "2026-12-01T00:00:00.000Z",
      model: "claude-haiku-5-5",
    });
    expect(keys.list("github:1")).toEqual([info]);
    expect(keys.list("github:2")).toEqual([]);
    expect(keys.get("github:1", "anthropic")).toBe(KEY);
    expect(keys.get("github:1", "openai")).toBeNull();
    expect(keys.has("github:1", "anthropic")).toBe(true);

    await keys.flush();
    const saved = await readFile(file, "utf8");
    expect(saved).not.toContain(KEY);
    expect(saved).not.toContain("abcdefghijklmnop");
    expect((await stat(file)).mode & 0o077).toBe(0);

    const again = open();
    await again.load();
    expect(again.get("github:1", "anthropic")).toBe(KEY);
  });

  it("keeps a key's chosen model, also when the key is replaced, and goes back to the default", async () => {
    const keys = open();
    await keys.load();
    expect(keys.setModel("github:1", "anthropic", "claude-sonnet-5-5")).toBeNull();
    keys.set("github:1", "anthropic", KEY);
    expect(keys.setModel("github:1", "anthropic", "claude-sonnet-5-5")?.model).toBe("claude-sonnet-5-5");
    keys.set("github:1", "anthropic", "sk-ant-another-key-1234");
    expect(keys.model("github:1", "anthropic")).toBe("claude-sonnet-5-5");
    await keys.flush();
    const again = open();
    await again.load();
    expect(again.model("github:1", "anthropic")).toBe("claude-sonnet-5-5");
    again.setModel("github:1", "anthropic", null);
    expect(again.model("github:1", "anthropic")).toBe("claude-haiku-5-5");
  });

  it("can't read keys with another secret, or moved to another account", async () => {
    const keys = open();
    await keys.load();
    keys.set("github:1", "openai", "sk-proj-1234567890");
    await keys.flush();

    const other = open("another-secret-that-is-long-enough-5678");
    await other.load();
    expect(other.get("github:1", "openai")).toBeNull();

    // A ciphertext copied onto another account's entry fails its authentication.
    const saved = JSON.parse(await readFile(file, "utf8")) as { accountId: string }[];
    await writeFile(file, JSON.stringify([{ ...saved[0], accountId: "github:2" }]));
    const moved = open();
    await moved.load();
    expect(moved.get("github:2", "openai")).toBeNull();
  });

  it("replaces and removes keys", async () => {
    const keys = open();
    await keys.load();
    keys.set("github:1", "gemini", "AIzaFirst1111");
    keys.set("github:1", "gemini", "AIzaSecond2222");
    expect(keys.list("github:1")).toHaveLength(1);
    expect(keys.get("github:1", "gemini")).toBe("AIzaSecond2222");
    expect(keys.remove("github:1", "gemini")).toBe(true);
    expect(keys.remove("github:1", "gemini")).toBe(false);
    expect(keys.list("github:1")).toEqual([]);
  });
});

describe("cleanApiKey", () => {
  it("trims a key and refuses what can't be one", () => {
    expect(cleanApiKey("openai", "  sk-abc  ")).toBe("sk-abc");
    expect(() => cleanApiKey("openai", "")).toThrow(ApiKeyError);
    expect(() => cleanApiKey("openai", 42)).toThrow(/Paste your OpenAI API key/);
    expect(() => cleanApiKey("openai", "sk abc")).toThrow(/no spaces/);
    expect(() => cleanApiKey("openai", "x".repeat(301))).toThrow(/longer/);
  });
});

describe("cleanModel", () => {
  it("takes the server's models, any OpenRouter id with a slash, or null for the default", () => {
    expect(cleanModel("openai", "gpt-6.1-terra")).toBe("gpt-6.1-terra");
    expect(cleanModel("openai", null)).toBeNull();
    expect(cleanModel("openrouter", " qwen/qwen3.8-flash ")).toBe("qwen/qwen3.8-flash");
    expect(() => cleanModel("openai", "gpt-made-up")).toThrow("This server doesn't offer gpt-made-up for OpenAI.");
    expect(() => cleanModel("openrouter", "qwen")).toThrow(ApiKeyError);
    expect(() => cleanModel("openrouter", "a/b c")).toThrow(ApiKeyError);
    expect(() => cleanModel("gemini", 3)).toThrow(ApiKeyError);
  });
});

describe("handleApiKeys", () => {
  const ORIGIN = "https://example.test";
  let server: http.Server;
  let base: string;
  let keys: ApiKeyStore | null;
  let accountId: string | null;
  let checked: [KeyProvider, string][];
  let refuse: string | null;
  let recentAdds: Map<string, number[]>;

  beforeAll(async () => {
    server = http.createServer(async (req, res) => {
      const url = new URL(req.url ?? "/", "http://x");
      const check = async (provider: KeyProvider, key: string) => (checked.push([provider, key]), refuse);
      if (!(await handleApiKeys(req, res, url, { keys, accountId, origin: ORIGIN, check, recentAdds }))) res.writeHead(418).end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
  beforeEach(async () => {
    keys = open();
    await keys.load();
    accountId = "github:1";
    checked = [];
    refuse = null;
    recentAdds = new Map();
  });

  const put = (provider: string, body: unknown, origin = ORIGIN) =>
    fetch(`${base}/api/keys/${provider}`, { method: "PUT", headers: { "content-type": "application/json", origin }, body: JSON.stringify(body) });

  it("adds a key once the provider accepts it, lists it without the key, and removes it", async () => {
    const added = await put("anthropic", { key: ` ${KEY} ` });
    expect(added.status).toBe(200);
    expect(checked).toEqual([["anthropic", KEY]]);
    const listed = await fetch(`${base}/api/keys`);
    const text = await listed.text();
    expect(text).not.toContain(KEY);
    expect(JSON.parse(text)).toEqual({ keys: [expect.objectContaining({ provider: "anthropic", hint: "WXYZ" })] });

    const removed = await fetch(`${base}/api/keys/anthropic`, { method: "DELETE", headers: { origin: ORIGIN } });
    expect(removed.status).toBe(200);
    expect(keys!.list("github:1")).toEqual([]);
  });

  it("chooses a key's model, only for a key it has", async () => {
    const patch = (provider: string, body: unknown) =>
      fetch(`${base}/api/keys/${provider}`, { method: "PATCH", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) });
    expect((await patch("openrouter", { model: "qwen/qwen3.8-flash" })).status).toBe(404);
    await put("openrouter", { key: "sk-or-v1-abcdef" });
    const chosen = await patch("openrouter", { model: "qwen/qwen3.8-flash" });
    expect(chosen.status).toBe(200);
    expect(((await chosen.json()) as { info: { model: string } }).info.model).toBe("qwen/qwen3.8-flash");
    expect(keys!.model("github:1", "openrouter")).toBe("qwen/qwen3.8-flash");
    expect((await patch("openai", { model: "gpt-6-luna" })).status).toBe(404);
    const bad = await patch("openrouter", { model: "no slash" });
    expect(bad.status).toBe(400);
    expect((await patch("openrouter", { model: null })).status).toBe(200);
    expect(keys!.model("github:1", "openrouter")).toBe("anthropic/claude-haiku-5.5");
  });

  it("keeps a key for making 3D models, which has no model to choose", async () => {
    const added = await put("tripo", { key: "tsk_abcdefgh12345678" });
    expect(added.status).toBe(200);
    expect(await added.json()).toMatchObject({ info: { provider: "tripo", hint: "5678", model: null } });
    expect(checked).toEqual([["tripo", "tsk_abcdefgh12345678"]]);
    expect(keys!.get("github:1", "tripo")).toBe("tsk_abcdefgh12345678");
    const patched = await fetch(`${base}/api/keys/tripo`, {
      method: "PATCH",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ model: "x" }),
    });
    expect(patched.status).toBe(404);
  });

  it("doesn't keep a key the provider refuses", async () => {
    refuse = "Anthropic refused that key.";
    const res = await put("anthropic", { key: KEY });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Anthropic refused that key." });
    expect(keys!.list("github:1")).toEqual([]);
  });

  it("refuses people who aren't signed in, other sites, unknown providers and a server without a secret", async () => {
    expect((await put("anthropic", { key: KEY }, "https://evil.test")).status).toBe(403);
    expect((await put("mistral", { key: KEY })).status).toBe(404);
    accountId = null;
    expect((await fetch(`${base}/api/keys`)).status).toBe(401);
    keys = null;
    expect((await fetch(`${base}/api/keys`)).status).toBe(503);
    expect(checked).toEqual([]);
    expect((await fetch(`${base}/api/other`)).status).toBe(418);
  });

  it("limits how often an account adds keys", async () => {
    for (let i = 0; i < 10; i++) expect((await put("openai", { key: `sk-${i}` })).status).toBe(200);
    expect((await put("openai", { key: "sk-11" })).status).toBe(429);
  });
});
