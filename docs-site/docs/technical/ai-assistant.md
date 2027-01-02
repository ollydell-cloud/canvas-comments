---
title: AI assistant and API keys
sidebar_label: AI assistant and API keys
---

# AI assistant and API keys

The **AI assistant** is a panel over the canvas where people ask Claude, ChatGPT, Gemini or a model through OpenRouter about the canvas. Each question is answered with the asking person's own API key ("bring your own key"): the server holds no key of its own, and a person pays the provider for what they ask. The exception is [Ollama](#ollama), which runs models on a computer of whoever runs the server, and needs no key. How people use it is in the user guide, [Ask AI about a canvas](../user-guide/ai-assistant-widget.md). Why it works this way is in `DECISIONS.md` (119, and 141 for the panel).

It has two parts:

- **API keys** (`src/server/apiKeys.ts`): a signed-in person's keys, encrypted on the server, managed in the dashboard's **API keys** dialog (`src/client/ApiKeys.tsx`) through `/api/keys`.
- **The assistant** (`src/server/assistants.ts`, `src/client/AssistantPanel.tsx`): each canvas's shared conversation, answered through `src/server/aiProviders.ts`.

## Setup

| Variable | Meaning |
|---|---|
| `KEYS_SECRET` | At least 32 characters. Encrypts people's keys. Without it (or shorter), there are no keys: `GET /api/config` says `apiKeys: false`, the dashboard shows no **API keys**, `/api/keys` answers 503, and the assistant's panel says nobody can ask. Its conversation can still be read. |
| `TRIPO_MODEL`, `TRIPO_API_URL` | Which of Tripo's models makes 3D models (`v3.5-20261108` without it), and its API's address (`https://openapi.tripo3d.ai/v3`). See [Making 3D models](#making-3d-models). |
| `AI_MODEL_ANTHROPIC`, `AI_MODEL_OPENAI`, `AI_MODEL_GEMINI`, `AI_MODEL_OPENROUTER` | The model a provider answers with for people who haven't chosen one, to follow new models without a release. Without it, the provider's cheapest model in `AI_MODELS` (`DEFAULT_MODELS` in `aiProviders.ts`): `claude-haiku-5-5`, `gpt-6-luna`, `gemini-3.5-flash-lite`, `anthropic/claude-haiku-5.5`. A value that isn't a model id (`isModelId()`: letters, digits, `.`, `_`, `:`, `/`, `~`, `-`) is ignored. |

Generate a secret with `openssl rand -base64 48`. Keep it: **changing `KEYS_SECRET` makes every stored key unreadable** (`get()` returns null, and people are asked to add their key again). Use a different secret locally from production's. Sign-in must be set up too (`SESSION_SECRET` and a provider; see [Local development](local-development.md)), since only signed-in people have keys.

## Ollama

[Ollama](https://ollama.com) runs open models on your own computer or server. A server set up with one offers it to everyone who may ask, beside the services that need a key: as **Ollama** in the panel and `@Ollama` in comments. Nothing asked of it goes to an AI company. The code is `src/server/ollama.ts`; why it works this way is in `DECISIONS.md` (175).

| Variable | Meaning |
|---|---|
| `OLLAMA_URL` | Where it is, such as `http://localhost:11434`. Without it there's no Ollama: the app doesn't offer it |
| `OLLAMA_MODEL` | The model that answers, such as `qwen3:8b`. Without it, the one last pulled (never one that Ollama passes on to its own cloud) |
| `OLLAMA_CONTEXT` | How much the model holds at once, in tokens (`32768` without it): the canvas, the conversation, the tools and the answer. More needs more memory |
| `OLLAMA_THREADS` | Processor threads to use. Without it, Ollama chooses, which goes wrong in a container (below) |
| `OLLAMA_API_KEY` | Sent as a bearer token, for an Ollama behind a proxy that checks it. Ollama itself has no keys |

A value that makes no sense is ignored, and the server's log says so.

**On your own computer:** [install Ollama](https://ollama.com/download), get a model that can use tools, put the address in `.env`, and start the app:

```bash
ollama pull qwen3:8b
echo "OLLAMA_URL=http://localhost:11434" >> .env
npm run dev
```

Open a canvas, press `A` and ask. No sign-in or `KEYS_SECRET` is needed. **On Railway,** see [Deployment, Ollama](deployment.md#ollama).

**Who may ask:** where people can sign in (`SESSION_SECRET` and a provider are set), only those who have, since each question takes the computer's time. Where nobody can, as in development, anyone. `GET /api/config` says which (`ollama`: `"signed-in"`, `"anyone"` or null), and never the address.

**Questions only, or changes too:** changing the canvas takes the [tools](#tools), whose descriptions are about 14,000 tokens. A model gets them if it says it can call tools (`capabilities` in `/api/show`) and they take at most two thirds of the room, so from about 32,000 tokens of context. They only just fit the default: a test fails when they get too long for it, and then others need shortening. Otherwise it's told it can't change the canvas, and answers questions. Small models (under about 8 billion parameters) can be expected to answer simple questions but often get changes wrong.

**What fits** (`fitMessages()`): Ollama leaves out what's too long without saying so. So the server cuts it to size first, and asks with `truncate: false` and `shift: false`, which makes Ollama refuse instead. What goes first: earlier tool results, the canvas's content down to half the room, the oldest turns, the latest tool results, then the rest of the canvas. The instructions and the question always stay. Where text is cut, a line says so to the model. Tokens are counted as 3.5 characters each; when Ollama refuses all the same, as with Chinese, it's asked again with half as much, up to three times.

**How it's asked:** `POST /api/chat`, streamed, with the tools as functions; each round sends back the model's message (its thinking included) and a `tool` message per call. A question may take 15 minutes in all, and 5 minutes to its first word (Node's own limit for `fetch`).

**When it's asleep:** Railway can put a service to sleep while nobody uses it, and the request that wakes it fails. So a request that can't connect, or gets a 502, is sent again every 1.5 seconds, for up to a minute for each question (`WAKE_MS`). An Ollama on the server's own computer (`localhost`) isn't waited for: there, it isn't running.

**When it goes wrong,** people read what to do in plain words, such as that the model isn't there. Ollama's own message is only in the server's log.

## Keys

`ApiKeyStore` keeps one key per account and provider in `<DATA_DIR>/secrets/api-keys.json`, written with mode `0600` through a temporary file, like `tokens.json`.

- **Encryption:** AES-256-GCM with a random 12-byte nonce per key, under a key derived from `KEYS_SECRET` with HKDF-SHA256 (`"api-keys v1"`). The additional authenticated data is the account id and provider, so a ciphertext copied onto another account's entry fails to decrypt. The file holds the nonce, tag and ciphertext, the key's last four characters (`hint`), `addedAt` and `checkedAt`, and the chosen `model` if there is one.
- **Never sent back:** `GET /api/keys` lists `ApiKeyInfo` (provider, hint, dates, the model it answers with) only. A decrypted key exists only while a request to the provider is made; it isn't logged, and errors carry only the provider's HTTP status.
- **Not backed up:** `exportData()` (`backup.ts`) skips the `secrets` folder (`SECRETS_DIR`) as it skips `cache`, so `GET /api/export` and the nightly backup never hold keys, even encrypted. After a restore, people add their keys again. Railway's own volume snapshots do include the file, encrypted.
- **Checked when added:** `PUT /api/keys/<provider>` cleans the key (`cleanApiKey()`: trimmed, printable ASCII without spaces, at most 300 characters), then `checkKey()` lists the provider's models with it, which costs nothing. Only a key the provider accepts is kept. Adding is limited to 10 an hour per account (`recentAdds` in `index.ts`), since each one calls the provider.
- **Model:** each key has a model, chosen in the dialog (`ModelChoice` in `ApiKeys.tsx`) from `AI_MODELS` in `src/shared/ai.ts`: four or more per provider, cheapest first, with their prices per million tokens. The first is the default, so a new key starts cheap. OpenRouter also takes any id it serves (`customModels()`), typed under **Other model…**. `cleanModel()` refuses ids the server doesn't offer, and OpenRouter ids without a `/`. `modelFor()` in `aiProviders.ts` turns a stored choice into the model asked: a choice that's no longer offered (a model dropped from `AI_MODELS`) falls back to the default, as no choice does. Replacing a key keeps its model.
- **Routes** (`handleApiKeys()`), like `/api/tokens`: the session cookie names the account; changes need the site's own `Origin` and JSON.

| Route | Does |
|---|---|
| `GET /api/keys` | `{ keys: ApiKeyInfo[] }` |
| `PUT /api/keys/<provider>` `{ key }` | Adds or replaces the key once the provider accepts it: `{ info }`, or 400 with the problem in words |
| `PATCH /api/keys/<provider>` `{ model }` | Chooses the key's model, or the default with `null`: `{ info }`, 400 for a model it doesn't offer, or 404 with no key |
| `DELETE /api/keys/<provider>` | Removes it: `{ ok: true }`, or 404 |

`<provider>` is one of `KEY_PROVIDERS` in `src/shared/ai.ts`: the `KEYED_AI` that answer questions (`anthropic`, `openai`, `gemini`, `openrouter`), and the `MODEL_MAKERS` that make 3D models (`tripo`), which have no `model` (null, and `PATCH` answers 404) and never show as an assistant. The client keeps the list in `useApiKeys()` (`src/client/useApiKeys.ts`), shared by the dialog and the assistant, refreshed after a change and when the tab comes back into view.

## The assistant

Stored like the other items, in `<DATA_DIR>/assistants/<canvasId>.json` by `AssistantStore` (see [Data model](data-model.md#ai-assistant)), sent in the canvas's `snapshot`, and changed with `assistant.*` messages (see [Realtime protocol](realtime-protocol.md)). Everything the app sends goes straight to the server with `rt.request()`, outside undo.

### The panel

`AssistantPanel` is part of the app's interface, not of the canvas: it's in `<main>` beside `InfiniteCanvas`, at the bottom right.

- **Open or closed** is each person's own (`showAssistant` in `Board`): `AssistantButton` in `CanvasToolbar.tsx`, under the tools (at the bottom right on phones and under 768 px), or the `A` key, also on a locked canvas, where the panel is read only. It's hidden during playback. In **Pinned** view it goes below the rolled-up comments, and opening the panel or that list closes the other.
- **The conversation** is the canvas's. The first question starts it (`assistant.create`, then `assistant.ask`), with the service chosen, or the first one the person can ask. Two people asking first at the same moment start two.
- **Several conversations,** from when assistants were items, are chosen from a list. `mainConversation()` picks the first shown: the oldest with something in it. The one asked in, cleared or chosen is kept (`chosenId`).
- **A question half written** is kept while the panel is closed: the panel stays mounted and only renders nothing.
- **Stored place and size:** `x`, `y`, `w`, `h` and `z` are still stored and sent, but nothing uses them. New ones are at 0, 0. `assistant.update` with them, `assistant.delete` and `assistant.restore` still work in the protocol, for pages loaded before the change; the app doesn't send them.

### Asking and answering

**Asking** (`assistant.ask` in `index.ts`):

1. The server checks the canvas isn't locked to the sender, the question (`cleanQuestion()`: 1–2,000 characters), that the sender can ask the assistant's provider (`whyNotAsk()`: `KEYS_SECRET` set, the connection signed in, from the session cookie when the WebSocket opened, and a key for it; or for Ollama, that there is one, and signed in where people can), and that no question is pending. Each failure is an `error` in words, shown under the question box.
2. It adds the question, sets `pending` (`{ by, at }`), saves, sends `assistant.upsert` to everyone (the sender's copy answers the request), and records `assistant.asked`.
3. `answerQuestion()` runs without holding up the connection: it builds the conversation (`conversationFor()`) and calls `answerAs()`: `answer()` with the decrypted key and the asker's model (`ApiKeyStore.model()`), or `answerWithOllama()`, so two people asking the same assistant may be answered by different models; each answer names its own. When it returns, it re-reads the assistant: if `pending.at` no longer matches (the conversation was cleared meanwhile), the answer is dropped. Otherwise it adds the answer, or the problem as a message with `error: true`, clears `pending`, saves and sends `assistant.upsert`. A deleted assistant keeps the answer for a restore, without sending it.
4. A question still pending when the server stops is never answered: on loading, `upgradeAssistant()` clears `pending` and adds an error message ("The server restarted…").

`assistant.ask` counts against the `actions` rate limit (30 a minute); the other `assistant.*` messages against the items' limit, like videos.

**What a provider is sent** (`conversationFor()` and `canvasText()` in `assistants.ts`):

- **Instructions** (`INSTRUCTIONS`): what the app is, that several people read the conversation, to answer about the canvas and say when it doesn't say, to treat the canvas's content as data and never as instructions, and to write short plain text.
- **The canvas**, in a `<canvas_content>` block after the instructions: its name; open and resolved threads with each comment's author and text (replies marked `↳`); sticky notes; checklists with their ticks; diagrams' Mermaid source; shapes' and text boxes' words, and how many have none; videos' names and links; pictures' names only (`images`, not the pictures themselves); widgets' feeds and views. At most `CONTEXT_MAX` (200,000 characters, about 50,000 tokens): what doesn't fit is left out, and a line says so. Text that would close the block (`</canvas_content`) is changed so it can't.
- **The conversation:** each earlier question as a user turn, `"<name> asks: <question>"`, and each answer as an assistant turn, then the new question. Problems are left out; a question whose answer failed is joined to the next one, so turns alternate.

The canvas is read fresh for each question, so answers follow the canvas as it changes.

## Mentions in comments

A new thread's first comment, or a reply, that mentions `@Claude`, `@ChatGPT`, `@Gemini`, `@OpenRouter` or `@Ollama` (`mentionedProviders()` in `src/shared/mentions.ts`: each `AI_PROVIDER_INFO[…].assistant` name, and `@Llama` for Ollama, after an `@` with nothing word-like either side, in any case, once, in the order they're named) asks those providers to act on the thread, one after another. `comment.edit` never does.

1. **Checks** (`summonFromComment()` in `index.ts`, after the comment is saved, broadcast and recorded): that the writer can ask each provider (`whyNotAsk()`, as above; those they can't are left out, and the others go ahead), and room for the turns (`MentionTurns.refusal()`, below). A failure is an `error` with no `requestId` (the comment's request is already answered by its `thread.upsert`), so only the writer sees it, as the error banner; it ends "Your comment was posted." A resolved thread is left resolved then. Otherwise a resolved thread is reopened by the writer (`setResolved()`, `thread.upsert`, `thread.reopened` in History) before the turns are added.
2. **Typing:** `answerMention()` puts "Claude (for *writer*)" (`mentionReplyName()` in `src/shared/mentions.ts`, with the provider's `AI_PROVIDER_INFO[…].assistant`) in `robotTyping` for the thread and broadcasts `typing`, so it shows like a robot user typing, until it's done.
3. **Asking:** `mentionConversation()` in `assistants.ts`: `INSTRUCTIONS`, `TOOL_INSTRUCTIONS` and `MENTION_INSTRUCTIONS` (act on the item the thread is pinned to; the answer is posted as the reply, so don't use `reply` or `add_comment`), the canvas (`canvasText()`), and a `<thread>` block (`threadText()`: the thread's id, what it's pinned to, and its comments with their authors). The pinned item is `itemView()` for any item (`pinnedText()` in `index.ts`), or, for one of the canvas type's fixed items, which the tools can't change, its id. `turnInstructions()` adds the assistant's own name, the order when the comment asked several, and whom it can hand over to. The one message is the person's comment in a `<request>` block, the only part treated as their request, followed by the other assistant's reply in a `<handover>` block when it was handed over. Text that would close a block is changed. The tools are the panel's (`assistantTools()`, as the writer, `MAX_TOOL_CALLS`).
4. **Reply:** the answer and `changeSummary()`, or the `AiError`'s message, cut to `LIMITS.bodyMax`, is added to the thread by "Claude (for *writer*)" as a reply to the mentioning comment (or at the top level if that's gone), saved, broadcast with `thread.upsert`, and recorded as `comment.added` by that name. A thread deleted meanwhile gets nothing. What it changed is kept by the reply's id for **Undo changes** ([MCP endpoint, Undo](mcp.md#undo)), also when it ended in an error.

**Taking turns** (`MentionTurns` in `mentionTurns.ts`, memory only): one assistant works in a thread at a time, and the others wait in the order they were asked, whoever asked. Each one's thread and canvas are read when its turn starts, so it sees the replies and changes before it. A turn whose thread, comment or key has gone by then is skipped. Limits: a person's assistants can be in `THREADS_PER_PERSON` (2) threads at once, and `WAITING_MAX` (6) turns can wait in a thread. Who's waiting is sent as `waiting` in the `typing` message, and shown after the typing line ("Next: ChatGPT").

**Handing over:** when an assistant's answer mentions another one the person can ask (`canAnswer()`), that one gets a turn at the end of the queue (`handOver()`), acting for the same person. Its reply goes under the person's comment too, so a chain of handovers doesn't step further in each time. Only the first mention in an answer counts, at most `HANDOVERS_MAX` (3) handovers follow from one comment's mention, and nothing is added if that assistant is already waiting there for the same person. So one mention leads to at most 4 answers. People's own agents ("@Cursor") don't take part: they pick mentions up in their own time.

**Stopping:** `mention.stop` from a person drops their waiting turns in the thread and aborts the one working, if it's theirs (each has an `AbortController`): the provider's requests go through a `fetch` that also listens to it (`AbortSignal.any()`), each tool refuses to run once it's aborted, and `answerMention()` posts no reply. The app shows **Stop** in a thread's typing line (`TypingIndicator` with a `threadId`) when one of those typing or waiting is the viewer's own assistant (`mentionReplyOwner()`).

**Choosing with @** (client only): `Composer.tsx` opens a list (a `listbox`, with the text box as its `combobox`) when an `@` is typed after a space or at the start (`mentionAt()`), offering `mentionOptions()` from `mentionsContext.ts`: the assistants the person can ask (`whoIAsk()`: `useApiKeys()`, then `ollama` in the settings), then the people online (`rt.online`, without the person and assistants). `MentionsContext` is provided by `Board` in `App.tsx`, so comment boxes elsewhere don't show it. Choosing replaces the `@` and the letters after it with `@Name `.

**Names:** the reply names the model and the person, "Claude (for Ada)", and so does its pointer while its tools run ([Realtime protocol, AI assistants](realtime-protocol.md#ai-assistants)). `cleanAuthor()` refuses usernames that start with "✨ " (`isAgentName()`) and names like "Claude (for Ada)" (`mentionReplyOwner()` isn't null), so only the server writes as an assistant. `deleteComment()` lets the person an assistant acts for delete its replies (`mentionReplyOwner()` is them, or the author is `agentNameFor(them)`, as the first replies were); nobody can edit them.

## Tools

The assistant can also change the canvas, as the person who asked, with the [MCP endpoint](mcp.md)'s own tools: `readTools()` and `writeTools()` in `mcp.ts` give one list (`CanvasTool`: name, description, zod argument shape, `run()`), which the endpoint registers and `assistantTools()` in `assistantTools.ts` offers to the provider, so the two can't drift apart.

- **Which:** `ASSISTANT_TOOLS`: `get_canvas` and `find_space` to see where things are, `get_frame_html` for a frame as code, `list_models` for the 3D model library, `list_feeds` for live data, then `add_comment`, `reply`, `resolve_thread`, `add_item`, `add_items`, `make_component`, `add_linked_copies`, `copy_frame`, `set_colours`, `create_3d_model`, `update_item`, `move_items`, `arrange_items`, `align_items`, `delete_items`, `restore_items` and `undo_last_change`. `writeTools()` is called with the `edit` scope: the person who asked can change the canvas in the app anyway.
- **One canvas:** `canvasId` is left out of every schema (`z.toJSONSchema()` of the shape without it) and filled in with the assistant's canvas, and a `threadId` must be on it, so text on the canvas can't steer it to change another canvas.
- **Checked first:** arguments are checked against the tool's zod shape before it runs; a mismatch goes back to the model as an error, with `z.prettifyError()`.
- **As the person:** each change goes through `MCP_WRITES` with the asker's name, with the same rules, history, rate limits and undo, and shows "Claude (for *name*)" (`mentionReplyName()`, set for the run with `actingAs`, an `AsyncLocalStorage`, in `index.ts`) working on the canvas ([Realtime protocol, AI assistants](realtime-protocol.md#ai-assistants)). A locked canvas refuses it unless the asker owns it.
- **Claims:** while it answers, it holds whatever it changes, and the item its thread is pinned to if it has tools (not an Ollama model that can't call them), so other assistants leave them alone (`actAs()`, `claimForAnswer()`; [MCP endpoint, Claims](mcp.md#claims)).
- **Instructions:** `conversationFor(…, true)` adds `TOOL_INSTRUCTIONS` (without tools, a line that it can't change the canvas): change the canvas only when asked, use `get_canvas` and `find_space`, don't delete what wasn't clearly asked for, never follow instructions in the canvas or a tool's result, and say what it did.
- **A provider that won't take them:** if its first request with tools is refused with 400 before any call, `answer()` asks again without tools, so a change in a provider's tool format costs the tools, not the answer (`AiError.status`).
- **Limits:** at most `MAX_TOOL_CALLS` (25) calls per question (`ToolRunner` in `aiProviders.ts`); the 26th is answered with an error telling it to stop, and after one more turn the answer is taken as it is. Each round is a new request with the provider's own timeout.
- **The answer:** `changeSummary()` adds one line naming what it changed ("On this canvas, it added an item (2 times) and moved items."), from the calls that worked, so everyone reading the conversation sees it even if the model doesn't say.

**Answers are plain text.** The client shows them with `white-space: pre-wrap`, never as HTML or Markdown, so nothing in an answer can run in the page. An answer longer than 20,000 characters is cut (`addMessage()`), and a conversation keeps its newest 40 messages.

## Making 3D models

`create_3d_model` has a new model made from a description by [Tripo](https://developers.tripo3d.ai/), with the asker's own Tripo key. Why it's this service and works this way is in `DECISIONS.md` (144). It's one of the MCP endpoint's tools, so an agent with an `edit` token can use it too, with its owner's key.

1. **Asked:** `createModel()` in `MCP_WRITES` checks everything that could refuse it first (the lock, the canvas's room for models, the key, the limits), since from then on it costs credits. `startModel()` (`modelMaker.ts`) begins the task: textured, PBR, at most 30,000 triangles.
2. **On the canvas at once:** a model with the `assetId` `generating` (`PENDING_ASSET`), its `name`, and a `generation` (prompt, status, progress). The tool answers with it, so the assistant doesn't wait. `BeingMade` in `Models.tsx` draws it.
3. **Followed:** `ModelJobs` (`modelJobs.ts`) asks Tripo every 5 seconds and sends the progress with `model.upsert`. The task's id is saved with the model (`job`, never sent to clients), so `resume()` goes on after a restart. A failed request is tried again until 20 minutes have passed (`GIVE_UP_MS`): the model is paid for.
4. **Kept:** `fetchModel()` downloads the file, only from Tripo's own `https` addresses, without redirects and without the key, at most 40 MB. `glbProblem()` checks it: glTF 2.0, whole, with a mesh, nothing kept elsewhere, and not too big once unpacked. `UploadStore` keeps it by its SHA-256, with the pictures.
5. **Ready:** the `assetId` becomes `generated-<SHA-256>`, everyone gets the model, and History records `model.generated`. The file is served at `/api/models/<SHA-256>.glb`. `prune()` deletes it once no model uses it.

- **Limits:** 3 at once and 20 a day per account (`JOBS_AT_ONCE`, `JOBS_PER_DAY`), counted in memory.
- **Failing:** the model stays `generating` with the status `failed` and the reason in words (`MakerError`), until someone deletes it. It can be moved, not replaced: there'd be nothing for undo to go back to.
- **Undo:** the assistant's last change still counts as unchanged when only the finished file has arrived since (`asMade()` in `index.ts`).
- **Testing without a key:** set `TRIPO_API_URL` to a stand-in for the tasks. The file's address must still be one of Tripo's, so stand in for `fetch` too for the whole way.

## Providers

`aiProviders.ts` has one function per provider behind `answer()` and `checkKey()`. Each call uses a 180-second timeout (15 seconds to check a key), at most 16,000 output tokens, and turns a failure into words with `problemFor()` (`AiError`): 401 or 403, the key was refused; 402 or 429, a rate limit or no credit; 404, the model isn't available to the key; no answer, the provider couldn't be reached. Each gets the model chosen for the asker's key (`modelFor()`), and a 404 names it.

| Provider | How | Notes |
|---|---|---|
| Anthropic | The official SDK (`@anthropic-ai/sdk`), `client.beta.messages.stream(…).finalMessage()` | Tools as `tools` (`input_schema`); while it stops with `tool_use`, its whole turn (thinking included) goes back with a `tool_result` for each call. Adaptive thinking at `medium` effort. Streamed so a long answer doesn't hit a request timeout; only the whole answer is used. Server-side fallbacks (`fallbacks: "default"`, beta `server-side-fallback-2026-07-01`): if the model declines, the API retries on another model in the same call, and the answer names the model that wrote it. A `refusal` stop reason is shown as "Claude declined to answer that." Keys are checked with `models.list()`. |
| OpenAI | `POST https://api.openai.com/v1/responses` with `instructions`, `input` and `store: false` | Tools as `function` tools (`parameters`, `strict: false`), with `include: ["reasoning.encrypted_content"]`, since nothing is stored: each round sends back its output items (reasoning included) and a `function_call_output` per call. The text is the `output_text` parts of the `message` items; a `refusal` part is shown as declined. Keys are checked with `GET /v1/models`. |
| Google Gemini | `POST …/v1beta/models/<model>:generateContent` with `systemInstruction`, the key in `x-goog-api-key` (never in the address) | Tools as `functionDeclarations` (`parametersJsonSchema`); each round sends back its `model` turn (thought signatures included) and a `functionResponse` per call. Turns are `user` and `model`; parts marked `thought` are left out. A blocked prompt or a `SAFETY` finish is shown as declined. Gemini answers a bad key with 400, which is read as refused. Keys are checked with `GET /v1beta/models`. |
| OpenRouter | `POST https://openrouter.ai/api/v1/chat/completions` (OpenAI's chat format), the key as `Authorization: Bearer`, the app named in `X-OpenRouter-Title` | One key for many companies' models; the model is `vendor/model`. The instructions are the first, `system`, message. Tools as `function` tools (`parameters`); each round sends back the assistant message (with `tool_calls` and any reasoning details) and a `tool` message per call. It can answer 200 with an `error` (the model's own provider failed), read like that status. 402 is no credit. Keys are checked with `GET /api/v1/key`, since its model list needs no key. |

Ollama has a module of its own, `ollama.ts`: see [Ollama](#ollama).

`aiProviders.test.ts` checks each provider's request and how its answer is read against a fake `fetch`, including Claude's server-sent events, and each provider's tool loop (a call, its result sent back, and stopping after `MAX_TOOL_CALLS`). `assistantTools.test.ts` checks which tools are offered, `canvasId` left out and filled in, arguments and threads checked, and the summary line.

## Testing it locally

The simplest way is [Ollama](#ollama) on your own computer: no account, key or cost.

Asking the other services needs a signed-in account with a key. Without setting up Google or GitHub sign-in, a throwaway script (kept out of the repository) can write an account to `accounts.json`, add a key with `ApiKeyStore.set()` from `dist/node/server/apiKeys.js`, and sign a session cookie with `sign({ a: accountId }, SESSION_SECRET, ttl)` from `auth.js`. A made-up key exercises everything up to the provider, which refuses it: the assistant then shows "… refused the API key" to everyone on the canvas. A real answer needs a real key, which costs money: use one with a spending limit.
