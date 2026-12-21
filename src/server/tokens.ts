import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { textFileFor, type TextFile } from "./persistence.js";
import { type AccessToken, TOKEN_SCOPES, type TokenScope } from "../shared/protocol.js";
import { AI_PROVIDERS, AI_PROVIDER_INFO } from "../shared/ai.js";
import { CONTROL_CHARS } from "./threads.js";

/**
 * Personal access tokens: a signed-in person makes one for an AI assistant, which sends it to the
 * MCP endpoint (`Authorization: Bearer ccp_…`) to comment, reply, resolve and add notes as them,
 * and with the `edit` scope to change notes, checklists and diagrams too (DECISIONS.md, 127).
 * Only a SHA-256 hash of each token is kept, in `<DATA_DIR>/tokens.json`: the token itself is shown
 * once, when it's made. Tokens expire after TOKEN_TTL_MS and can be revoked. See DECISIONS.md (112).
 */

export const TOKEN_PREFIX = "ccp_";
export const TOKEN_TTL_MS = 90 * 24 * 60 * 60 * 1000;
export const MAX_TOKENS_PER_ACCOUNT = 10;
export const TOKEN_NAME_MAX = 60;
export const TOKEN_HANDLE_MAX = 20;
/** How often a token's "last used" time is saved: on every use, but written at most this often. */
const LAST_USED_SAVE_MS = 60 * 60 * 1000;

export interface StoredToken extends AccessToken {
  accountId: string;
  /** SHA-256 of the whole token, hex. */
  hash: string;
}

const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");

/** What the browser is shown about a token: never its hash or account. */
function info({ id, name, handle, scope, hint, createdAt, expiresAt, lastUsedAt }: StoredToken): AccessToken {
  return { id, name, handle, scope, hint, createdAt, expiresAt, lastUsedAt };
}

/**
 * A token's handle from a request: null (none) or one word, a letter then letters, digits, "_" or "-",
 * at most TOKEN_HANDLE_MAX, that isn't one of the built-in assistants' names (they're @Claude…) or
 * already another of the owner's tokens' (`taken`, any case).
 */
export function cleanTokenHandle(value: unknown, taken: readonly string[] = []): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") throw new TokenError("A handle is one word, such as Cursor.");
  const handle = value.trim().replace(/^@/, "");
  if (!handle) return null;
  if (!/^\p{L}[\p{L}\p{N}_-]*$/u.test(handle)) throw new TokenError("A handle is one word, starting with a letter, such as Cursor.");
  if (handle.length > TOKEN_HANDLE_MAX) throw new TokenError(`A handle can be at most ${TOKEN_HANDLE_MAX} characters.`);
  const lower = handle.toLowerCase();
  if (AI_PROVIDERS.some((p) => AI_PROVIDER_INFO[p].assistant.toLowerCase() === lower)) {
    throw new TokenError(`@${handle} asks the canvas's own assistant. Choose another handle.`);
  }
  if (taken.some((t) => t.toLowerCase() === lower)) throw new TokenError(`Another of your tokens is already @${handle}.`);
  return handle;
}

/** A token's scope from a request: `comment` (the default) or `edit`. */
export function cleanTokenScope(value: unknown): TokenScope {
  if (value === undefined) return "comment";
  if (!TOKEN_SCOPES.includes(value as TokenScope)) throw new TokenError("A token can comment, or comment and edit.");
  return value as TokenScope;
}

export class TokenError extends Error {}

/** A token's name, cleaned: what it's for, such as "Claude Code on my laptop". */
export function cleanTokenName(value: unknown): string {
  if (typeof value !== "string") throw new TokenError("Give the token a name.");
  const name = value.replace(CONTROL_CHARS, "").replace(/\s+/g, " ").trim();
  if (!name) throw new TokenError("Give the token a name.");
  if (name.length > TOKEN_NAME_MAX) throw new TokenError(`A token's name can be at most ${TOKEN_NAME_MAX} characters.`);
  return name;
}

const isStored = (t: unknown): t is StoredToken => {
  const s = t as StoredToken;
  return (
    typeof s === "object" &&
    s !== null &&
    [s.id, s.accountId, s.hash, s.name, s.hint, s.createdAt, s.expiresAt].every((v) => typeof v === "string") &&
    (s.lastUsedAt === null || typeof s.lastUsedAt === "string")
  );
};

