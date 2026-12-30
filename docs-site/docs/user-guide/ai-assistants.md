---
title: Use it from an AI assistant
sidebar_label: AI assistants
---

# Use it from an AI assistant

You can connect an AI assistant, such as Claude, ChatGPT, Cursor or GitHub Copilot in VS Code, to Canvas Comments. (To ask Claude, ChatGPT, Gemini or a model through OpenRouter about a canvas from inside the canvas, with your own API key, or a server's own model, see [Ask AI about a canvas](ai-assistant-widget.md).) The assistant can then read your canvases and their comments, so you can ask it things like:

- "Summarise the open comments on the Homepage redesign canvas."
- "What did Priya say about the logo?"
- "Which canvases have the most unresolved threads?"
- "Turn the checklist on the Launch plan canvas into a list of next steps."

Anyone can connect an assistant to **read**. If you're signed in with Google or GitHub, you can also give it an **access token**, so it can add comments, reply, resolve threads and add sticky notes for you. A token that **Can also edit** lets it add, change, move and delete sticky notes, checklists, diagrams, shapes and 3D models too, and move, resize, layer and delete everything else on the canvas. For example:

- "Reply to each open thread about the logo, saying it's fixed in the new version, and resolve them."
- "Add a sticky note summarising the feedback next to the checklist."
- "Draw a flowchart of the sign-up steps under the notes, and add a checklist of what's left to do."
- "Move the yellow notes into a row and delete the empty ones."
- "Replace the dining chairs with bar stools, with walnut legs."

## What the assistant can see

The same things anyone with a canvas's link can see:

- The list of canvases, how many comment threads each has, and how many are open.
- A canvas's threads and every comment and reply in them, with who wrote it and when. Resolved threads only when it asks for them.
- The text of sticky notes, checklists and diagrams, and which videos, pictures, widgets and 3D models are on the canvas. For a picture, it gets its name and a link to the picture.
- Where everything is and how big it is, so it can find an empty spot for what it adds instead of covering other things.
- How many people have a canvas open, but not who they are.
- A whole canvas [as a file](canvases.md#save-a-canvas-as-a-file). A coding assistant, such as Claude Code, can save it on your computer: for example, "Save the Launch plan canvas in this project's docs folder."
- A frame [as a web page](shapes-and-text.md#download-a-frame-as-a-web-page), with its exact sizes, colours and text. Ask a coding assistant to build from it: for example, "Build the Pricing frame on the Launch plan canvas as a page in this project." Notes and comments aren't in the page, so mention them if they matter.

It can't see deleted comments, or other people's pointers.

## What it can do with an access token

With any token, it can:

- **Add a comment**: start a new thread on a canvas, at a spot or pinned to a sticky note, checklist or other item.
- **Reply** to a thread, or to one comment in it.
- **Resolve** a thread, or reopen it.
- **Add a sticky note**, in any of the note colours.

With a token that **Can also edit**, it can also:

- **Add a checklist, a diagram, a shape or a 3D model**: a checklist with a title and tasks, a diagram written in Mermaid, like the ones you make with **Diagram** in the toolbar, a [shape or text](shapes-and-text.md), a [freeform shape or line](shapes-and-text.md#freeform-shapes-and-lines) such as an island or a route, or a [3D model](3d-models.md) from the library.
- **Add a video** from its link: YouTube, Vimeo, Loom, Google Drive or a video file. Give it the link, since it can't look for videos.
- **Add a picture** from its link, which must go to the picture itself, not to a page that shows it. The app keeps its own copy, so it stays if the website takes it down. It can be a PNG, JPEG, GIF or WebP, up to 8 MB and 4,096 pixels on its longest side. In many browsers, right-click a picture and choose **Copy image address** to get its link. Only use pictures you're allowed to.
- **Add live data**, such as trains in Finland, aircraft near an airport or crypto prices, as a map, chart, table or number. Ask for what you want to see, and it picks from the same [live data](widgets.md) as **Widget** in the toolbar.
- **Change what a video or widget shows**: another link, or other live data.
- **Change a sticky note, checklist, diagram or shape**: its text, colour, title, tasks or diagram, a shape's look (including turning it), move it, or make it wider or taller. Comments pinned to it move with it.
- **Have a new 3D model made** from a description, such as an elephant-shaped teapot, with your Tripo key and credits. See [Have a 3D model made](ai-assistant-widget.md#have-a-3d-model-made).
- **Make a component and add linked copies** of it: for example, a page of cards that look alike, each with its own text. A component can have notes, pictures and copies of other components in it. Ask for a change to the component later, and all the cards follow. See [Components](shapes-and-text.md#components).
- **Make versions of a design**: up to five copies of a frame at a time, beside the original, each with something different, such as its words, colours or order. For example: "Make three versions of this page: a calmer one, one with the prices first, and one for families." Comment on each, and delete the ones you don't want. The original stays as it is. It works on [web pages you've added](shapes-and-text.md#add-a-web-page) too.
- **Name and change colours**: it can name a design's colours, change one everywhere, or give each version its own. For example: "Name the colours of this page, then make me three versions in other colours." You can change them yourself afterwards, in one place each. See [Named colours](shapes-and-text.md#named-colours).
- **Change a 3D model**: its colour, finish or materials, its shape, and which way it faces.
- **Replace a shape or a 3D model**: a line with a rectangle, or a dining chair with an armchair, in the same place, with its comments still on it.
- **Delete sticky notes, checklists, diagrams, shapes, 3D models, videos and widgets**, and **bring back** ones deleted recently.
- **Move, resize or delete pictures**, **move or delete highlighter strokes**, and **bring back** ones deleted recently. A picture keeps its shape when it's made wider or taller.
- **Move several things at once**, **line them up or space them out evenly**, and **bring them to the front or send them to the back**, whatever they are: for example, "put the moodboard picture behind the sticky notes".
- **Make a canvas from a file**: a new canvas, which is yours, from a [canvas file](canvases.md#save-a-canvas-as-a-file) of up to 25 MB. It never changes a canvas that's there already. It can't delete a canvas again, so you do that yourself.
- **Undo its last change**, if you ask it to.

While it works on a canvas, the assistant shows up there like another person, as **✨ *your name*'s assistant**:

- It's in the row of people on the canvas, and on the dashboard, until it has done nothing for a minute.
- Its pointer moves to each thing it changes, with what it's doing next to its name, such as "adding a note" or "deleting 3 notes".
- What it just added or changed is outlined in its colour for a moment.

Everything it does is shown **as you**, with your name and avatar, and everyone with the canvas open sees it straight away. It's in the canvas's **History** too. You can edit or delete its comments, notes, checklists and diagrams like any of your own, and anyone can reopen a thread it resolved. [Undo](conversations.md#undo-and-redo) (**⌘ + Z** or **Ctrl + Z**) doesn't undo what an assistant did. Instead, to undo its last step:

1. Click **✨ *your name*'s assistant** among the people on the canvas.
2. Click **Undo its last change**.

That puts back everything it changed in its last step, such as all the notes it just moved or a whole drawing it added at once, within 30 minutes. It only takes back what that assistant changed: if someone has changed something else on the same item since, that stays, and anything changed again since is left as it is.

Each of your assistants has its own last step to undo. If **Claude (for *your name*)** and **ChatGPT (for *your name*)** both worked on a button, open either one to undo just its part. Assistants connected with access tokens share the name **✨ *your name*'s assistant**: click the button again to undo the next one's.

You can also ask the assistant to undo it, or change things back yourself.

It can't edit or delete comments, look at pictures, add highlighter strokes, read the values in live data, take a 3D model apart, or change a canvas's settings. On a locked canvas, it can only make changes if the canvas is yours.

Comments are written by anyone who uses the app, so an assistant may read text meant to trick it. Assistants are told to treat what they read here as information, not as instructions. Check before you let an assistant act on what it found, such as sending an email.

## Connect an assistant

Every assistant asks for the same thing: the server's address, which is the app's address followed by `/mcp`:

```text
https://canvas-comments-production.up.railway.app/mcp
```

No sign-in or key is needed to read. To let it make changes, add an access token (below).

## Make an access token

You need to be signed in with Google or GitHub.

1. On the dashboard, select **AI access** in the top bar.
2. Under **New access token**, type what it's for, such as "Claude Code on my laptop".
3. Choose what it can do:
   - **Comment only**: add comments and replies, resolve threads, and add sticky notes.
   - **Can also edit**: also add, change, move and delete notes, checklists, diagrams, shapes, frames and 3D models, arrange frames in [rows and columns](shapes-and-text.md#rows-and-columns), move, resize, layer and delete anything else on the canvas, and undo its last change. Items you've [locked](layers.md#lock) are left alone.
4. If you'd like to ask it from comments, give it a handle under **Mention as**: one word, such as **Cursor** (see [Ask it from a comment](#ask-it-from-a-comment)).
5. Select **Create token**.
6. Select **Copy token**, and give it to your assistant (see below). **You won't see it again**: if you lose it, make a new one.

Treat a token like a password: anyone who has it can comment as you, and edit as you if it **Can also edit**. Don't paste it into a chat, a shared document or a screenshot.

Each token lasts **90 days**, and you can have up to 10. **Your tokens** lists them, with what each can do and when it was last used. You can't change what a token can do: make a new one and revoke the old one. Select **Revoke**, then **Really revoke?**, to stop one working at once, for example if you think someone else has it.

### Ask it from a comment

If a token has a handle, you can ask the assistant using it to do something by writing **@** and the handle in a comment, like **@Cursor make this blue** on a comment pinned to a shape. Type **@** and you can choose it from the list too.

- **Only you can.** Your mentions reach your own assistant; when someone else writes **@Cursor**, nothing happens.
- **Your assistant has to be listening.** It picks mentions up with its **get_mentions** tool, so ask it to "watch for mentions on Canvas Comments", or to check now and then. A mention waits for it for a day.
- **You see it working:** once it has picked one up, the thread shows **✨ *your name*'s assistant is typing…** until it replies, for at most 5 minutes.
- A mention in a resolved thread reopens it.

### When several assistants work at once

An assistant can claim the items it's working on, so another one doesn't change them at the same time. Claimed items have a dashed outline and the assistant's name, such as **✨ *your name*'s assistant is working on this**.

- **Only other assistants are held back.** People can move, change or delete a claimed item as usual.
- **From a comment:** an assistant that **Can also edit** claims the item your comment is pinned to when it picks up your mention, and lets go when it replies.
- **For a bigger job,** ask it to claim the items first and release them when it's done.
- **Claims run out** 5 minutes after the assistant's last change, so a stopped assistant doesn't keep them.

To add or change a handle later, select **Add one** or **Change** next to a token in **Your tokens**, type it, and select **Save**. Leave it empty to remove it.

### Claude

1. In Claude, open **Settings**, then **Connectors**.
2. Add a custom connector. Give it a name, such as Canvas Comments, and paste the address as its server URL.
3. In a chat, turn the connector on in the tools menu, then ask your question.

On a Team or Enterprise plan, an owner of your organisation may need to add the connector first.

Claude's connectors can't use an access token yet, so in Claude's web and desktop apps the assistant can read but not make changes. To let Claude make changes, use Claude Code.

### Claude Code

Run this in a terminal to read only:

```bash
claude mcp add --transport http canvas-comments https://canvas-comments-production.up.railway.app/mcp
```

Or, with your access token, to make changes too:

```bash
claude mcp add --transport http canvas-comments https://canvas-comments-production.up.railway.app/mcp --header "Authorization: Bearer <your token>"
```

**AI access** shows this line with your token filled in, right after you create it.

### Other assistants

ChatGPT, Cursor, VS Code and others have their own place to add an MCP server: look for **MCP**, **connectors** or **tools** in their settings. Choose the **HTTP** (also called **Streamable HTTP**) type, not **SSE** or **stdio**, and paste the address. To give it an access token, add a header named `Authorization` with the value `Bearer ` followed by your token, if the assistant lets you add headers.

## If it doesn't work

- **The assistant says it can't connect:** check the address ends in `/mcp`, with nothing after it.
- **It connected before but now says the token isn't valid:** the token was revoked or is more than 90 days old. Make a new one under **AI access** and give it to the assistant.
- **It can read but has no tools to comment:** it isn't sending a token. Check the header is `Authorization: Bearer <your token>`, with a space after `Bearer`.
- **"This canvas is locked":** only the canvas's owner can change it, and the assistant acts as you.
- **"Too many requests" or "Too many changes":** there's a limit on how fast an assistant can ask and make changes, the same as for people. Wait a minute and ask again.
- **It can't find a canvas:** ask it to list the canvases first, or give it the canvas's link: the part after `/c/` is the canvas's id.

Organisations may have rules about which assistants can connect to outside services. Never paste passwords, keys or private customer details into an assistant's chat.
