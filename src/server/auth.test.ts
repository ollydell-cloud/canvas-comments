import { mkdtempSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  AccountStore,
  accountName,
  configuredProviders,
  handleAuth,
  parseCookies,
  profileFrom,
  safeReturnPath,
  sessionAccountId,
  sign,
  verify,
  SESSION_COOKIE,
} from "./auth.js";

const SECRET = "x".repeat(40);

describe("sign and verify", () => {
  it("round-trips data until it expires", () => {
    const value = sign({ a: "github:1" }, SECRET, 1000, 0);
    expect(verify<{ a: string }>(value, SECRET, 500)?.a).toBe("github:1");
    expect(verify(value, SECRET, 1000)).toBeNull();
  });
  it("refuses a changed payload, another secret, or junk", () => {
    const value = sign({ a: "github:1" }, SECRET, 1000, 0);
    const [, sig] = value.split(".");
    const forged = `${Buffer.from(JSON.stringify({ a: "github:2", exp: 999 })).toString("base64url")}.${sig}`;
    expect(verify(forged, SECRET, 1)).toBeNull();
    expect(verify(value, "y".repeat(40), 1)).toBeNull();
    for (const junk of ["", "a", "a.b.c", "....", undefined]) expect(verify(junk, SECRET, 1)).toBeNull();
  });
  it("reads the session cookie among others", () => {
    const value = sign({ a: "google:9" }, SECRET, 1000, 0);
    expect(sessionAccountId(`x=1; ${SESSION_COOKIE}=${value}; y=2`, SECRET, 10)).toBe("google:9");
    expect(sessionAccountId(`${SESSION_COOKIE}=${value}`, undefined, 10)).toBeNull();
    expect(parseCookies("a=1; b = 2;c")).toEqual({ a: "1", b: "2" });
  });
});

describe("safeReturnPath", () => {
  it("keeps paths on this site only", () => {
    expect(safeReturnPath("/c/abc")).toBe("/c/abc");
    for (const bad of [null, "", "https://evil.example", "//evil.example", "/\\evil.example", "c/abc"]) expect(safeReturnPath(bad)).toBe("/dashboard");
  });
});

describe("accountName", () => {
  it("uses the name when free, else adds the provider", () => {
    const used = new Set(["maya", "maya (github)"]);
    expect(accountName("Leo", "github", (n) => used.has(n))).toBe("Leo");
    expect(accountName("Maya", "google", (n) => used.has(n))).toBe("Maya (Google)");
    expect(accountName("Maya", "github", (n) => used.has(n))).toBe("Maya (GitHub 2)");
    expect(accountName("  ", "github", () => false)).toBe("GitHub user");
  });
  it("stays within the name limit", () => {
    const long = "A".repeat(60);
    expect(accountName(long, "github", (n) => n === "a".repeat(40)).length).toBeLessThanOrEqual(40);
  });
});

describe("profileFrom", () => {
  it("reads GitHub and Google profiles, keeping only https pictures", () => {
    expect(profileFrom("github", { id: 42, login: "octo", name: null, avatar_url: "https://avatars.githubusercontent.com/u/42" })).toEqual({
      id: "github:42",
      name: "octo",
      picture: "https://avatars.githubusercontent.com/u/42",
    });
    expect(profileFrom("google", { sub: "s1", name: "Ann Lee", picture: "javascript:alert(1)" })).toEqual({ id: "google:s1", name: "Ann Lee", picture: null });
    expect(profileFrom("google", { name: "No id" })).toBeNull();
  });
});

describe("configuredProviders", () => {
  it("only lists providers with both variables, and only lets a local test issuer replace them", () => {
    expect(Object.keys(configuredProviders({ GITHUB_CLIENT_ID: "a" }))).toEqual([]);
    const both = configuredProviders({ GITHUB_CLIENT_ID: "a", GITHUB_CLIENT_SECRET: "b", GOOGLE_CLIENT_ID: "c", GOOGLE_CLIENT_SECRET: "d" });
    expect(Object.keys(both).sort()).toEqual(["github", "google"]);
    expect(configuredProviders({ GITHUB_CLIENT_ID: "a", GITHUB_CLIENT_SECRET: "b", OAUTH_TEST_ISSUER: "https://evil.example" }).github!.token).toBe(
      "https://github.com/login/oauth/access_token",
    );
    expect(configuredProviders({ GITHUB_CLIENT_ID: "a", GITHUB_CLIENT_SECRET: "b", OAUTH_TEST_ISSUER: "http://localhost:9" }).github!.token).toBe(
      "http://localhost:9/github/token",
    );
  });
});

/** A fake request and response, enough for handleAuth. */
function call(pathAndQuery: string, cookieHeader = "", method = "GET") {
  const req = { method, headers: { cookie: cookieHeader } } as unknown as IncomingMessage;
  const out: { status?: number; headers: Record<string, unknown>; body?: string } = { headers: {} };
  const res = {
    writeHead(status: number, headers: Record<string, unknown>) {
      out.status = status;
      out.headers = headers;
    },
    end(body?: string) {
      out.body = body;
    },
  } as unknown as ServerResponse;
  return { req, res, out, url: new URL(pathAndQuery, "http://localhost") };
}

const cookiesFrom = (headers: Record<string, unknown>) => ([] as string[]).concat((headers["set-cookie"] as string[] | string | undefined) ?? []);

