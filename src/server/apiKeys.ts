import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { AI_PROVIDER_INFO, API_KEY_MAX, type AiProvider, type ApiKeyInfo, isAiProvider } from "../shared/ai.js";

/**
 * People's own API keys for AI services ("bring your own key"): a signed-in person adds one on the
 * dashboard (**API keys**), and the AI assistant on a canvas answers their questions with it.
 *
 * Keys are encrypted with AES-256-GCM under a key derived from `KEYS_SECRET`, each bound to its
 * account and provider (the additional authenticated data), and kept in `<DATA_DIR>/secrets/api-keys.json`.
 * The `secrets` folder is left out of `GET /api/export` (backup.ts), so backups never hold them, even
 * encrypted. A key never goes back to the browser: only its last four characters. Without
 * `KEYS_SECRET` (at least 32 characters) there's no store and the dashboard offers none.
 * See DECISIONS.md (119).
 */

/** The shortest `KEYS_SECRET` accepted: anything shorter is treated as not set. */
export const MIN_SECRET_LENGTH = 32;
/** How often one account may add or replace a key: each is checked with the provider. */
const ADDS_PER_HOUR = 10;

interface StoredKey {
  accountId: string;
  provider: AiProvider;
  hint: string;
  /** AES-256-GCM: the nonce, the tag and the encrypted key, base64. */
  iv: string;
  tag: string;
  data: string;
  addedAt: string;
  checkedAt: string;
}

export class ApiKeyError extends Error {}

const isStored = (k: unknown): k is StoredKey => {
  const s = k as StoredKey;
  return (
    typeof s === "object" &&
    s !== null &&
    isAiProvider(s.provider) &&
    [s.accountId, s.hint, s.iv, s.tag, s.data, s.addedAt, s.checkedAt].every((v) => typeof v === "string")
  );
};

const info = ({ provider, hint, addedAt, checkedAt }: StoredKey): ApiKeyInfo => ({ provider, hint, addedAt, checkedAt });
/** Binds a ciphertext to its account and provider: one can't be moved to another account. */
const aadOf = (accountId: string, provider: AiProvider) => Buffer.from(`${accountId}\n${provider}`, "utf8");

/**
 * A key as typed, cleaned: surrounding spaces gone; refused if it's empty, too long, or has spaces
 * or other characters no key has.
 */
export function cleanApiKey(provider: AiProvider, value: unknown): string {
  const name = AI_PROVIDER_INFO[provider].company;
  if (typeof value !== "string" || !value.trim()) throw new ApiKeyError(`Paste your ${name} API key.`);
  const key = value.trim();
  if (key.length > API_KEY_MAX) throw new ApiKeyError(`That's longer than any ${name} API key.`);
  if (!/^[\x21-\x7e]+$/.test(key)) throw new ApiKeyError(`That isn't a ${name} API key: keys have no spaces.`);
  return key;
}

/** Encrypted API keys, in memory and in one JSON file, by account and provider. */
export class ApiKeyStore {
  private keys = new Map<string, StoredKey>();
  private writing: Promise<void> = Promise.resolve();
  private readonly cipherKey: Buffer;

  constructor(
    private readonly file: string,
    secret: string,
  ) {
    if (secret.length < MIN_SECRET_LENGTH) throw new Error(`KEYS_SECRET must be at least ${MIN_SECRET_LENGTH} characters.`);
    this.cipherKey = Buffer.from(hkdfSync("sha256", secret, "canvas-comments", "api-keys v1", 32));
  }

  private static id = (accountId: string, provider: AiProvider) => `${accountId}\n${provider}`;

  async load(): Promise<void> {
    await mkdir(path.dirname(this.file), { recursive: true });
    try {
      const data = JSON.parse(await readFile(this.file, "utf8")) as unknown;
      if (Array.isArray(data)) for (const k of data) if (isStored(k)) this.keys.set(ApiKeyStore.id(k.accountId, k.provider), k);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") console.warn(`Skipping unreadable ${this.file}:`, err);
    }
  }

  /** What an account has: one entry per provider it has a key for. */
  list(accountId: string): ApiKeyInfo[] {
    return [...this.keys.values()].filter((k) => k.accountId === accountId).map(info);
  }

  has(accountId: string, provider: AiProvider): boolean {
    return this.keys.has(ApiKeyStore.id(accountId, provider));
  }

