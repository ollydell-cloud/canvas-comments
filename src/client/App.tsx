import { useState } from "react";
import { Composer } from "./Composer.js";
import { ThreadCard } from "./ThreadCard.js";
import { UsernameGate } from "./UsernameGate.js";
import { btnLink } from "./ui.js";
import { useRealtime } from "./useRealtime.js";

const STATUS_DOT = { open: "text-[#2f9e44]", connecting: "text-[#e8a317]", closed: "text-danger" } as const;

const STORAGE_KEY = "canvas-comments:author";

export function App() {
  const [author, setAuthor] = useState<string | null>(() => localStorage.getItem(STORAGE_KEY));

  if (!author) {
    return (
      <UsernameGate
        onSubmit={(name) => {
          localStorage.setItem(STORAGE_KEY, name);
          setAuthor(name);
        }}
      />
    );
  }

  return (
    <Board
      author={author}
      onSignOut={() => {
        localStorage.removeItem(STORAGE_KEY);
        setAuthor(null);
      }}
    />
  );
}

function Board({ author, onSignOut }: { author: string; onSignOut: () => void }) {
  const rt = useRealtime(author);
  const connected = rt.status === "open";

  return (
    <div className="mx-auto max-w-[720px] px-4 pb-12">
      <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 bg-bg py-3.5">
        <h1 className="m-0 text-lg font-bold">Canvas Comments</h1>
        <div className="flex items-center gap-3.5 text-[13px] text-muted">
          <span title={rt.status}>
            <span className={`mr-1 ${STATUS_DOT[rt.status]}`}>●</span>
            {rt.status === "open" ? "Live" : rt.status === "connecting" ? "Connecting…" : "Offline"}
          </span>
          <span title={rt.online.join(", ")}>
            {rt.online.length} online
          </span>
          <span>
            {author} · <button className={btnLink} onClick={onSignOut}>change</button>
          </span>
        </div>
      </header>

      {rt.error && (
        <div
          className="mb-3 flex justify-between gap-3 rounded-lg border border-[color-mix(in_srgb,var(--danger)_40%,var(--border))] bg-[color-mix(in_srgb,var(--danger)_12%,var(--card))] px-3 py-2 text-sm"
          role="alert"
        >
          {rt.error}
          <button className={btnLink} onClick={rt.clearError}>dismiss</button>
        </div>
      )}

      <main className="flex flex-col gap-3.5">
        <Composer
          placeholder="Start a new thread…"
          submitLabel="Post"
          disabled={!connected}
          onSubmit={(body) => rt.send({ type: "thread.create", body })}
        />

        {rt.threads.length === 0 ? (
          <p className="mt-8 text-center text-muted">No threads yet. Start one above.</p>
        ) : (
          rt.threads.map((thread) => (
            <ThreadCard key={thread.id} thread={thread} me={author} disabled={!connected} send={rt.send} />
          ))
        )}
      </main>
    </div>
  );
}
