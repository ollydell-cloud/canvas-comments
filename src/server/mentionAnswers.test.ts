import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { Comment, Shape } from "../shared/protocol.js";
import { FakeAi, type Person, TestServer } from "./testkit.js";

/** Whole answers of an assistant mentioned in a comment, on a real server with a stand-in for the AI service. */
describe("an assistant asked in a comment", () => {
  let ai: FakeAi;
  let server: TestServer;
  let canvasId: string;
  let ada: Person;
  beforeAll(async () => {
    ai = await FakeAi.start();
    server = await TestServer.start({ ai });
    await server.tokens({ Ada: "edit" });
  }, 60_000);
  afterEach(async () => {
    ai.answer = () => ({ text: "Done." });
    await server.clear();
    ai.asked.length = 0;
  });
  afterAll(async () => {
    await server?.stop();
    await ai?.stop();
  });

  const LAYOUT = { direction: "column", gap: 8, padding: 16 };
  const page = [
    { kind: "shape", ref: "page", text: "Page", style: { shapeType: "frame" }, layout: LAYOUT, x: 0, y: 0, w: 400 },
    { kind: "shape", frame: "page", text: "Fresh bread", style: { shapeType: "text" } },
  ];

  async function ask(body: string): Promise<string> {
    canvasId = await server.canvas("Olga");
    ada = await server.signedIn("Ada", canvasId);
    const answer = await ada.ask({ type: "thread.create", body, anchor: { x: 0, y: 0, objectId: null, zoom: 1 } });
    if (answer.type !== "thread.upsert") throw new Error(JSON.stringify(answer));
    return answer.thread.id;
  }
  const now = async (): Promise<{ shapes: Shape[]; comments: Comment[] }> => {
    const fresh = await server.person("Zoe", canvasId);
    const { shapes, threads } = await fresh.sees("snapshot");
    fresh.leave();
    return { shapes, comments: threads.flatMap((t) => t.comments) };
  };

  it("changes the canvas and replies once, and one Undo takes all of it back", async () => {
    ai.answer = (a) => (a.results.length === 0 ? { calls: [{ name: "add_items", args: { items: page } }] } : { text: "The page is made." });
    // Splitting a job was taken out (DECISIONS.md, 169): asked to, it does the job by itself.
    const thread = await ask("@OpenRouter make a page. Split it up.");
    const reply = (await ada.sees("thread.upsert", (m) => m.thread.id === thread && m.thread.comments.length > 1)).thread.comments[1]!;
    expect(reply).toMatchObject({ author: "OpenRouter (for Ada)", body: expect.stringContaining("The page is made.") as string });
    expect(ai.asked).toHaveLength(2);
    expect(ai.asked[0]!.tools).not.toContain("split_work");
    expect((await now()).shapes.map((s) => s.text).sort()).toEqual(["Fresh bread", "Page"]);

    expect(await ada.ask({ type: "agent.undo", commentId: reply.id })).toMatchObject({ type: "agent.undone", skipped: 0 });
    expect((await now()).shapes).toEqual([]);
  });

  it("makes versions in other colours by naming them, and Undo takes back the names too", async () => {
    const shop = [
      { kind: "shape", ref: "shop", text: "Shop", style: { shapeType: "frame", fill: "#fffaf0" }, layout: LAYOUT, x: 0, y: 0, w: 400 },
      { kind: "shape", frame: "shop", text: "Buy", style: { fill: "#c2410c", textColor: "#ffffff" } },
    ];
    ai.answer = (a) => {
      const first = a.results[0] && (JSON.parse(a.results[0]) as { items: { id: string }[] }).items[0]!.id;
      const calls = [
        { name: "add_items", args: { items: shop } },
        { name: "set_colours", args: { colours: [{ name: "Brand", color: "#c2410c" }] } },
        { name: "copy_frame", args: { frame: first, copies: [{ name: "Calm", colours: { Brand: "#475569" } }] } },
        { name: "set_colours", args: { colours: [{ name: "Brand", color: "#16a34a" }] } },
      ];
      const next = calls[a.results.length];
      return next ? { calls: [next] } : { text: "Two versions." };
    };
    const thread = await ask("@OpenRouter make a shop page, and a calmer one");
    const reply = (await ada.sees("thread.upsert", (m) => m.thread.id === thread && m.thread.comments.length > 1)).thread.comments[1]!;
    const fills = async () => (await now()).shapes.filter((s) => s.text === "Buy").map((s) => s.fill);
    expect(await fills()).toEqual(["#16a34a", "#475569"]);
    expect(await ada.ask({ type: "agent.undo", commentId: reply.id })).toMatchObject({ type: "agent.undone", undone: 5, skipped: 0 });
    expect((await now()).shapes).toEqual([]);
    const zoe = await server.person("Zoe", canvasId);
    expect((await zoe.sees("snapshot")).canvas).toMatchObject({ colours: [] });
  });

  it("can read a frame's code", async () => {
    ai.answer = (a) => {
      if (a.results.length === 0) return { calls: [{ name: "add_items", args: { items: page } }] };
      if (a.results.length > 1) return { text: "Here it is." };
      const { items } = JSON.parse(a.results[0]!) as { items: { id: string }[] };
      return { calls: [{ name: "get_frame_html", args: { frameId: items[0]!.id } }] };
    };
    const thread = await ask("@OpenRouter what's the code of a page?");
    await ada.sees("thread.upsert", (m) => m.thread.id === thread && m.thread.comments.length > 1);
    expect(ai.asked.at(-1)!.results[1]).toMatch(/^\{"name":"Page"[^]*<p class="text">Fresh bread<\/p>/);
  });

  it("changes nothing more once it's stopped, and doesn't reply", async () => {
    let answered = false;
    ai.answer = async () => {
      await new Promise((resolve) => setTimeout(resolve, 600));
      answered = true;
      return { calls: [{ name: "add_items", args: { items: page } }] };
    };
    const thread = await ask("@OpenRouter make a page");
    await expect.poll(() => ai.asked.length).toBe(1);
    expect((await ada.ask({ type: "mention.stop", threadId: thread })).type).toBe("ok");
    await expect.poll(() => answered, { timeout: 3000 }).toBe(true);
    await ada.settled();
    const { shapes, comments } = await now();
    expect(shapes).toEqual([]);
    expect(comments).toHaveLength(1);
  });

  it("stops between the changes it sent together", async () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ name: "add_items", args: { items: page.map((p) => ({ ...p, ...("x" in p && { x: i * 1000 }) })) } }));
    ai.answer = () => ({ calls: many });
    const thread = await ask("@OpenRouter make twenty pages");
    await ada.sees("shape.upsert");
    expect((await ada.ask({ type: "mention.stop", threadId: thread })).type).toBe("ok");
    await ada.settled();
    const { shapes, comments } = await now();
    expect(shapes.length).toBeGreaterThan(0);
    expect(shapes.length).toBeLessThan(2 * many.length);
    expect(comments).toHaveLength(1);
  });
});
