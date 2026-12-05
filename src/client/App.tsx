import { useState } from "react";
import { Composer } from "./Composer.js";
import { ThreadCard } from "./ThreadCard.js";
import { UsernameGate } from "./UsernameGate.js";
import { useRealtime } from "./useRealtime.js";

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
    <div className="app">
      <header className="header">
        <h1>Canvas Comments</h1>
        <div className="header-meta">
          <span className={`status status-${rt.status}`} title={rt.status}>
            {rt.status === "open" ? "Live" : rt.status === "connecting" ? "Connecting…" : "Offline"}
          </span>
          <span className="online" title={rt.online.join(", ")}>
            {rt.online.length} online
          </span>
          <span className="me">
            {author} · <button className="link" onClick={onSignOut}>change</button>
          </span>
        </div>
      </header>

      {rt.error && (
        <div className="banner" role="alert">
          {rt.error}
          <button className="link" onClick={rt.clearError}>dismiss</button>
        </div>
      )}

      <main className="main">
        <Composer
          placeholder="Start a new thread…"
          submitLabel="Post"
          disabled={!connected}
          onSubmit={(body) => rt.send({ type: "thread.create", body })}
        />

        {rt.threads.length === 0 ? (
          <p className="empty">No threads yet. Start one above.</p>
        ) : (
          rt.threads.map((thread) => (
            <ThreadCard key={thread.id} thread={thread} me={author} disabled={!connected} send={rt.send} />
          ))
        )}
      </main>
    </div>
  );
}
