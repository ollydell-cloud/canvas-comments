import { useId, useState } from "react";
import { type AuthProvider, LIMITS } from "../shared/protocol.js";
import { PROVIDER_LABELS, nameTaken, signInHref } from "./auth.js";
import { AVATAR_COLORS, Avatar, fallbackColor } from "./avatar.js";
import { btn, btnSecondary, field, hint } from "./ui.js";
import { CloseButton } from "./CloseButton.js";

interface Props {
  /** The canvas a shared link leads to, which opens next. */
  canvasName?: string | null;
  initialName?: string;
  initialColor?: string | null;
  onSubmit: (name: string, color: string) => void;
  /** Shown when changing an existing name, to go back without changes. */
  onCancel?: () => void;
  /** Sign-in buttons to show; none when the server has no provider set up. */
  providers?: AuthProvider[];
  /** Why the screen is shown again: the saved name is an account's, or signing in didn't work. */
  error?: "taken" | "signin-failed" | null;
  /** The typed name belongs to a signed-in account. */
  onTaken?: (name: string) => void;
}

const ERRORS = {
  taken: "That name belongs to someone who signed in. Sign in to use it, or choose another name.",
  "signin-failed": "Signing in didn't work. Try again, or type a name instead.",
};

export function UsernameGate({ canvasName = null, initialName = "", initialColor = null, onSubmit, onCancel, providers = [], error = null, onTaken }: Props) {
  const [name, setName] = useState(initialName);
  const [problem, setProblem] = useState<keyof typeof ERRORS | null>(error);
  const [checking, setChecking] = useState(false);
  const errorId = useId();
  // Until a colour is picked, suggest one based on the name.
  const [picked, setPicked] = useState<string | null>(initialColor);
  const trimmed = name.trim();
  const color = picked ?? fallbackColor(trimmed);
  const isPreset = AVATAR_COLORS.some((c) => c.value === color);
  const nameHelpId = useId();
  const demoId = useId();

  return (
    <div className="grid min-h-screen place-items-center p-4">
      <form
        className="flex w-full max-w-[380px] flex-col gap-2.5 rounded-[10px] border border-line bg-card p-6"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!trimmed || checking) return;
          setChecking(true);
          const taken = await nameTaken(trimmed);
          setChecking(false);
          if (taken) {
            setProblem("taken");
            onTaken?.(trimmed);
          } else onSubmit(trimmed, color);
        }}
      >
        <div className="mb-2 flex items-center justify-between gap-3">
          <h1 className="text-xl font-bold">Canvas Comments</h1>
          {onCancel && <CloseButton label="Keep your current name and colour" tip="Keep your current name" onClick={onCancel} className="-mr-2" />}
        </div>

        {canvasName && (
          <p className="mb-1">
            {providers.length > 0 ? "Sign in or choose" : "Choose"} a name to open <strong className="font-semibold wrap-anywhere">{canvasName}</strong>.
          </p>
        )}

        {problem && (
          <p id={errorId} role="alert" className="rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-[13px] text-danger">
            {ERRORS[problem]}
          </p>
        )}

        {providers.length > 0 && (
          <>
            <div className="flex flex-col gap-2">
              {providers.map((p) => (
                <a key={p} href={signInHref(p)} className={`${btnSecondary} flex items-center justify-center gap-2.5`}>
                  <ProviderIcon provider={p} />
                  Continue with {PROVIDER_LABELS[p]}
                </a>
              ))}
            </div>
            <p className="my-1 flex items-center gap-3 text-[13px] text-muted before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">
              or type a name
            </p>
          </>
        )}

        <div className="mb-1 flex items-center gap-3">
          <Avatar name={trimmed || "?"} color={color} size="lg" />
          <p id={nameHelpId} className={hint}>
            This is how others will see you next to your comments.
          </p>
        </div>

        <label htmlFor="username">Choose a username</label>
        <input
          id="username"
          autoFocus
          className={field}
          required
          autoComplete="nickname"
          aria-describedby={`${problem ? `${errorId} ` : ""}${nameHelpId} ${demoId}`}
          aria-invalid={problem === "taken" || undefined}
          maxLength={LIMITS.authorMax}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (problem === "taken") setProblem(null);
          }}
          placeholder="e.g. Ada Lovelace"
        />

        <fieldset className="mt-1 flex flex-col gap-2">
          <legend className="mb-2">Avatar colour</legend>
          {/* The preview avatar above shows the choice; this says it in words. */}
          <p className="sr-only" aria-live="polite">
            Selected: {AVATAR_COLORS.find((c) => c.value === color)?.name ?? `custom colour ${color}`}
          </p>
          <div className="flex flex-wrap gap-2">
            {AVATAR_COLORS.map((c) => (
              <label key={c.value} className="cursor-pointer" title={c.name}>
                <input
                  type="radio"
                  name="avatar-color"
                  value={c.value}
                  checked={color === c.value}
                  onChange={() => setPicked(c.value)}
                  className="peer sr-only"
                  aria-label={c.name}
                />
                <span
                  className="block size-7 rounded-full ring-offset-2 ring-offset-card peer-checked:ring-2 peer-checked:ring-fg peer-focus-visible:ring-2 peer-focus-visible:ring-accent"
                  style={{ backgroundColor: c.value }}
                />
              </label>
            ))}
            <label className="relative cursor-pointer" title="Custom colour">
              <input
                type="color"
                value={color}
                onChange={(e) => setPicked(e.target.value)}
                className="peer absolute inset-0 size-7 cursor-pointer opacity-0"
                aria-label="Custom colour"
              />
              <span
                className={`grid size-7 place-items-center rounded-full border border-dashed border-muted text-sm text-muted ring-offset-2 ring-offset-card peer-focus-visible:ring-2 peer-focus-visible:ring-accent ${isPreset ? "" : "ring-2 ring-fg"}`}
                style={isPreset ? undefined : { backgroundColor: color, borderStyle: "solid" }}
              >
                {isPreset ? "+" : ""}
              </span>
            </label>
          </div>
        </fieldset>

        <button type="submit" className={`${btn} mt-2`} disabled={!trimmed || checking}>
          Continue
        </button>
        <p id={demoId} className={hint}>
          {providers.length > 0
            ? "No account needed. A typed name isn't protected: anyone can type it too. Signing in keeps your name yours."
            : "Demo only: there are no passwords, so anyone can use any name."}
        </p>
        {/* A way out without a name: the website at /, a full page load (the app would redirect it). */}
        <a href="/" className="mt-1 self-start text-[13px] text-muted hover:text-accent">
          <span aria-hidden="true">← </span>Home page
        </a>
      </form>
    </div>
  );
}

/** The provider's logo, as their sign-in button guidelines ask: Google's "G" in its colours, GitHub's mark in the text colour. */
function ProviderIcon({ provider }: { provider: AuthProvider }) {
  if (provider === "github") {
    return (
      <svg viewBox="0 0 16 16" className="size-[18px] shrink-0" fill="currentColor" aria-hidden="true">
        <path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 48 48" className="size-[18px] shrink-0" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}