  /** Adds or replaces an account's key for a provider (checked with the provider first, by the caller). */
  set(accountId: string, provider: AiProvider, key: string, now = new Date()): ApiKeyInfo {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.cipherKey, iv);
    cipher.setAAD(aadOf(accountId, provider));
    const data = Buffer.concat([cipher.update(key, "utf8"), cipher.final()]);
    const at = now.toISOString();
    const stored: StoredKey = {
      accountId,
      provider,
      hint: key.slice(-4),
      iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
      data: data.toString("base64"),
      addedAt: at,
      checkedAt: at,
    };
    this.keys.set(ApiKeyStore.id(accountId, provider), stored);
    this.save();
    return info(stored);
  }

  /** An account's key for a provider, decrypted to use it; null if it has none, or it can't be read (another KEYS_SECRET). */
  get(accountId: string, provider: AiProvider): string | null {
    const stored = this.keys.get(ApiKeyStore.id(accountId, provider));
    if (!stored) return null;
    try {
      const decipher = createDecipheriv("aes-256-gcm", this.cipherKey, Buffer.from(stored.iv, "base64"));
      decipher.setAAD(aadOf(accountId, provider));
      decipher.setAuthTag(Buffer.from(stored.tag, "base64"));
      return Buffer.concat([decipher.update(Buffer.from(stored.data, "base64")), decipher.final()]).toString("utf8");
    } catch {
      return null;
    }
  }

  /** Notes that the provider accepted the key just now. Saved at most hourly. */
  checked(accountId: string, provider: AiProvider, now = new Date()): void {
    const stored = this.keys.get(ApiKeyStore.id(accountId, provider));
    if (!stored) return;
    const save = now.getTime() - Date.parse(stored.checkedAt) >= 60 * 60 * 1000;
    stored.checkedAt = now.toISOString();
    if (save) this.save();
  }

  /** Removes an account's key for a provider. False if it had none. */
  remove(accountId: string, provider: AiProvider): boolean {
    const removed = this.keys.delete(ApiKeyStore.id(accountId, provider));
    if (removed) this.save();
    return removed;
  }

  private save(): void {
    const data = JSON.stringify([...this.keys.values()], null, 2);
    this.writing = this.writing
      .then(async () => {
        await writeFile(`${this.file}.tmp`, data, { encoding: "utf8", mode: 0o600 });
        await rename(`${this.file}.tmp`, this.file);
      })
      .catch((err) => console.error("Failed to save API keys:", err));
  }

  flush(): Promise<void> {
    return this.writing;
  }
}

export interface ApiKeyRouteDeps {
  /** Null when KEYS_SECRET isn't set: the routes say so. */
  keys: ApiKeyStore | null;
  /** The signed-in account, from the session cookie, or null. */
  accountId: string | null;
  /** The site's own address, to refuse requests made from other sites; null if unknown. */
  origin: string | null;
  /** Asks the provider whether the key works: null if it does, or what's wrong (aiProviders.ts's checkKey). */
  check: (provider: AiProvider, key: string) => Promise<string | null>;
  /** Times each account added a key in the last hour; shared between requests. */
  recentAdds: Map<string, number[]>;
  now?: number;
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > 2048) throw new ApiKeyError("Request too large.");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new ApiKeyError("The body isn't JSON.");
  }
}

/**
 * /api/keys for the signed-in person: GET lists their keys (provider, last four characters, dates),
 * PUT /api/keys/<provider> `{ key }` adds or replaces one once the provider accepts it, DELETE
 * /api/keys/<provider> removes one. Changes must come from this site (the Origin header) as JSON,
 * on top of the session cookie being SameSite=Lax. Returns false for other paths.
 */
export async function handleApiKeys(req: IncomingMessage, res: ServerResponse, url: URL, deps: ApiKeyRouteDeps): Promise<boolean> {
  const parts = url.pathname.split("/").filter(Boolean); // ["api", "keys", provider?]
  if (parts[0] !== "api" || parts[1] !== "keys" || parts.length > 3) return false;
  if (!deps.keys) return (json(res, 503, { error: "This server can't keep API keys: it has no KEYS_SECRET." }), true);
  if (!deps.accountId) return (json(res, 401, { error: "Sign in with Google or GitHub to add your API keys." }), true);
  const changing = req.method !== "GET" && req.method !== "HEAD";
  if (changing && deps.origin && req.headers.origin !== deps.origin) return (json(res, 403, { error: "Not from this site." }), true);

  if (parts.length === 2) {
    if (req.method === "GET" || req.method === "HEAD") return (json(res, 200, { keys: deps.keys.list(deps.accountId) }), true);
    return (json(res, 405, { error: "Method not allowed" }), true);
  }
  const provider = decodeURIComponent(parts[2]!);
  if (!isAiProvider(provider)) return (json(res, 404, { error: "No such provider." }), true);

  if (req.method === "PUT") {
    if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) return (json(res, 415, { error: "Send JSON." }), true);
    const now = deps.now ?? Date.now();
    const recent = (deps.recentAdds.get(deps.accountId) ?? []).filter((t) => now - t < 60 * 60 * 1000);
    if (recent.length >= ADDS_PER_HOUR) return (json(res, 429, { error: "You've added keys too often. Try again in an hour." }), true);
    try {
      const body = (await readJson(req)) as { key?: unknown } | null;
      const key = cleanApiKey(provider, body?.key);
      deps.recentAdds.set(deps.accountId, [...recent, now]);
      const problem = await deps.check(provider, key);
      if (problem) return (json(res, 400, { error: problem }), true);
      return (json(res, 200, { info: deps.keys.set(deps.accountId, provider, key, new Date(now)) }), true);
    } catch (err) {
      if (err instanceof ApiKeyError) return (json(res, 400, { error: err.message }), true);
      throw err;
    }
  }
  if (req.method === "DELETE") {
    return deps.keys.remove(deps.accountId, provider) ? (json(res, 200, { ok: true }), true) : (json(res, 404, { error: "No such key." }), true);
  }
  return (json(res, 405, { error: "Method not allowed" }), true);
}
