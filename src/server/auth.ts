import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { LIMITS, type AccountInfo, type Accounts, type AuthProvider } from "../shared/protocol.js";
import { CONTROL_CHARS } from "./threads.js";

/**
 * Optional sign-in with Google or GitHub (OAuth 2.0 authorization code flow, with plain fetch).
 * A signed-in person gets a name that's theirs alone: nobody else can say hello with it, so what
 * the app already gives a name (owning a canvas, editing its comments) is safe for them.
 * Typing a name still works as before. Nothing here runs unless a provider's variables are set.
 */

export const AUTH_PROVIDERS = ["google", "github"] as const satisfies readonly AuthProvider[];
export const SESSION_COOKIE = "cc_session";
const STATE_COOKIE = "cc_oauth";
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const STATE_TTL_MS = 10 * 60 * 1000;

export interface Account {
  /** `<provider>:<the provider's id for them>`. */
  id: string;
  provider: AuthProvider;
  /** Their name in this app: chosen once, at their first sign-in, and kept. */
  name: string;
  picture: string | null;
  createdAt: string;
  lastSignInAt: string;
}

interface ProviderConfig {
  label: string;
  authorize: string;
  token: string;
  profile: string;
  scope: string;
  clientId: string;
  clientSecret: string;
}

type Env = Record<string, string | undefined>;

/** A test issuer replaces the real endpoints, but only on this machine. */
function testIssuer(env: Env): string | null {
  const issuer = env.OAUTH_TEST_ISSUER;
  return issuer && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(issuer) ? issuer : null;
}

/** The providers whose client id and secret are set. */
export function configuredProviders(env: Env = process.env): Partial<Record<AuthProvider, ProviderConfig>> {
  const test = testIssuer(env);
  const out: Partial<Record<AuthProvider, ProviderConfig>> = {};
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
    out.google = {
      label: "Google",
      authorize: test ? `${test}/google/authorize` : "https://accounts.google.com/o/oauth2/v2/auth",
      token: test ? `${test}/google/token` : "https://oauth2.googleapis.com/token",
      profile: test ? `${test}/google/userinfo` : "https://openidconnect.googleapis.com/v1/userinfo",
      scope: "openid profile",
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
    };
  }
  if (env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET) {
    out.github = {
      label: "GitHub",
      authorize: test ? `${test}/github/authorize` : "https://github.com/login/oauth/authorize",
      token: test ? `${test}/github/token` : "https://github.com/login/oauth/access_token",
      profile: test ? `${test}/github/user` : "https://api.github.com/user",
      scope: "read:user",
      clientId: env.GITHUB_CLIENT_ID,
      clientSecret: env.GITHUB_CLIENT_SECRET,
    };
  }
  return out;
}

// --- Signed values (session and state cookies) ---

const b64 = (s: string) => Buffer.from(s).toString("base64url");
const mac = (payload: string, secret: string) => createHmac("sha256", secret).update(payload).digest("base64url");

/** `payload.signature`, with an expiry inside the payload. */
export function sign(data: object, secret: string, ttlMs: number, now = Date.now()): string {
  const payload = b64(JSON.stringify({ ...data, exp: now + ttlMs }));
  return `${payload}.${mac(payload, secret)}`;
}

/** The data from `sign()`, or null if it's forged, malformed or expired. */
export function verify<T extends object>(value: string | undefined, secret: string, now = Date.now()): T | null {
  if (!value) return null;
  const [payload, signature, extra] = value.split(".");
  if (!payload || !signature || extra !== undefined) return null;
  const expected = Buffer.from(mac(payload, secret));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as T & { exp?: unknown };
    if (typeof data !== "object" || data === null || typeof data.exp !== "number" || data.exp <= now) return null;
    return data;
  } catch {
    return null;
  }
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const name = part.slice(0, i).trim();
    if (name && !(name in out)) out[name] = part.slice(i + 1).trim();
  }
  return out;
}

