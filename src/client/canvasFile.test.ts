import { afterEach, describe, expect, it, vi } from "vitest";
import { type CanvasFile, canvasFileName } from "../shared/canvasFile.js";
import { LIMITS } from "../shared/protocol.js";
import { fetchCanvasFile, readFile, sendCanvasFile, takeApart } from "./canvasFile.js";

const A = `${"a".repeat(64)}.png`;
const B = `${"b".repeat(64)}.glb`;
const UNUSED = `${"c".repeat(64)}.png`;
const image = (id: string, file: string) => ({ id, kind: "image", file });
const model = { id: "m", kind: "model", assetId: `uploaded-${"b".repeat(64)}` };
const file = (more: object = {}) =>
  ({
    format: "canvas-comments-canvas",
    version: 1,
    name: "Test",
    canvas: {},
    items: [image("i", A), model],
    files: { [A]: "AAEC", [B]: "/w==" },
    ...more,
  }) as unknown as CanvasFile;
const blob = (value: unknown) => new Blob([typeof value === "string" ? value : JSON.stringify(value)]);

/** A pretend server: what it was sent, and its answers by address. */
function serve(answers: Record<string, (body: unknown) => Response>) {
  const asked: { to: string; body: unknown }[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const to = `${init.method ?? "GET"} ${url}`;
    asked.push({ to, body: init.body });
    const answer = Object.entries(answers).find(([start]) => to.startsWith(start))?.[1];
    if (!answer) throw new TypeError("Failed to fetch");
    return answer(init.body);
  });
  return asked;
}
const json =
  (value: unknown, status = 200) =>
  () =>
    Response.json(value, { status });
const missing = json({}, 404);
afterEach(() => vi.unstubAllGlobals());

describe("a chosen file", () => {
  it("is refused before anything is sent when it isn't one this app can open", async () => {
    const asked = serve({});
    await expect(readFile(blob("{"))).rejects.toThrow("That isn't a canvas file, or it's damaged.");
    await expect(readFile(blob({ nodes: [] }))).rejects.toThrow("Choose one saved with Download as a file.");
    await expect(readFile(blob(file({ version: 2 })))).rejects.toThrow("newer version of this app");
    await expect(readFile({ size: LIMITS.canvasFileBytesMax + 1 } as Blob)).rejects.toThrow("at most 100 MB");
    for (const files of [[], "x", { "../x.png": "AAEC" }, { [A]: 5 }]) await expect(sendCanvasFile(blob(file({ files })), () => {})).rejects.toThrow("damaged");
    expect(asked).toEqual([]);
  });

  it("is taken apart, without pictures that nothing shows", () => {
    const { document, uploads } = takeApart(file({ files: { [A]: "AAEC", [B]: "/w==", [UNUSED]: "AAEC" } }));
    expect(JSON.parse(document)).not.toHaveProperty("files");
    expect(uploads.map((u) => u.name)).toEqual([A, B]);
    expect(takeApart(file({ files: undefined })).uploads).toEqual([]); // written by hand
  });

  it("is sent after its pictures and 3D models, but for those the server has", async () => {
    const asked = serve({
      [`HEAD /api/images/${A}`]: json({}),
      [`HEAD /api/models/${B}`]: missing,
      "POST /api/models?for=canvas-file": json({ file: B }),
      "POST /api/canvas-files": json({ openId: "o1" }),
    });
    const parts: number[] = [];
    expect(await sendCanvasFile(blob(file()), (part) => parts.push(part))).toBe("o1");
    expect(asked.map((a) => a.to).filter((to) => to.startsWith("POST"))).toEqual(["POST /api/models?for=canvas-file", "POST /api/canvas-files"]);
    expect(asked.find((a) => a.to.startsWith("POST /api/models"))!.body).toEqual(new Uint8Array([255]));
    expect(parts).toHaveLength(2);
    expect(parts[1]).toBeGreaterThan(parts[0]!);
    expect(parts[1]).toBeLessThan(1);
  });

  it("isn't sent when one of its pictures isn't what it says, or is refused: says why", async () => {
    const answers = { HEAD: missing, "POST /api/models": json({ file: B }), "POST /api/canvas-files": json({ openId: "o1" }) };
    let asked = serve({ ...answers, "POST /api/images": json({ file: UNUSED }) });
    await expect(sendCanvasFile(blob(file()), () => {})).rejects.toThrow("damaged");
    expect(asked.some((a) => a.to.includes("canvas-files"))).toBe(false);
    asked = serve({ ...answers, "POST /api/images": json({ error: "You've added 500 MB." }, 429) });
    await expect(sendCanvasFile(blob(file()), () => {})).rejects.toThrow("You've added 500 MB.");
    serve({ HEAD: missing, "POST /api/models": json({ file: B }) });
    await expect(sendCanvasFile(blob(file()), () => {})).rejects.toThrow("One of the file's pictures couldn't be uploaded. Check your connection");
  });

  it("passes on what the server says is wrong with it", async () => {
    serve({ HEAD: json({}), "POST /api/canvas-files": json({ error: "Item 2 in the file (note): …" }, 422) });
    await expect(sendCanvasFile(blob(file()), () => {})).rejects.toThrow("Item 2 in the file (note): …");
    serve({ HEAD: json({}), "POST /api/canvas-files": () => new Response("<html>", { status: 502 }) });
    await expect(sendCanvasFile(blob(file()), () => {})).rejects.toThrow("The file couldn't be sent. Try again.");
  });
});

describe("a downloaded file", () => {
  it("comes with how much of it there is, or the reason there's none", async () => {
    serve({ "GET /api/canvases/c1/file": () => new Response("{}\n", { headers: { "content-length": "3" } }) });
    const parts: number[] = [];
    expect(await (await fetchCanvasFile("c1", (p) => parts.push(p))).text()).toBe("{}\n");
    expect(parts.at(-1)).toBe(1);
    serve({ GET: json({ error: "This canvas is too big for a file." }, 422) });
    await expect(fetchCanvasFile("c1", () => {})).rejects.toThrow("too big for a file");
    serve({});
    await expect(fetchCanvasFile("c1", () => {})).rejects.toThrow("The canvas couldn't be downloaded. Check your connection");
  });

  it("isn't kept when it was cut off", async () => {
    const cut = new ReadableStream({
      pull(c) {
        c.enqueue(new Uint8Array([123]));
        c.error(new TypeError("network error"));
      },
    });
    serve({ GET: () => new Response(cut, { headers: { "content-length": "99" } }) });
    await expect(fetchCanvasFile("c1", () => {})).rejects.toThrow("couldn't be downloaded");
  });

  it("is named after the canvas, without what a file's name can't have", () => {
    expect(canvasFileName("Plan: Q1/Q2 “åäö” 🎈")).toBe("Plan Q1 Q2 “åäö” 🎈.canvas.json");
    expect(canvasFileName("../..")).toBe("Canvas.canvas.json");
    expect(canvasFileName("a\u0000b")).toBe("a b.canvas.json");
  });
});
