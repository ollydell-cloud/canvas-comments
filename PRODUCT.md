# Product

What Canvas Comments is, who it's for, what matters now and what it won't do. Read it before deciding *what* to build, or how something should behave. How the code works is in the [technical docs](docs-site/docs/technical/index.md), why it's that way is in [`DECISIONS.md`](DECISIONS.md), and how to use the app is in the [user guide](docs-site/docs/user-guide/index.md).

## In one sentence

A shared canvas where people and AI assistants work together live: they talk in comments pinned to the work, and either can change what's on it.

It began as a one-afternoon interview assignment for realtime comments, and has grown as a portfolio project since. The comments are still the heart of it.

## Who it's for

- **Small groups looking at the same thing,** such as a design, a plan or a sketch, who want to point at it rather than describe it.
- **People who work with AI assistants,** and want them where the team already is: visible, steered by a comment, and easy to undo.
- **People judging the work itself:** it's also a portfolio, so the live app, the docs and the recorded decisions are part of the product.

Nobody needs an account or any instructions to join: open a link, type a name, and take part.

## What makes it different

**You ask an assistant the way you ask a colleague:** pin a comment to something and say what you want. It knows what you're pointing at, everyone sees it work, it replies in the thread with what it did, and you can undo that.

## Principles

When two good options compete, these decide.

1. **Everyone sees the same thing, live.** A change that others only see after a reload isn't finished.
2. **People come first.** An assistant never holds a person back, undoing its work leaves what people have changed since, and it's bound by the same locks and limits as a person.
3. **Assistants work in the open.** They act for a named person, with that person's key or token, and show on the canvas while they work.
4. **What's done on a canvas can be taken back.** Undo covers your own changes, not other people's. What can't be undone, such as deleting a canvas, asks first.
5. **Comments stay with what they're about.** A pin moves with its item, whatever moved it.
6. **Small steps that are useful by themselves,** each tried in a real browser as two people, for reading and commenting on a phone, and in light and dark.
7. **Plain words.** The interface and the user guide are written for people who don't write code.

## What matters now

| | Goal | Where it stands |
|---|---|---|
| 1 | **Assistants that change the canvas** | Built: they add, change, arrange and delete items, and show while they work |
| 2 | **Comments as the way to steer them** | Built: mention an assistant, or your own agent, in a thread. A dot on the canvas, and a number on the dashboard, show what's new for you, such as its answer |
| 3 | **Several assistants at once** | Mostly: they take turns in a thread, hand over, and claim the items they're working on. Splitting one job between several was built, tried and taken out: it wasn't faster (`DECISIONS.md`, 169) |
| 4 | **Drawing and layout** | Mostly: shapes, text, frames, rows and columns, a pen, layers and components are built. **Next:** what people ask for once they use components |
| 5 | **A canvas as a file** | Mostly: people and their assistants can save a whole canvas as one file, and make a new one from it. **Next,** if people keep canvases in Git: opening a file into the canvas it came from |
| 6 | **Designs to and from code** | Started: people can save a frame as a web page, and assistants can read it as one. A page can be added as editable items with its own names for its colours, by its address, from a file or as code, and assistants can make versions of a design to compare. SVG logos and icons become shapes to edit. Next, if people ask: pages behind a sign-in |
| 7 | **Thousands of items** | Not started, and not needed until canvases get that big |

**Built, but not proven in real use:** the newest assistant tools, such as laying out frames, drawing curves and making 3D models, have mostly been tested with stand-ins for the AI services. Reading and commenting on a phone hasn't been tried on a real iPhone, nor drawing on a real iPad.

## What it won't do

- **Hold anything private,** for now. Everyone who can open the app can open every canvas, so say so wherever it matters. Private canvases come if people use it for real work.
- **Pay for people's AI.** Each person uses their own key, which nobody else can see or use. Whoever runs the server can offer everyone a model on a computer of their own (Ollama).
- **Let an assistant act for someone who didn't ask.** Only you can mention your own agent, and a mention uses the writer's key.
- **Replace a full design tool.** Drawing is there to talk about and to build on together, and stops after components.
- **Host videos.** They're links, played from their own sites.
- **Change a canvas on a phone,** for now. The screen is too small: there, people read, comment and ask assistants.
- **Run on more than one server,** for now. State is in memory.

## Words we use

Use these in the interface, the docs and the code, with one meaning each.

| Word | Meaning |
|---|---|
| **Canvas** | One shared, endless surface with its own link. Whoever makes it owns it, and can lock or delete it |
| **Item** | Anything placed on a canvas: a sticky note, checklist, diagram, shape, picture, video, widget, 3D model or highlighter stroke |
| **Thread** | A comment and its replies. Its **pin** is where it sits on the canvas, or the item it's about |
| **Frame** | A titled box that holds the items lying inside it, and can arrange them in a row or column |
| **Component** | A frame that's reused: its linked copies change when it does |
| **Named colour** | A colour with a name, such as “Brand”: change it, and all that uses it changes. Not "variable" or "token" |
| **Linked copy** | A copy that follows its component, apart from words, colours and a width of its own. Not "instance" |
| **Widget** | An item that shows live data, from a **feed** |
| **Assistant** | An AI that takes part. Claude, ChatGPT, Gemini and OpenRouter are built in, and answer with the asker's own key. So is Ollama, where the server has one, without a key |
| **Agent** | A person's own AI tool, such as Claude Code or Cursor, connected from outside with an access token |
| **Mention** | `@` and a name in a comment, which asks that assistant or agent to act |
| **Claim** | An item an assistant is working on, which other assistants leave alone |
| **Robot user** | A pretend person that moves, types and replies, for demos. Not an AI |

## Keeping this page right

Update it when a goal is finished, starts or changes place, or when a new word appears in the interface. Keep it to about a page: plans for one feature belong with that feature, and reasons in `DECISIONS.md`.
