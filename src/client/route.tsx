import { type AnchorHTMLAttributes, type MouseEvent, useSyncExternalStore } from "react";

/** The dashboard: the list of canvases. `/` is the website (site/); the app only gets `/` under Vite, and goes here. */
export const DASHBOARD = "/dashboard";
/** The widgets page: every live data feed, aircraft near each airport included. */
export const WIDGETS = "/widgets";

/**
 * The pages: the dashboard, one canvas at `/c/<id>`, the widgets page at `/widgets`, one live data
 * widget on its own at `/widgets/<feed id>`, and `/`, which redirects to the dashboard when the app gets it.
 */
export type Route =
  { page: "home" } | { page: "index" } | { page: "canvas"; canvasId: string } | { page: "widgets" } | { page: "widget"; feedId: string } | { page: "missing" };

export const canvasPath = (canvasId: string) => `/c/${encodeURIComponent(canvasId)}`;

/** A widget's own page: its feed, and optionally how it's shown (`?view=`) and the one key it shows (`?key=`). */
export function widgetPath(feedId: string, view?: string | null, key?: string | null): string {
  const query = new URLSearchParams();
  if (view) query.set("view", view);
  if (key) query.set("key", key);
  const search = query.toString();
  return `/widgets/${encodeURIComponent(feedId)}${search ? `?${search}` : ""}`;
}

export function parseRoute(pathname: string): Route {
  if (pathname === "/" || pathname === "") return { page: "home" };
  if (pathname === DASHBOARD || pathname === `${DASHBOARD}/`) return { page: "index" };
  if (pathname === WIDGETS || pathname === `${WIDGETS}/`) return { page: "widgets" };
  const match = /^\/(c|widgets)\/([^/]+)\/?$/.exec(pathname);
  if (match) {
    try {
      const id = decodeURIComponent(match[2]!);
      return match[1] === "c" ? { page: "canvas", canvasId: id } : { page: "widget", feedId: id };
    } catch {
      // A malformed escape such as %E0: not a page.
    }
  }
  return { page: "missing" };
}

// pushState doesn't fire popstate, so navigate() tells the subscribers itself.
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("popstate", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("popstate", listener);
  };
}

/** The most navigate() waits for the page's work before leaving (see setBeforeLeave). */
const LEAVE_WAIT_MS = 1000;
let beforeLeave: (() => Promise<unknown> | null) | null = null;

/**
 * Work the page must finish before navigate() leaves it, such as sending a canvas's thumbnail
 * while its items are still on screen. `work` returns a promise when there's something to do, or
 * null; navigate() waits for it, but at most LEAVE_WAIT_MS. Returns a function that removes it.
 * The browser's back and forward buttons don't wait.
 */
export function setBeforeLeave(work: () => Promise<unknown> | null): () => void {
  beforeLeave = work;
  return () => {
    if (beforeLeave === work) beforeLeave = null;
  };
}

/** Goes to a page of the app without reloading it; with `replace`, without a new history entry. */
export function navigate(path: string, replace = false) {
  if (path === location.pathname) return;
  const pending = beforeLeave?.();
  if (pending) {
    beforeLeave = null;
    const timeout = new Promise((done) => setTimeout(done, LEAVE_WAIT_MS));
    void Promise.race([pending, timeout])
      .catch(() => {})
      .then(() => go(path, replace));
    return;
  }
  go(path, replace);
}

function go(path: string, replace: boolean) {
  if (path === location.pathname) return;
  if (replace) history.replaceState(null, "", path);
  else history.pushState(null, "", path);
  for (const listener of listeners) listener();
}

/** The current page; re-renders on navigate() and on the browser's back and forward buttons. */
export function useRoute(): Route {
  const pathname = useSyncExternalStore(subscribe, () => location.pathname);
  return parseRoute(pathname);
}

/**
 * A link to a page of the app. A plain click navigates in place; Ctrl, Cmd, Shift or middle
 * click keep the browser's own behaviour (a new tab or window).
 */
export function Link({ href, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const follow = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(href);
  };
  return <a href={href} onClick={follow} {...rest} />;
}
