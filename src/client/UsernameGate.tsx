import { useState } from "react";
import { LIMITS } from "../shared/protocol.js";
import { btn, field, hint } from "./ui.js";

export function UsernameGate({ onSubmit }: { onSubmit: (name: string) => void }) {
  const [name, setName] = useState("");
  const trimmed = name.trim();

  return (
    <div className="grid min-h-screen place-items-center p-4">
      <form
        className="flex w-full max-w-[360px] flex-col gap-2.5 rounded-[10px] border border-line bg-card p-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (trimmed) onSubmit(trimmed);
        }}
      >
        <h1 className="mb-2 text-xl font-bold">Canvas Comments</h1>
        <label htmlFor="username">Choose a username</label>
        <input
          id="username"
          autoFocus
          className={field}
          maxLength={LIMITS.authorMax}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. ada"
        />
        <button type="submit" className={btn} disabled={!trimmed}>
          Continue
        </button>
        <p className={hint}>Demo only: there are no passwords, so anyone can use any name.</p>
      </form>
    </div>
  );
}
