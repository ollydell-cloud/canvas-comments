---
title: Client application
sidebar_label: Client application
---

# Client application

The client is React 19, built with Vite. Entry: `src/client/main.tsx` → `App`.

## App flow

1. `App` reads the username and avatar colour from `localStorage` (`canvas-comments:author`, `canvas-comments:avatar-color`). If there's no username, or the user selected **change**, it shows `UsernameGate`, pre-filled with the current values.
2. Once a username is set, it renders `Board`, which:
   - opens the realtime connection with `useRealtime(author, color)`
   - provides everyone's avatar colours through `AvatarContext`, with the user's own colour applied straight away
   - lays out the header, the canvas (`InfiniteCanvas` with `CommentPins` inside) and the comments panel (`CommentsPanel`)
   - holds the UI state shared between them

## Board state

| State | Meaning |
|---|---|
| `selectedId` | The thread open in the panel. Shown as the panel's thread view, and its pin is highlighted |
| `draft` | The new comment box: world point, item under it, and zoom at the time of the click |
| `filter` | `open`, `resolved` or `all`. Applies to the list and to which pins are shown |
| `showComments` | Panel visible. Defaults to open on screens at least 768 px wide |
| `pending` (ref) | Anchor of the thread just created. When a thread with that anchor and author arrives from the server, it's selected automatically |

## Main interactions

| User does | What happens |
|---|---|
| Clicks the canvas with no box open | `draft` is set and the thread selection cleared. The box opens and is centred |
| Clicks the canvas with a box open | The box closes |
| Presses Enter in the box | Sends `thread.create` with the anchor; the box closes; `pending` opens the thread when it arrives |
| Clicks a pin | Selects the thread and opens the panel. The canvas doesn't move |
| Clicks a thread in the list | Selects it, and `canvas.focus(x, y, zoom)` moves to its pin at the saved zoom |
| Selects **Show on canvas** | Same move as from the list |
| Presses Escape (not typing) | Closes the box, or else deselects the thread |

## `useRealtime`

`src/client/useRealtime.ts` owns the WebSocket. It returns the connection status, the sorted threads, who's online, the last error, and `send()`.

- Threads are kept in a `Map` keyed by id. `snapshot` replaces it, `thread.upsert` replaces one entry, and `thread.remove` deletes one.
- `send()` returns `false`, and shows "Not connected. Reconnecting…", if the socket isn't open. Callers use the return value to keep the user's text when sending fails.

## Components

| Component | Notes |
|---|---|
| `Composer` | Text box for new comments, replies and edits. Enter submits, Shift+Enter adds a new line, Escape cancels; Enter is ignored while an IME is composing. `initialValue` for edits; `action` changes the hint ("send" or "save"). Auto-focus uses `preventScroll` (see [Canvas internals](canvas.md#input)) |
| `ThreadCard` | Builds a parent → children map from the flat comment list and renders it recursively. Indents 20 px per level for the first 4 levels, less after that. Edit and Delete appear only on your own comments |
| `CommentsPanel` | `ListView` (filter tabs with counts, summaries) or `ThreadView` (back link, Resolve/Reopen, status, **Show on canvas**, `ThreadCard`) |
| `CommentPins` | Pins and the new comment box, in world space. Open pins use the thread starter's avatar colour and initials |
| `Avatar` (`avatar.tsx`) | Coloured circle with initials. Colour from `AvatarContext` (or `fallbackColor`), letters in white or dark grey, whichever has more WCAG contrast (`textColorFor`) |
| `UsernameGate` | Name, avatar colour (12 presets, each at least 4.5:1 contrast, plus a custom colour picker), and a live preview |

## Styling

- **Tailwind CSS v4**, through the `@tailwindcss/vite` plugin.
- **Colour tokens** live in `src/client/styles.css`. CSS variables (`--bg`, `--card`, `--text`, `--muted`, `--border`, `--accent`, `--danger`, `--like`) are mapped to Tailwind colours with `@theme inline`, so classes like `bg-card` and `text-muted` work. Dark mode changes only the variables, following the system setting.
- **Repeated class lists**, for buttons, link buttons and fields, are in `src/client/ui.ts`.
