import { useId, useState } from "react";
import { type AuthProvider, LIMITS } from "../shared/protocol.js";
import { PROVIDER_LABELS, nameTaken, signInHref } from "./auth.js";
import { AVATAR_COLORS, Avatar, fallbackColor } from "./avatar.js";
import { btn, btnSecondary, field, hint } from "./ui.js";
import { CloseButton } from "./CloseButton.js";

interface Props {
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

export function UsernameGate({ initialName = "", initialColor = null, onSubmit, onCancel, providers = [], error = null, onTaken }: Props) {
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

        {problem && (
          <p id={errorId} role="alert" className="rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-[13px] text-danger">
            {ERRORS[problem]}
          </p>
        )}

        {providers.length > 0 && (
          <>
            <div className="flex flex-col gap-2">
              {providers.map((p) => (
                <a key={p} href={signInHref(p)} className={`${btnSecondary} flex justify-center`}>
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
      </form>
    </div>
  );
}
