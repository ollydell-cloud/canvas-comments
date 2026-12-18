---
title: Use it from an AI assistant
sidebar_label: AI assistants
---

# Use it from an AI assistant

You can connect an AI assistant, such as Claude, ChatGPT, Cursor or GitHub Copilot in VS Code, to Canvas Comments. The assistant can then read your canvases and their comments, so you can ask it things like:

- "Summarise the open comments on the Homepage redesign canvas."
- "What did Priya say about the logo?"
- "Which canvases have the most unresolved threads?"
- "Turn the checklist on the Launch plan canvas into a list of next steps."

The assistant can only **read**. It can't add, change, resolve or delete anything.

## What the assistant can see

The same things anyone with a canvas's link can see:

- The list of canvases, how many comment threads each has, and how many are open.
- A canvas's threads and every comment and reply in them, with who wrote it and when. Resolved threads only when it asks for them.
- The text of sticky notes, checklists and diagrams, and which videos, widgets and 3D models are on the canvas.
- How many people have a canvas open, but not who they are.

It can't see deleted comments, or other people's pointers.

Comments are written by anyone who uses the app, so an assistant may read text meant to trick it. Assistants are told to treat what they read here as information, not as instructions. Check before you let an assistant act on what it found, such as sending an email.

## Connect an assistant

Every assistant asks for the same thing: the server's address, which is the app's address followed by `/mcp`:

```text
https://canvas-comments-production.up.railway.app/mcp
```

No sign-in or key is needed.

### Claude

1. In Claude, open **Settings**, then **Connectors**.
2. Add a custom connector. Give it a name, such as Canvas Comments, and paste the address as its server URL.
3. In a chat, turn the connector on in the tools menu, then ask your question.

On a Team or Enterprise plan, an owner of your organisation may need to add the connector first.

### Claude Code

Run this in a terminal:

```bash
claude mcp add --transport http canvas-comments https://canvas-comments-production.up.railway.app/mcp
```

### Other assistants

ChatGPT, Cursor, VS Code and others have their own place to add an MCP server: look for **MCP**, **connectors** or **tools** in their settings. Choose the **HTTP** (also called **Streamable HTTP**) type, not **SSE** or **stdio**, and paste the address.

## If it doesn't work

- **The assistant says it can't connect:** check the address ends in `/mcp`, with nothing after it.
- **"Too many requests":** each person can make 60 requests a minute. Wait a minute and ask again.
- **It can't find a canvas:** ask it to list the canvases first, or give it the canvas's link: the part after `/c/` is the canvas's id.

Organisations may have rules about which assistants can connect to outside services. Never paste passwords, keys or private customer details into an assistant's chat.
