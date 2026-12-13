import { type AnchorHTMLAttributes, type MouseEvent, useSyncExternalStore } from "react";

/** The dashboard: the list of canvases. `/` is the website (site/); the app only gets `/` under Vite, and goes here. */
export const DASHBOARD = "/dashboard";

/** The pages: the dashboard, one canvas at `/c/<id>`, and `/`, which redirects to the dashboard when the app gets it. */
export type Route = { page: "home" } | { page: "index" } | { page: "canvas"; canvasId: string } | { page: "missing" };

export const canvasPath = (canvasId: string) => `/c/${encodeURIComponent(canvasId)}`;

export function parseRoute(pathname: string): Route {
  if (pathname === "/" || pathname === "") return { page: "home" };
  if (pathname === DASHBOARD || pathname === `${DASHBOARD}/`) return { page: "index" };
  const match = /^\/c\/([^/]+)\/?$/.exec(pathname);
  if (match) {
    try {
      return { page: "canvas", canvasId: decodeURIComponent(match[1]!) };
    } catch {
      // A malformed escape such as %E0: not a canvas.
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

/** Goes to a page of the app without reloading it; with `replace`, without a new history entry. */
export function navigate(path: string, replace = false) {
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
