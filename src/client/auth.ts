import { useEffect, useState } from "react";
import type { AuthProvider } from "../shared/protocol.js";

/** The signed-in account, as `GET /auth/me` gives it. */
export interface SignedIn {
  name: string;
  provider: AuthProvider;
  picture: string | null;
}

export interface AuthState {
  account: SignedIn | null;
  /** The providers whose sign-in buttons to show; empty when the server has none set up. */
  providers: AuthProvider[];
  /** The page came back from a sign-in that didn't work (`?signin=failed`). */
  failed: boolean;
}

export const PROVIDER_LABELS: Record<AuthProvider, string> = { google: "Google", github: "GitHub" };

/** Where the sign-in button goes: the provider, then back to this page. */
export function signInHref(provider: AuthProvider): string {
  return `/auth/${provider}?return=${encodeURIComponent(location.pathname + location.search)}`;
}

/** Whether a typed name belongs to a signed-in account (so it can't be used without signing in). */
export async function nameTaken(name: string): Promise<boolean> {
  try {
    const res = await fetch(`/auth/check?name=${encodeURIComponent(name)}`);
    return res.ok && ((await res.json()) as { taken?: boolean }).taken === true;
  } catch {
    return false; // the server checks again at hello
  }
}

/** Where the typed name and the avatar colour are kept on this device. */
export const NAME_KEY = "canvas-comments:author";
export const COLOR_KEY = "canvas-comments:avatar-color";
/** Where what a typed name has read is (useNews.ts). */
export const READS_KEY = "canvas-comments:reads";

/**
 * The name of the canvas a link leads to, before there's a connection to ask: the server puts it in the
 * page's title, for link previews (canvasMeta() in src/server/pageMeta.ts). Null where it doesn't, as for a canvas that's gone.
 */
export const sharedCanvasName = (title: string): string | null => /^(.+) · Canvas Comments$/s.exec(title)?.[1] ?? null;

/**
 * Signs out completely: ends a Google or GitHub sign-in, forgets the typed name, colour and what's read on this
 * device, and goes to the home page (the website at `/`), which needs no name.
 */
export async function signOut(): Promise<void> {
  await fetch("/auth/signout", { method: "POST" }).catch(() => undefined);
  localStorage.removeItem(NAME_KEY);
  localStorage.removeItem(COLOR_KEY);
  localStorage.removeItem(READS_KEY);
  location.assign("/");
}

/** Asks the server once who's signed in. Null until it answers. */
export function useAuth(): AuthState | null {
  const [state, setState] = useState<AuthState | null>(null);
  useEffect(() => {
    const url = new URL(location.href);
    const failed = url.searchParams.get("signin") === "failed";
    if (failed) {
      url.searchParams.delete("signin");
      history.replaceState(history.state, "", url.pathname + url.search + url.hash);
    }
    let live = true;
    fetch("/auth/me")
      .then((res) => (res.ok ? (res.json() as Promise<{ account: SignedIn | null; providers: AuthProvider[] }>) : null))
      .catch(() => null)
      .then((me) => {
        if (live) setState({ account: me?.account ?? null, providers: me?.providers ?? [], failed });
      });
    return () => {
      live = false;
    };
  }, []);
  return state;
}
