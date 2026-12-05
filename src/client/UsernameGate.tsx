import { useState } from "react";
import { LIMITS } from "../shared/protocol.js";

export function UsernameGate({ onSubmit }: { onSubmit: (name: string) => void }) {
  const [name, setName] = useState("");
  const trimmed = name.trim();

  return (
    <div className="gate">
      <form
        className="gate-card"
        onSubmit={(e) => {
          e.preventDefault();
          if (trimmed) onSubmit(trimmed);
        }}
      >
        <h1>Canvas Comments</h1>
        <label htmlFor="username">Choose a username</label>
        <input
          id="username"
          autoFocus
          maxLength={LIMITS.authorMax}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. ada"
        />
        <button type="submit" disabled={!trimmed}>
          Continue
        </button>
        <p className="hint">Demo only: there are no passwords, so anyone can use any name.</p>
      </form>
    </div>
  );
}
