import { createContext, useContext, useState } from "react";
import { AVATAR_COLORS, type Accounts, type Avatars } from "../shared/protocol.js";

// The palette is shared with the server (the test content generator uses it too).
export { AVATAR_COLORS };

const LIGHT_TEXT = "#ffffff";
const DARK_TEXT = "#1d1d1f";

/**
 * 1 or 2 letters from a name: the first letter of a single name ("Maya" → "M"),
 * or the first letters of the first and last names ("John Doe" → "JD",
 * "Mary Ann Smith" → "MS").
 */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = (word: string) => {
    const chars = Array.from(word);
    // Skip leading punctuation or symbols, e.g. "@bob" → "B".
    return (chars.find((c) => /[\p{L}\p{N}]/u.test(c)) ?? chars[0] ?? "").toLocaleUpperCase();
  };
  // Words with no letters or numbers (a robot's "🤖" in "🤖 Ada") don't count, unless there's nothing else.
  const named = words.filter((w) => /[\p{L}\p{N}]/u.test(w));
  if (named.length > 0) words.splice(0, words.length, ...named);
  if (words.length === 0) return "?";
  if (words.length === 1) return first(words[0]!);
  return first(words[0]!) + first(words[words.length - 1]!);
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** White or near-black letters, whichever has more contrast (WCAG) with the background. */
export function textColorFor(background: string): string {
  return contrast(background, LIGHT_TEXT) >= contrast(background, DARK_TEXT) ? LIGHT_TEXT : DARK_TEXT;
}

/** A stable palette colour for names that have not chosen one (e.g. comments from before avatars). */
export function fallbackColor(name: string): string {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.codePointAt(0)!) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length]!.value;
}

export const AvatarContext = createContext<Avatars>({});
/** Signed-in accounts by name: their avatars show their Google or GitHub picture and a ✓. */
export const AccountsContext = createContext<Accounts>({});

export function useAvatarColor(name: string): string {
  return useContext(AvatarContext)[name] ?? fallbackColor(name);
}

const SIZES = {
  xs: "size-5 text-[9px]",
  sm: "size-6 text-[10px]",
  md: "size-8 text-xs",
  lg: "size-16 text-2xl",
} as const;

interface Props {
  name: string;
  size?: keyof typeof SIZES;
  /** Overrides the colour from context, e.g. for the preview while choosing one. */
  color?: string;
  className?: string;
  /** Hide from screen readers when the name is shown next to it anyway. */
  decorative?: boolean;
  /** Show the name as the browser's tooltip on hover. Off where a formatted tooltip or the name beside it says it already. */
  titled?: boolean;
}

/** A coloured circle with the name's initials, in a colour readable against it. */
export function Avatar({ name, size = "sm", color, className = "", decorative = true, titled = true }: Props) {
  const fromContext = useAvatarColor(name);
  const account = useContext(AccountsContext)[name];
  // A picture that fails to load (offline, blocked) falls back to the initials.
  const [broken, setBroken] = useState<string | null>(null);
  const picture = account?.picture && account.picture !== broken ? account.picture : null;
  const background = color ?? fromContext;
  const label = account ? `${name}, signed in with ${account.provider === "github" ? "GitHub" : "Google"}` : name;
  return (
    <span
      className={`relative inline-grid shrink-0 place-items-center rounded-full leading-none font-semibold tracking-tight select-none ${SIZES[size]} ${className}`}
      style={{ backgroundColor: background, color: textColorFor(background) }}
      title={titled ? label : undefined}
      aria-hidden={decorative || undefined}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : label}
      data-signed-in={account ? "" : undefined}
    >
      {picture ? (
        <img src={picture} alt="" referrerPolicy="no-referrer" className="size-full rounded-full object-cover" onError={() => setBroken(picture)} />
      ) : (
        initials(name)
      )}
      {account && size !== "xs" && (
        <span className="absolute -right-0.5 -bottom-0.5 grid size-[45%] max-h-4 max-w-4 place-items-center rounded-full bg-accent text-[0.5em] leading-none text-white ring-2 ring-card">
          ✓
        </span>
      )}
    </span>
  );
}