function cookie(name: string, value: string, maxAgeS: number, secure: boolean, pathname = "/"): string {
  return `${name}=${value}; Path=${pathname}; Max-Age=${maxAgeS}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}

/** The signed-in account id in a request's cookies, if its session is valid. */
export function sessionAccountId(cookieHeader: string | undefined, secret: string | undefined, now = Date.now()): string | null {
  if (!secret) return null;
  const data = verify<{ a?: unknown }>(parseCookies(cookieHeader)[SESSION_COOKIE], secret, now);
  return typeof data?.a === "string" ? data.a : null;
}

/** Only paths on this site: "/c/abc" yes; "//evil.example", "https://…" or "/\evil" no. */
export function safeReturnPath(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/dashboard";
  return value.slice(0, 500);
}

// --- Names ---

/** A name the account can have: its own, or with a suffix when someone already uses it. */
export function accountName(wanted: string, provider: AuthProvider, used: (lowerCased: string) => boolean): string {
  const clean =
    wanted.replace(CONTROL_CHARS, "").replace(/\s+/g, " ").trim().slice(0, LIMITS.authorMax) || (provider === "github" ? "GitHub user" : "Google user");
  if (!used(clean.toLowerCase())) return clean;
  const label = provider === "github" ? "GitHub" : "Google";
  for (let n = 1; n < 1000; n++) {
    const suffix = n === 1 ? ` (${label})` : ` (${label} ${n})`;
    const name = clean.slice(0, LIMITS.authorMax - suffix.length).trimEnd() + suffix;
    if (!used(name.toLowerCase())) return name;
  }
  return `${label} ${randomBytes(4).toString("hex")}`;
}

/** The provider's profile, as name, picture and id. */
export function profileFrom(provider: AuthProvider, data: Record<string, unknown>): { id: string; name: string; picture: string | null } | null {
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const https = (v: unknown) => (typeof v === "string" && /^https:\/\/[^\s"'<>]+$/.test(v) && v.length <= 1000 ? v : null);
  if (provider === "github") {
    const id = typeof data.id === "number" || typeof data.id === "string" ? String(data.id) : null;
    if (!id) return null;
    return { id: `github:${id}`, name: str(data.name) ?? str(data.login) ?? "", picture: https(data.avatar_url) };
  }
  const sub = str(data.sub);
  if (!sub) return null;
  return { id: `google:${sub}`, name: str(data.name) ?? str(data.given_name) ?? "", picture: https(data.picture) };
}

// --- Store ---

/** Signed-in accounts, in memory and in `<dir>/accounts.json`. No emails or tokens are kept. */
export class AccountStore {
  private byId = new Map<string, Account>();
  private writing: Promise<void> = Promise.resolve();

  constructor(private readonly file: string) {}

  async load(): Promise<void> {
    await mkdir(path.dirname(this.file), { recursive: true });
    try {
      const data = JSON.parse(await readFile(this.file, "utf8")) as unknown;
      if (Array.isArray(data)) {
        for (const a of data as Account[]) {
          if (a && typeof a.id === "string" && typeof a.name === "string" && (a.provider === "google" || a.provider === "github")) {
            this.byId.set(a.id, { ...a, picture: typeof a.picture === "string" ? a.picture : null });
          }
        }
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") console.warn(`Skipping unreadable ${this.file}:`, err);
    }
  }

  get(id: string): Account | undefined {
    return this.byId.get(id);
  }

  /** The account whose name this is, ignoring case. */
  byName(name: string): Account | undefined {
    const lower = name.toLowerCase();
    for (const a of this.byId.values()) if (a.name.toLowerCase() === lower) return a;
    return undefined;
  }

  /** Name → provider and picture, for showing who's signed in. */
  public(): Accounts {
    const out: Accounts = {};
    for (const a of this.byId.values()) out[a.name] = { provider: a.provider, picture: a.picture } satisfies AccountInfo;
    return out;
  }

  /** Adds or updates an account after a sign-in. A new one gets a name nobody uses yet. */
  signIn(
    profile: { id: string; name: string; picture: string | null },
    provider: AuthProvider,
    nameInUse: (lower: string) => boolean,
    now = new Date().toISOString(),
  ): Account {
    const existing = this.byId.get(profile.id);
    const account: Account = existing
      ? { ...existing, picture: profile.picture, lastSignInAt: now }
      : {
          id: profile.id,
          provider,
          name: accountName(profile.name, provider, (lower) => nameInUse(lower) || !!this.byName(lower)),
          picture: profile.picture,
          createdAt: now,
          lastSignInAt: now,
        };
    this.byId.set(account.id, account);
    this.save();
    return account;
  }

  private save(): void {
    const data = JSON.stringify([...this.byId.values()], null, 2);
    this.writing = this.writing
      .then(async () => {
        await writeFile(`${this.file}.tmp`, data, "utf8");
        await rename(`${this.file}.tmp`, this.file);
      })
      .catch((err) => console.error("Failed to save accounts:", err));
  }

  flush(): Promise<void> {
    return this.writing;
  }
}

// --- HTTP ---

export interface AuthDeps {
  accounts: AccountStore;
  secret: string | undefined;
  /** The site's own address, e.g. https://canvas-comments-production.up.railway.app. */
  origin: string | null;
  /** Whether a name is already used by someone typing it (so a new account gets a suffix). */
  nameInUse: (lower: string) => boolean;
  /** After a sign-in, so everyone sees the account's picture. */
  onAccountsChanged: () => void;
  env?: Env;
  fetch?: typeof fetch;
}

function json(res: ServerResponse, status: number, body: unknown, headers: Record<string, string | string[]> = {}): void {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", ...headers });
  res.end(JSON.stringify(body));
}

function redirect(res: ServerResponse, location: string, cookies: string[] = []): void {
  res.writeHead(302, { location, "cache-control": "no-store", ...(cookies.length && { "set-cookie": cookies }) });
  res.end();
}

/** Handles /auth/…; returns false for other paths. */
export async function handleAuth(req: IncomingMessage, res: ServerResponse, url: URL, deps: AuthDeps): Promise<boolean> {
  if (url.pathname !== "/auth" && !url.pathname.startsWith("/auth/")) return false;
  const env = deps.env ?? process.env;
  const providers = configuredProviders(env);
  const enabled = deps.secret && deps.secret.length >= 32 ? (Object.keys(providers) as AuthProvider[]) : [];
  const secure = deps.origin?.startsWith("https://") ?? false;
  const accountId = sessionAccountId(req.headers.cookie, deps.secret);
  const account = accountId ? deps.accounts.get(accountId) : undefined;
  const parts = url.pathname.split("/").filter(Boolean); // ["auth", …]

  // Who's signed in, and which buttons to show.
  if (parts[1] === "me" && parts.length === 2) {
    return (
      json(res, 200, {
        account: account ? { name: account.name, provider: account.provider, picture: account.picture } : null,
        providers: enabled,
      }),
      true
    );
  }
  // Whether a typed name belongs to an account (the name screen asks before saying hello).
  if (parts[1] === "check" && parts.length === 2) {
    const name = (url.searchParams.get("name") ?? "").replace(/\s+/g, " ").trim();
    const owner = name ? deps.accounts.byName(name) : undefined;
    return (json(res, 200, { taken: !!owner && owner.id !== account?.id }), true);
  }
  if (parts[1] === "signout" && parts.length === 2) {
    if (req.method !== "POST") return (json(res, 405, { error: "Method not allowed" }), true);
    return (json(res, 200, { ok: true }, { "set-cookie": cookie(SESSION_COOKIE, "", 0, secure) }), true);
  }

  const provider = parts[1] as AuthProvider;
  const config = enabled.includes(provider) ? providers[provider] : undefined;
  if (!config || !deps.secret || !deps.origin || parts.length > 3 || (parts.length === 3 && parts[2] !== "callback")) {
    return (json(res, 404, { error: "Not found" }), true);
  }
  const callback = `${deps.origin}/auth/${provider}/callback`;

  // Start: remember a random state and where to go back to, then off to the provider.
  if (parts.length === 2) {
    const state = randomBytes(24).toString("base64url");
    const returnTo = safeReturnPath(url.searchParams.get("return"));
    const params = new URLSearchParams({ client_id: config.clientId, redirect_uri: callback, response_type: "code", scope: config.scope, state });
    if (provider === "google") params.set("prompt", "select_account");
    const stateCookie = cookie(STATE_COOKIE, sign({ s: state, r: returnTo, p: provider }, deps.secret, STATE_TTL_MS), STATE_TTL_MS / 1000, secure, "/auth");
    return (redirect(res, `${config.authorize}?${params}`, [stateCookie]), true);
  }

  // Back from the provider: check the state, swap the code for a token, read the profile.
  const saved = verify<{ s?: string; r?: string; p?: string }>(parseCookies(req.headers.cookie)[STATE_COOKIE], deps.secret);
  const clearState = cookie(STATE_COOKIE, "", 0, secure, "/auth");
  const returnTo = safeReturnPath(saved?.r ?? null);
  const fail = (why: string) => {
    console.warn(`Sign-in with ${config.label} failed: ${why}`);
    const back = new URL(returnTo, "http://x");
    back.searchParams.set("signin", "failed");
    return (redirect(res, back.pathname + back.search, [clearState]), true);
  };
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (url.searchParams.get("error")) return fail(`the provider said ${url.searchParams.get("error")}`);
  if (!saved || saved.p !== provider || !state || state !== saved.s) return fail("the state didn't match");
  if (!code) return fail("no code");
  const doFetch = deps.fetch ?? fetch;
  try {
    const tokenRes = await doFetch(config.token, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        code,
        redirect_uri: callback,
        grant_type: "authorization_code",
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const token = (await tokenRes.json()) as { access_token?: unknown };
    if (!tokenRes.ok || typeof token.access_token !== "string") return fail(`no token (${tokenRes.status})`);
    const profileRes = await doFetch(config.profile, {
      headers: { authorization: `Bearer ${token.access_token}`, accept: "application/json", "user-agent": "canvas-comments" },
      signal: AbortSignal.timeout(10_000),
    });
    const profile = profileFrom(provider, (await profileRes.json()) as Record<string, unknown>);
    if (!profileRes.ok || !profile) return fail(`no profile (${profileRes.status})`);
    const signedIn = deps.accounts.signIn(profile, provider, deps.nameInUse);
    deps.onAccountsChanged();
    const session = cookie(SESSION_COOKIE, sign({ a: signedIn.id }, deps.secret, SESSION_TTL_MS), SESSION_TTL_MS / 1000, secure);
    return (redirect(res, returnTo, [session, clearState]), true);
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
}
