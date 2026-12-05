import { useCallback, useEffect, useRef, useState } from "react";
import type { Avatars, ClientMessage, ServerMessage, Thread } from "../shared/protocol.js";

export type ConnectionStatus = "connecting" | "open" | "closed";

export interface Realtime {
  status: ConnectionStatus;
  threads: Thread[];
  online: string[];
  /** Username → avatar colour, for everyone who has chosen one. */
  avatars: Avatars;
  error: string | null;
  clearError: () => void;
  send: (msg: ClientMessage) => boolean;
}

const socketUrl = () => `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`;

/** One WebSocket per signed-in user, reconnecting with backoff. */
export function useRealtime(author: string, color: string): Realtime {
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const [threads, setThreads] = useState<Map<string, Thread>>(new Map());
  const [online, setOnline] = useState<string[]>([]);
  const [avatars, setAvatars] = useState<Avatars>({});
  const [error, setError] = useState<string | null>(null);
  const socket = useRef<WebSocket | null>(null);

  useEffect(() => {
    let stopped = false;
    let attempt = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      setStatus("connecting");
      const ws = new WebSocket(socketUrl());
      socket.current = ws;

      ws.onopen = () => {
        attempt = 0;
        setStatus("open");
        ws.send(JSON.stringify({ type: "hello", author, color } satisfies ClientMessage));
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data as string) as ServerMessage;
        switch (msg.type) {
          case "snapshot":
            setThreads(new Map(msg.threads.map((t) => [t.id, t])));
            break;
          case "thread.upsert":
            setThreads((prev) => new Map(prev).set(msg.thread.id, msg.thread));
            break;
          case "thread.remove":
            setThreads((prev) => {
              const next = new Map(prev);
              next.delete(msg.threadId);
              return next;
            });
            break;
          case "presence":
            setOnline(msg.authors);
            break;
          case "avatars":
            setAvatars(msg.avatars);
            break;
          case "error":
            setError(msg.message);
            break;
        }
      };

      ws.onclose = () => {
        if (socket.current === ws) socket.current = null;
        if (stopped) return;
        setStatus("closed");
        const delay = Math.min(10_000, 500 * 2 ** attempt++);
        retry = setTimeout(connect, delay);
      };
    };

    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      socket.current?.close();
      socket.current = null;
    };
  }, [author, color]);

  const send = useCallback((msg: ClientMessage) => {
    const ws = socket.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setError("Not connected. Reconnecting…");
      return false;
    }
    ws.send(JSON.stringify(msg));
    return true;
  }, []);

  const sorted = [...threads.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { status, threads: sorted, online, avatars, error, clearError: () => setError(null), send };
}
