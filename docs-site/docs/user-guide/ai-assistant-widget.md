---
title: Ask AI about a canvas
sidebar_label: Ask AI about a canvas
---

# Ask AI about a canvas

The **AI assistant** is a panel beside your canvas where you ask Claude, ChatGPT, Gemini or another model about what's on it. It stays in place while you move around and zoom. For example:

- "What did we decide about the launch date?"
- "Which questions are still open?"
- "Summarise the sticky notes."
- "Turn the checklist into a plan for next week."
- "Add a sticky note for each open question, in a row under the checklist."
- "Draw a flowchart of the sign-up steps."
- "Create a 3D model of an elephant-shaped teapot."

Everyone on the canvas sees the conversation: who asked each question, and the answers. It answers with **your own API key** for the AI service, so you pay the service for what you ask, not Canvas Comments. Some servers also have [a model of their own](#ask-the-servers-own-model), which needs no key.

To connect an AI assistant you already use, such as Claude or Cursor, to your canvases instead, see [Use it from an AI assistant](ai-assistants.md).

## Before you start

You need to:

1. **[Sign in](index.md#sign-in-with-google-or-github)** with Google or GitHub.
2. **Add an API key** for the service you want to ask: on the dashboard, select **API keys**.

In **API keys**, there's a row for each service: **Anthropic** (Claude), **OpenAI** (ChatGPT), **Google** (Gemini) and **OpenRouter**. OpenRouter is one key for models from many companies, including cheap open models such as DeepSeek and Qwen. Each has a link to where you make a key. Paste your key and select **Add key**. The key is checked with the service before it's kept, so a mistyped key is turned away at once.

- **Your key stays private.** It's kept encrypted, and it's never shown again, not even to you: you see only its last four characters. To change it, select **Replace**; to stop using it, select **Remove**, then **Really remove?**.
- **Use a personal key**, ideally with a spending limit set at the service. Don't use a key shared with your team, or one used for anything in production.
- **What's sent:** each question sends the canvas's comments (with who wrote them), sticky notes, checklists, diagrams, and the names of its videos, pictures and widgets to the service (not the pictures themselves). When it uses its tools, it's sent more of the same, such as where items are. Don't ask about a canvas holding anything you wouldn't send to that service.

There's also a row for **Tripo**, a service that makes 3D models. You only need it to [have new 3D models made](#have-a-3d-model-made); it doesn't answer questions.

### Choose a model

Each key starts on its service's cheapest model, such as **Claude Haiku 5.5**, which is fine for most questions and changes. Once you've added a key, choose another under **Model** in its row for harder questions. The list shows each model's price, in US dollars per million tokens sent and received: a question about a busy canvas sends a few thousand tokens. Your choice is kept, also if you replace the key, and only your own questions use it.

For OpenRouter, choose **Other model…** to use any model on [OpenRouter's list](https://openrouter.ai/models?supported_parameters=tools) that can use tools: type its id, such as `deepseek/deepseek-v4.1-flash`, and select **Use it**.

If **API keys** isn't on your dashboard, the server isn't set up to keep keys: ask whoever runs it.

## Ask the server's own model

If **Ollama** is in the list of services at the top left of the panel, whoever runs the server has set up an AI model on a computer of theirs. You need no key and pay nothing. You may need to sign in.

- **What's sent** goes to that computer, not to an AI company.
- **It can be slower,** by a minute or more, especially for the first question in a while.
- **Smaller models know less and make more mistakes.** Some can only answer questions: ask for a change, and it says that it can't.

In a comment, write **@Ollama**. There's no model to choose: under each answer is the one that wrote it.

## Open the assistant

Select **AI assistant** (the sparkle) under the toolbar, or press **A**. On a phone, it's above **Comments** at the bottom right. The panel opens at the bottom right of the canvas.

To close it, select **×**, press **A** again, or press **Escape** while you're in it. A question you've started writing is still there when you open it again. While the panel is closed, a dot on the button shows that a question is being answered.

Opening and closing it is only for you. The conversation is the canvas's: everyone who opens the panel there sees the same one.

## Ask a question

Type in **Ask Claude…** at the bottom of the panel, then press **Enter** or select **Ask**. **Shift + Enter** adds a new line. On a phone or tablet, **Enter** adds a new line and **Ask** sends.

Your question appears for everyone, followed by "Claude is answering" and your name. The answer arrives a few seconds later; a long one can take up to a minute. One question is answered at a time: while it's answering, nobody can ask another.

The assistant reads the canvas as it is when you ask, and remembers the conversation so far, so you can ask follow-up questions such as "And who raised that?".

Under each answer is the model that wrote it, such as **claude-haiku-5-5**. Hover over it to see whose key paid for it. Each person's questions are answered with the model they chose, so the models can differ.

## Ask it to change the canvas

The assistant can also make changes when you ask it to: add, change, move and delete sticky notes, checklists, diagrams, shapes, 3D models, videos, pictures and live data; move and delete highlights; add comments and replies, and resolve threads. For example, "Move the yellow notes into a row", "Replace the dining chair with an armchair in navy", "Send the photo behind the notes" "Show the trains in Finland on a map" or "Reply to Priya's question with the date we agreed".

- **It acts as you.** Its changes are made with your name, like your own, and appear in **History**. While it works, **Claude (for *your name*)** (or ChatGPT, Gemini or OpenRouter) shows on the canvas, pointing at each thing it changes.
- **Only this canvas,** and only when your question asks for a change. It won't delete anything you didn't clearly ask it to.
- **At most 25 steps per question.** For bigger jobs, ask in parts.
- **It says what it did.** The answer ends with a line such as "On this canvas, it added an item (3 times)."
- **To take back its last step,** click **Claude (for *your name*)** among the people on the canvas and select **Undo its last change** (see [Use it from an AI assistant](ai-assistants.md)).

On a locked canvas, it can only change things if the canvas is yours.

## Have a 3D model made

Ask for any object, and the assistant has a new 3D model of it made: "Create an elephant-shaped teapot", or "@Claude make a red vintage scooter" in a comment. If the [model library](3d-models.md#the-model-library) already has just what you asked for, it adds that instead.

You need two keys under **API keys**: one for the assistant you ask, and one for **Tripo**, which makes the model. Tripo charges credits for each model (about 40, or $0.40, in December 2026), and asks for none if it fails. It gets only the description the assistant writes for it, not the canvas.

1. Ask for the model. The more you say about its shape, materials and colours, the closer it gets.
2. A dashed box with the model's name appears on the canvas, for everyone, with how far along it is. It takes a few minutes. You can close the page: it carries on without you.
3. The finished model takes the box's place. See [Have a new model made](3d-models.md#have-a-new-model-made) for what you can change.

If it can't be made, the box says why, such as "Your Tripo account is out of credits". Delete the box and ask again.

You can have 3 models being made at once, and 20 in a day. Changing your mind while one is being made doesn't get the credits back: delete the box, or use **Undo its last change**.

## Ask in a comment

You don't need to open the panel to ask for help. Write **@Claude**, **@ChatGPT**, **@Gemini** or **@OpenRouter** (or **@Ollama**, or **@Llama**, if the server has it) in any comment or reply, and that assistant answers in the thread. It reads the thread and the item the comment is pinned to, so you can point at something and say what you want: "@Claude make this blue", or "@Gemini what's missing from this checklist?".

- **Without typing the name:** select the sparkle in the comment box, or press **Ctrl + I** (**⌘ + I** on a Mac). It puts in the name of an assistant you have a key for, such as **@Claude**. Without a key, it's **@Ollama** if the server has it. If you can't ask any, there's no sparkle.
- **With your key:** it answers with your own key for that service, so you need to be signed in, with a key under **API keys**. If you aren't, or don't have one, a red message tells you why (only you see it). Your comment is still posted.
- **It acts as you,** like the assistant in its panel: its changes have your name and appear in **History**, and **Undo its last change** takes back its last step, keeping what other assistants or people changed after it.
- **Everyone watches:** while it works, the thread shows **Claude (for *your name*) is typing…**, and its pointer, with the same name, moves to what it changes.
- **It marks what it's working on:** a dashed outline with **Claude (for *your name*) is working on this** shows on the item the comment is pinned to, and one on anything else it changes. An assistant that can only answer, as some **Ollama** models, marks nothing. Until it has answered, other AI assistants can't change those items. You and everyone else still can.
- **Its reply** comes from **Claude (for *your name*)**, or ChatGPT, Gemini or OpenRouter, under your comment, and says what it changed. You can delete it; nobody can edit it.
- **Take it all back:** select **Undo changes** under its reply, within 30 minutes. That undoes everything it changed for that answer, however many steps it took. What others changed since stays, and so do comments. Only you see it, for your own assistants, and only if the answer changed something. It can't be redone, so ask again if you change your mind.
- **In a resolved thread,** mentioning an assistant reopens the thread, in your name, since you're asking for more work on it.
- **Choose from a list:** type **@** in a comment box, and a list shows the assistants you can ask, then the people on the canvas, and those who have commented there before. Keep typing to narrow it, use the arrow keys and **Enter** (or **Tab**), or click or tap a name. **Escape** closes the list and keeps what you wrote.
- **Stop it:** while your assistant is working in a thread, **Stop** shows next to "Claude (for *your name*) is typing…". It stops at once and doesn't reply, and any other assistants of yours waiting in that thread are dropped too. Anything it already changed stays, and **Undo its last change** takes it back. Only you see **Stop** for your own assistant.
- **Ask several at once:** they take turns, in the order you name them, and each reads the replies before its own. For example, "@Claude suggest a title, @ChatGPT check the spelling". While one works, the thread shows who comes after it: **Next: ChatGPT**. A mention in a thread where an assistant is already working waits its turn too. Your assistants can work in two threads at once.
- **They can pass work on:** ask for it, as in "@Claude draft this, then ask Gemini what's missing", and the first one mentions the other in its reply, which then takes a turn with your key for it. This can happen at most three times in a row.
- Mentions of their names show in blue in comments, and so do people's. A person you name sees that [something is new for them](finding-and-resolving.md#whats-new-for-you). Editing a comment doesn't ask again.

Names starting with ✨, and names like **Claude (for Ada)**, are kept for assistants, so nobody can choose one as their username.

## Choose who answers

At the top left of the panel, choose **Claude (Anthropic)**, **ChatGPT (OpenAI)**, **Gemini (Google)** or **OpenRouter**, or **Ollama** if the server has it. Everyone sees the change, and each person asks with their own key for the chosen service.

If you don't have a key for it, the assistant says so, with **Add a key**, which opens **API keys**.

## If something goes wrong

Problems show in red in the conversation, for everyone:

- **"… refused the API key"**: the key was revoked or has expired. Replace it in **API keys**.
- **"… is turning the key's requests away"**: you've hit the service's rate limit, or your account has run out of credit. Try again later, or check your account with the service.
- **"… declined to answer that"**: the service wouldn't answer the question. Ask in another way.

- **"Couldn't reach Ollama"**, or anything else about Ollama: tell whoever runs the server.

Under the question box, you might see why you can't ask, such as needing to sign in.

## Clear the conversation

**Clear** at the top right empties the conversation for everyone. Select it twice: the second time says **Really clear?**. Clearing can't be undone, and neither can asking or changing the service. [History](canvases.md#see-a-canvass-history) shows who asked what, and who cleared it.

## Canvases from before the panel

Assistants used to be boxes on the canvas, and a canvas could have several. They're no longer on the canvas, but nothing they said is lost: open the panel, and if there was more than one conversation, choose between them in the list at its top. Comments pinned to an assistant stay where they were.
