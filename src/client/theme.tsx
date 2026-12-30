import { useSyncExternalStore } from "react";
import { Tooltip } from "./Tooltip.js";

/**
 * Light or dark: the browser's setting ("system"), or the person's own choice, kept in
 * localStorage. The page's colours follow `data-theme` on <html> (styles.css), which a script in
 * index.html sets before the first paint, so there's no flash of the other theme on load.
 */
export type ThemeChoice = "system" | "light" | "dark";
export type Theme = "light" | "dark";

/** Also read by the script in index.html: keep the two in step. */
const THEME_KEY = "canvas-comments:theme";
const dark = () => window.matchMedia("(prefers-color-scheme: dark)");

function readChoice(): ThemeChoice {
  const saved = localStorage.getItem(THEME_KEY);
  return saved === "light" || saved === "dark" ? saved : "system";
}

export const resolveTheme = (choice: ThemeChoice, systemDark: boolean): Theme => (choice === "system" ? (systemDark ? "dark" : "light") : choice);

let choice: ThemeChoice = readChoice();
const listeners = new Set<() => void>();

function apply() {
  document.documentElement.dataset.theme = resolveTheme(choice, dark().matches);
  for (const listener of listeners) listener();
}

/** Applies a choice and remembers it ("system" forgets any saved choice). */
export function setThemeChoice(next: ThemeChoice) {
  choice = next;
  if (next === "system") localStorage.removeItem(THEME_KEY);
  else localStorage.setItem(THEME_KEY, next);
  apply();
}

// Following the browser: switch when its setting changes. Another tab's choice applies here too.
dark().addEventListener("change", () => choice === "system" && apply());
window.addEventListener("storage", (e) => {
  if (e.key !== THEME_KEY) return;
  choice = readChoice();
  apply();
});

/** Calls `listener` whenever the theme on the page changes, for code that reads its colours (the minimap). */
export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getChoice = () => choice;
const getTheme = (): Theme => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");

/** The theme on the page now, for code that draws in its colours (Mermaid diagrams). */
export function useTheme(): Theme {
  return useSyncExternalStore(subscribeTheme, getTheme);
}

const NEXT: Record<ThemeChoice, ThemeChoice> = { system: "light", light: "dark", dark: "system" };
const LABEL: Record<ThemeChoice, string> = { system: "System", light: "Light", dark: "Dark" };

/** The chosen theme's name, and what chooses the next: System → Light → Dark → System. */
export function useThemeChoice() {
  const current = useSyncExternalStore(subscribeTheme, getChoice);
  return { label: LABEL[current], toNext: () => setThemeChoice(NEXT[current]) };
}

/** The theme button in the top bar: each click steps System → Light → Dark → System. */
export function ThemeButton() {
  const current = useSyncExternalStore(subscribeTheme, getChoice);
  const next = NEXT[current];
  return (
    <Tooltip side="bottom" label={`Theme: ${LABEL[current]}`} detail={`${current === "system" ? "Follows your device. " : ""}Click for ${LABEL[next]}`}>
      <button
        type="button"
        className="inline-flex cursor-pointer items-center gap-1.5 text-muted hover:text-accent"
        onClick={() => setThemeChoice(next)}
        aria-label={`Theme: ${LABEL[current]}. Switch to ${LABEL[next]}`}
      >
        <ThemeIcon choice={current} />
        {/* Only the icon on phones, to keep the canvas page's header short. */}
        <span className="compact:hidden">{LABEL[current]}</span>
      </button>
    </Tooltip>
  );
}

function ThemeIcon({ choice }: { choice: ThemeChoice }) {
  const common = { "aria-hidden": true, viewBox: "0 0 16 16", className: "size-3.5" } as const;
  switch (choice) {
    case "system": // half light, half dark
      return (
        <svg {...common} fill="currentColor">
          <path d="M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Zm0 1.5v10a5 5 0 0 1 0-10Z" />
        </svg>
      );
    case "light": // a sun
      return (
        <svg {...common} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
          <circle cx="8" cy="8" r="3" />
          <path d="M8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15M3.05 3.05l1.06 1.06M11.89 11.89l1.06 1.06M3.05 12.95l1.06-1.06M11.89 4.11l1.06-1.06" />
        </svg>
      );
    case "dark": // a crescent moon
      return (
        <svg {...common} fill="currentColor">
          <path d="M13.5 10.2A6 6 0 0 1 5.8 2.5a6 6 0 1 0 7.7 7.7Z" />
        </svg>
      );
  }
}
