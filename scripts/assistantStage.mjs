// The stage for the demo video and the website's picture of an assistant (readme-demo.mjs, site-images.mjs): a poster that
// three pretend people are working on, and @Claude, asked in a comment, changing it. Everything the app does is real: the
// comment, the tools, what they change, undo. Only what Claude says and which tools it calls are written here (`SCRIPT`),
// by a stand-in for Anthropic's API on this computer. Never touches real data, and needs no key.
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import http from "node:http";
import { join } from "node:path";
import { ApiKeyStore } from "../dist/node/server/apiKeys.js";
import { SESSION_COOKIE, sign } from "../dist/node/server/auth.js";
import { PEOPLE, serve, wait } from "./readmeStage.mjs";

const ACCOUNT = "github:priya";
const NIGHT = "#1b1f3b";
const LAMP = "#ffd166";

/** What Priya asks for. */
export const ASK = "@Claude can this feel more like night? And make the title bigger.";
const ANSWER = "Done: a dark blue sky behind it, lamp-yellow for the title and the button, and the title a third bigger. Undo changes takes it back.";

/** A reply of the stand-in's, as Anthropic streams it. */
function stream(res, content, stop_reason) {
  const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  res.writeHead(200, { "content-type": "text/event-stream" });
  const usage = { input_tokens: 1, output_tokens: 1 };
  send("message_start", { message: { id: "msg", type: "message", role: "assistant", model: "stand-in", content: [], stop_reason: null, usage } });
  content.forEach((block, index) => {
    const text = block.type === "text";
    send("content_block_start", { index, content_block: text ? { type: "text", text: "" } : { ...block, input: {} } });
    send("content_block_delta", {
      index,
      delta: text ? { type: "text_delta", text: block.text } : { type: "input_json_delta", partial_json: JSON.stringify(block.input) },
    });
    send("content_block_stop", { index });
  });
  send("message_delta", { delta: { stop_reason }, usage });
  send("message_stop", {});
  res.end();
}

export async function assistantStage(port) {
  /** What Claude does, a turn at a time, each after a pause: set once the poster is there. */
  let script = [];
  const ai = http.createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", async () => {
      const { messages } = JSON.parse(body);
      const failed = messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).find((c) => c.is_error);
      if (failed) throw new Error(`Claude's part of the script doesn't work any more: ${failed.content}`);
      const turn = messages.filter((m) => m.role === "assistant").length;
      const { after, calls, text } = script[turn];
      await wait(after);
      const content = calls ? calls.map((input, i) => ({ type: "tool_use", id: `t${turn}-${i}`, name: "update_item", input })) : [{ type: "text", text }];
      stream(res, content, calls ? "tool_use" : "end_turn");
    });
  });
  await new Promise((r) => ai.listen(0, "127.0.0.1", r));

  const secrets = { SESSION_SECRET: randomBytes(32).toString("hex"), KEYS_SECRET: randomBytes(32).toString("hex") };
  const { base, canvases, person } = await serve(port, [["Night market poster", "blank", "Maya", 20]], {
    args: ["--import", "./scripts/assistantStandIn.mjs"],
    env: { ...secrets, IP_LOCATION: "off", AI_STAND_IN: `http://127.0.0.1:${ai.address().port}` },
    async fill(dir) {
      const at = new Date().toISOString();
      writeFileSync(
        join(dir, "accounts.json"),
        JSON.stringify([{ id: ACCOUNT, provider: "github", name: "Priya", picture: null, createdAt: at, lastSignInAt: at }]),
      );
      mkdirSync(join(dir, "secrets"));
      const keys = new ApiKeyStore(join(dir, "secrets", "api-keys.json"), secrets.KEYS_SECRET);
      keys.set(ACCOUNT, "anthropic", "a made-up key");
      await keys.flush();
    },
  });
  const canvas = canvases[0];
  const [maya, jonas] = [await person("Maya", canvas.id), await person("Jonas", canvas.id)];

  const ink = "#3b2f2f";
  const shape = (shapeType, x, y, w, h, text, more) => ({
    type: "shape.create",
    shapeType,
    x,
    y,
    w,
    h,
    text,
    stroke: null,
    align: "left",
    textColor: ink,
    ...more,
  });
  const { items } = await maya.ask({
    type: "items.create",
    items: [
      shape("frame", -210, -290, 420, 560, "Poster", { fill: "#fdf3e3", radius: 12 }),
      shape("ellipse", 60, -250, 100, 100, "", { fill: "#f4c9a0" }),
      shape("text", -170, -120, 340, 110, "Autumn night market", { fontSize: 36, fontWeight: 700 }),
      shape("text", -170, 20, 340, 64, "Hot soup, lanterns and forty stalls by the harbour.", { fontSize: 20 }),
      shape("text", -170, 104, 340, 32, "Friday 9 October, 18 to 23", { fontSize: 20, fontWeight: 700 }),
      shape("rect", -170, 176, 180, 52, "Book a stall", { fill: "#c8553d", textColor: "#ffffff", fontSize: 18, fontWeight: 700, align: "center", radius: 26 }),
    ],
  });
  const [poster, moon, title, about, date, button] = items.map(({ item }) => item.id);
  for (const [who, y, color, text] of [
    [maya, -290, "yellow", "Printed at A2, so keep the words few."],
    [jonas, -60, "blue", "Lanterns from last year are in the shared folder."],
  ]) {
    const { note } = await who.ask({ type: "note.create", x: 300, y, color });
    await who.ask({ type: "note.update", noteId: note.id, text });
  }

  const change = (itemId, style, more) => ({ canvasId: canvas.id, itemId, style, ...more });
  const white = { textColor: "#ffffff" };
  script = [
    { after: 1700, calls: [change(poster, { fill: NIGHT }), change(title, { textColor: LAMP }), change(about, white), change(date, white)] },
    { after: 700, calls: [change(title, { fontSize: 48 }, { x: -170, y: -136, h: 126 })] },
    { after: 700, calls: [change(moon, { fill: LAMP }), change(button, { fill: LAMP, textColor: NIGHT })] },
    { after: 900, text: ANSWER },
  ];

  return {
    base,
    canvas,
    maya,
    jonas,
    poster,
    close() {
      for (const p of [maya, jonas]) p.ws.close();
      ai.close();
    },
    /** The canvas in a page signed in as Priya, in Panel view, or with `view` "pinned". */
    async page(browser, theme, { view = "panel", ...options }) {
      const ctx = await browser.newContext({ colorScheme: theme, ...options });
      await ctx.addCookies([{ name: SESSION_COOKIE, value: sign({ a: ACCOUNT }, secrets.SESSION_SECRET, 3_600_000), url: base }]);
      await ctx.addInitScript(
        ([t, color, v]) => {
          localStorage.setItem("canvas-comments:avatar-color", color);
          localStorage.setItem("canvas-comments:theme", t);
          localStorage.setItem("canvas-comments:view", v);
        },
        [theme, PEOPLE.Priya, view],
      );
      const page = await ctx.newPage();
      await page.goto(`${base}/c/${canvas.id}`);
      await page.getByRole("button", { name: "Map", exact: true }).click(); // it would cover the poster's corner
      await page.getByRole("toolbar", { name: "Canvas tools" }).waitFor();
      return page;
    },
  };
}