/** Tokens, in memory and in one JSON file. */
export class TokenStore {
  private byHash = new Map<string, StoredToken>();
  private writing: Promise<void> = Promise.resolve();

  private readonly file: TextFile;

  constructor(file: string) {
    this.file = textFileFor(file, { mode: 0o600 });
  }

  async load(now = Date.now()): Promise<void> {
    try {
      const text = await this.file.read();
      const data = text === null ? null : (JSON.parse(text) as unknown);
      if (Array.isArray(data)) {
        for (const t of data) {
          // Tokens made before scopes could only comment and add notes: they keep doing just that.
          // Tokens made before handles have none.
          if (isStored(t) && Date.parse(t.expiresAt) > now) {
            this.byHash.set(t.hash, {
              ...t,
              scope: TOKEN_SCOPES.includes(t.scope) ? t.scope : "comment",
              handle: typeof t.handle === "string" ? t.handle : null,
            });
          }
        }
      }
      if (Array.isArray(data) && data.length !== this.byHash.size) this.save(); // dropped expired ones
    } catch (err) {
      console.warn("Skipping unreadable tokens:", err);
    }
  }

  /** An account's tokens that haven't expired, newest first. */
  list(accountId: string, now = Date.now()): AccessToken[] {
    return [...this.byHash.values()]
      .filter((t) => t.accountId === accountId && Date.parse(t.expiresAt) > now)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(info);
  }

  /** Makes a token. `token` is the only time it exists outside the person's hands. */
  create(accountId: string, name: unknown, now = Date.now(), scope: unknown = "comment", handle: unknown = null): { token: string; info: AccessToken } {
    const clean = cleanTokenName(name);
    const cleanScope = cleanTokenScope(scope);
    const cleanHandle = cleanTokenHandle(
      handle,
      this.handles(accountId, now).map((h) => h.handle),
    );
    if (this.list(accountId, now).length >= MAX_TOKENS_PER_ACCOUNT) {
      throw new TokenError(`You can have at most ${MAX_TOKENS_PER_ACCOUNT} tokens. Revoke one you no longer use first.`);
    }
    const token = TOKEN_PREFIX + randomBytes(32).toString("base64url");
    const stored: StoredToken = {
      id: randomUUID(),
      accountId,
      name: clean,
      handle: cleanHandle,
      scope: cleanScope,
      hint: token.slice(-4),
      hash: hashOf(token),
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + TOKEN_TTL_MS).toISOString(),
      lastUsedAt: null,
    };
    this.byHash.set(stored.hash, stored);
    this.save();
    return { token, info: info(stored) };
  }

  /** Changes the handle of one of the account's tokens (null removes it). Null if it has no such token. */
  setHandle(accountId: string, id: string, handle: unknown, now = Date.now()): AccessToken | null {
    const stored = [...this.byHash.values()].find((t) => t.id === id && t.accountId === accountId && Date.parse(t.expiresAt) > now);
    if (!stored) return null;
    const others = this.handles(accountId, now).filter((h) => h.id !== id);
    stored.handle = cleanTokenHandle(
      handle,
      others.map((h) => h.handle),
    );
    this.save();
    return info(stored);
  }

  /** The handles of an account's live tokens, to find mentions of its agents in a comment. */
  handles(accountId: string, now = Date.now()): { id: string; handle: string }[] {
    return this.list(accountId, now).flatMap((t) => (t.handle ? [{ id: t.id, handle: t.handle }] : []));
  }

  /** Revokes one of the account's tokens. False if it has no such token. */
  revoke(accountId: string, id: string): boolean {
    for (const [hash, t] of this.byHash) {
      if (t.id === id && t.accountId === accountId) {
        this.byHash.delete(hash);
        this.save();
        return true;
      }
    }
    return false;
  }

  /** The account a token belongs to, or null if it isn't one, was revoked or has expired. Notes when it was used. */
  verify(token: string, now = Date.now()): string | null {
    return this.check(token, now)?.accountId ?? null;
  }

  /** The account a token belongs to and what it may do, or null, as verify(). Notes when it was used. */
  check(token: string, now = Date.now()): { id: string; accountId: string; scope: TokenScope } | null {
    if (!token.startsWith(TOKEN_PREFIX) || token.length > 100) return null;
    const stored = this.byHash.get(hashOf(token));
    if (!stored || Date.parse(stored.expiresAt) <= now) return null;
    const last = stored.lastUsedAt ? Date.parse(stored.lastUsedAt) : 0;
    stored.lastUsedAt = new Date(now).toISOString();
    if (now - last >= LAST_USED_SAVE_MS) this.save();
    return { id: stored.id, accountId: stored.accountId, scope: stored.scope };
  }

  private save(): void {
    const data = JSON.stringify([...this.byHash.values()], null, 2);
    this.writing = this.writing.then(() => this.file.write(data)).catch((err) => console.error("Failed to save tokens:", err));
  }

  flush(): Promise<void> {
    return this.writing;
  }
}

