// Shared Tailwind class strings for elements reused across components.

const btnBase = "cursor-pointer disabled:cursor-not-allowed disabled:opacity-50";

export const btn = `${btnBase} rounded-md border border-transparent bg-accent px-3.5 py-1.5 text-white`;
export const btnDanger = `${btnBase} rounded-md border border-transparent bg-danger px-3.5 py-1.5 font-medium text-white enabled:hover:brightness-110 dark:text-[#1d1d1f]`; // the dark theme's danger is light

export const btnSecondary = `${btnBase} rounded-md border border-line bg-transparent px-3.5 py-1.5 text-fg`;
export const btnLink = `${btnBase} text-muted enabled:hover:text-accent`;
export const btnLinkDanger = `${btnBase} text-muted enabled:hover:text-danger`;

export const field =
  "w-full rounded-md border border-line bg-card px-2.5 py-2 focus:outline-2 focus:-outline-offset-1 focus:outline-accent";

export const hint = "text-xs text-muted";