describe("handleAuth", () => {
  const env = { GITHUB_CLIENT_ID: "id", GITHUB_CLIENT_SECRET: "secret" };
  const make = () => {
    const accounts = new AccountStore(path.join(mkdtempSync(path.join(tmpdir(), "auth-")), "accounts.json"));
    let changed = 0;
    const fakeFetch = (async (url: string) => {
      if (url.endsWith("/access_token")) return new Response(JSON.stringify({ access_token: "t" }), { status: 200 });
      return new Response(JSON.stringify({ id: 7, login: "maya", name: "Maya", avatar_url: "https://avatars.githubusercontent.com/u/7" }), { status: 200 });
    }) as typeof fetch;
    const deps = {
      accounts,
      secret: SECRET,
      origin: "https://app.example",
      nameInUse: (lower: string) => lower === "maya",
      onAccountsChanged: () => changed++,
      env,
      fetch: fakeFetch,
    };
    return { accounts, deps, changed: () => changed };
  };

  it("lists the providers, and none without a long enough secret", async () => {
    const { deps } = make();
    let c = call("/auth/me");
    await handleAuth(c.req, c.res, c.url, deps);
    expect(JSON.parse(c.out.body!)).toEqual({ account: null, providers: ["github"] });
    c = call("/auth/me");
    await handleAuth(c.req, c.res, c.url, { ...deps, secret: "short" });
    expect(JSON.parse(c.out.body!).providers).toEqual([]);
  });

  it("signs in: redirect with state, callback, session cookie, account named without clashing", async () => {
    const { accounts, deps, changed } = make();
    const start = call("/auth/github?return=/c/abc");
    await handleAuth(start.req, start.res, start.url, deps);
    expect(start.out.status).toBe(302);
    const location = new URL(start.out.headers.location as string);
    expect(location.origin + location.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(location.searchParams.get("redirect_uri")).toBe("https://app.example/auth/github/callback");
    const stateCookie = cookiesFrom(start.out.headers)[0]!.split(";")[0]!;
    expect(cookiesFrom(start.out.headers)[0]).toContain("Secure");

    const back = call(`/auth/github/callback?code=abc&state=${location.searchParams.get("state")}`, stateCookie);
    await handleAuth(back.req, back.res, back.url, deps);
    expect(back.out.headers.location).toBe("/c/abc");
    const session = cookiesFrom(back.out.headers)
      .find((c) => c.startsWith(SESSION_COOKIE))!
      .split(";")[0]!;
    expect(sessionAccountId(session, SECRET)).toBe("github:7");
    expect(accounts.get("github:7")!.name).toBe("Maya (GitHub)"); // "maya" is used by someone typing it
    expect(changed()).toBe(1);

    const me = call("/auth/me", session);
    await handleAuth(me.req, me.res, me.url, deps);
    expect(JSON.parse(me.out.body!).account).toEqual({ name: "Maya (GitHub)", provider: "github", picture: "https://avatars.githubusercontent.com/u/7" });

    const check = call(`/auth/check?name=${encodeURIComponent("maya (github)")}`);
    await handleAuth(check.req, check.res, check.url, deps);
    expect(JSON.parse(check.out.body!)).toEqual({ taken: true });
    const own = call(`/auth/check?name=${encodeURIComponent("Maya (GitHub)")}`, session);
    await handleAuth(own.req, own.res, own.url, deps);
    expect(JSON.parse(own.out.body!)).toEqual({ taken: false });
  });

  it("refuses a callback whose state doesn't match, and sends the person back with signin=failed", async () => {
    const { accounts, deps } = make();
    const start = call("/auth/github?return=/c/abc");
    await handleAuth(start.req, start.res, start.url, deps);
    const stateCookie = cookiesFrom(start.out.headers)[0]!.split(";")[0]!;
    const back = call("/auth/github/callback?code=abc&state=wrong", stateCookie);
    await handleAuth(back.req, back.res, back.url, deps);
    expect(back.out.headers.location).toBe("/c/abc?signin=failed");
    expect(accounts.get("github:7")).toBeUndefined();
  });

  it("signs out with POST only, clearing the cookie", async () => {
    const { deps } = make();
    const get = call("/auth/signout");
    await handleAuth(get.req, get.res, get.url, deps);
    expect(get.out.status).toBe(405);
    const post = call("/auth/signout", "", "POST");
    await handleAuth(post.req, post.res, post.url, deps);
    expect(cookiesFrom(post.out.headers)[0]).toMatch(/^cc_session=; .*Max-Age=0/);
  });

  it("leaves other paths alone and 404s unknown providers", async () => {
    const { deps } = make();
    const other = call("/authors");
    expect(await handleAuth(other.req, other.res, other.url, deps)).toBe(false);
    const google = call("/auth/google");
    await handleAuth(google.req, google.res, google.url, deps);
    expect(google.out.status).toBe(404);
  });

  it("keeps an account's name on later sign-ins and saves it", async () => {
    const { accounts } = make();
    const first = accounts.signIn({ id: "google:1", name: "Ann", picture: null }, "google", () => false, "2026-01-01T00:00:00.000Z");
    const again = accounts.signIn({ id: "google:1", name: "Ann Renamed", picture: "https://p.example/a" }, "google", () => false);
    expect(again.name).toBe(first.name);
    expect(again.picture).toBe("https://p.example/a");
    await accounts.flush();
    expect(accounts.public()).toEqual({ Ann: { provider: "google", picture: "https://p.example/a" } });
  });
});