/** The token in an `Authorization: Bearer …` header; undefined without the header, "" if it isn't a bearer token. */
export function bearerToken(header: string | undefined): string | undefined {
  if (header === undefined) return undefined;
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  return match ? match[1]! : "";
}

export interface TokenRouteDeps {
  tokens: TokenStore;
  /** The signed-in account, from the session cookie, or null. */
  accountId: string | null;
  /** The site's own address, to refuse requests made from other sites; null if unknown. */
  origin: string | null;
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
    if (size > 4096) throw new TokenError("Request too large.");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new TokenError("The body isn't JSON.");
  }
}

/**
 * /api/tokens for the signed-in person: GET lists their tokens, POST `{ name, scope? }` makes one (its
 * token in the answer, once), DELETE /api/tokens/<id> revokes one. Changes must come from this
 * site (the Origin header) as JSON, on top of the session cookie being SameSite=Lax.
 * Returns false for other paths.
 */
export async function handleTokens(req: IncomingMessage, res: ServerResponse, url: URL, deps: TokenRouteDeps): Promise<boolean> {
  const parts = url.pathname.split("/").filter(Boolean); // ["api", "tokens", id?]
  if (parts[0] !== "api" || parts[1] !== "tokens" || parts.length > 3) return false;
  if (!deps.accountId) return (json(res, 401, { error: "Sign in with Google or GitHub to manage access tokens." }), true);
  const changing = req.method !== "GET" && req.method !== "HEAD";
  if (changing && deps.origin && req.headers.origin !== deps.origin) return (json(res, 403, { error: "Not from this site." }), true);

  if (parts.length === 2 && (req.method === "GET" || req.method === "HEAD")) return (json(res, 200, { tokens: deps.tokens.list(deps.accountId) }), true);
  if (parts.length === 2 && req.method === "POST") {
    if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) return (json(res, 415, { error: "Send JSON." }), true);
    try {
      const body = (await readJson(req)) as { name?: unknown; scope?: unknown; handle?: unknown } | null;
      const made = deps.tokens.create(deps.accountId, body?.name, Date.now(), body?.scope, body?.handle);
      return (json(res, 201, { token: made.token, info: made.info }), true);
    } catch (err) {
      if (err instanceof TokenError) return (json(res, 400, { error: err.message }), true);
      throw err;
    }
  }
  if (parts.length === 3 && req.method === "PATCH") {
    if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) return (json(res, 415, { error: "Send JSON." }), true);
    try {
      const body = (await readJson(req)) as { handle?: unknown } | null;
      const changed = deps.tokens.setHandle(deps.accountId, decodeURIComponent(parts[2]!), body?.handle ?? null);
      return changed ? (json(res, 200, { info: changed }), true) : (json(res, 404, { error: "No such token." }), true);
    } catch (err) {
      if (err instanceof TokenError) return (json(res, 400, { error: err.message }), true);
      throw err;
    }
  }
  if (parts.length === 3 && req.method === "DELETE") {
    return deps.tokens.revoke(deps.accountId, decodeURIComponent(parts[2]!))
      ? (json(res, 200, { ok: true }), true)
      : (json(res, 404, { error: "No such token." }), true);
  }
  return (json(res, 405, { error: "Method not allowed" }), true);
}
