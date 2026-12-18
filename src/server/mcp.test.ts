import http from "node:http";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CanvasSummary, Comment, Note, Thread } from "../shared/protocol.js";
import { MAX_THREADS, handleMcp, listCanvases, readCanvas, searchComments, type McpData } from "./mcp.js";

const ORIGIN = "https://example.test";

function canvas(id: string, name: string, updatedAt: string): CanvasSummary {
  return {
    id,
    name,
    template: "blank",
    createdAt: "2026-01-01T00:00:00.000Z",
    createdBy: null,
    locked: false,
    thumbnail: null,
    robots: 0,
    background: "default",
    grid: "none",
    snap: false,
    threads: 0,
    open: 0,
    updatedAt,
    online: ["Ada"],
  } as CanvasSummary;
}

function comment(id: string, author: string, body: string, createdAt: string, extra: Partial<Comment> = {}): Comment {
  return { id, parentId: null, author, body, createdAt, editedAt: null, likes: [], deleted: false, ...extra };
}

function thread(id: string, canvasId: string, comments: Comment[], resolved = false, updatedAt = "2026-02-01T00:00:00.000Z"): Thread {
  return {
    id,
    canvasId,
    createdAt: "2026-02-01T00:00:00.000Z",
    updatedAt,
    anchor: { objectId: null, x: 10.4, y: 20.6, zoom: 1 },
    resolved,
    resolvedBy: resolved ? "Ada" : null,
    resolvedAt: resolved ? updatedAt : null,
    comments,
    events: [],
  };
}

const note: Note = {
  id: "n1",
  canvasId: "a",
  x: 1,
  y: 2,
  text: "Remember the launch",
  color: "yellow",
  z: 1,
  createdBy: "Ada",
  createdAt: "2026-02-01T00:00:00.000Z",
  updatedBy: "Ada",
  updatedAt: "2026-02-01T00:00:00.000Z",
};

function data(threads: Thread[]): McpData {
  return {
    canvases: () => [canvas("a", "Alpha", "2026-03-01T00:00:00.000Z"), canvas("b", "Beta", "2026-04-01T00:00:00.000Z")],
    threads: (canvasId) => threads.filter((t) => !canvasId || t.canvasId === canvasId),
    notes: (id) => (id === "a" ? [note] : []),
    checklists: () => [],
    diagrams: () => [],
    videos: () => [],
    widgets: () => [],
    models: () => [],
  };
}

const THREADS = [
  thread("t1", "a", [
    comment("c1", "Ada", "The logo is too small", "2026-02-01T10:00:00.000Z"),
    comment("c2", "Grace", "Agreed, make it bigger", "2026-02-01T11:00:00.000Z", { parentId: "c1", likes: ["Ada"] }),
    comment("c3", "Grace", "", "2026-02-01T12:00:00.000Z", { deleted: true }),
  ]),
  thread("t2", "a", [comment("c4", "Linus", "Logo colour is off", "2026-02-02T10:00:00.000Z")], true),
  thread("t3", "b", [comment("c5", "Ada", "Ship it", "2026-02-03T10:00:00.000Z")]),
];

describe("listCanvases", () => {
  it("lists canvases most recently active first, with links and counts but not who's online", () => {
    const list = listCanvases(data(THREADS), ORIGIN);
    expect(list.map((c) => c.id)).toEqual(["b", "a"]);
    expect(list[0]).toMatchObject({ name: "Beta", url: "https://example.test/c/b", peopleOnline: 1 });
    expect(JSON.stringify(list)).not.toContain("Ada");
  });
});

describe("readCanvas", () => {
  it("returns open threads with their comments, leaving out deleted comments, and the canvas's notes", () => {
    const result = readCanvas(data(THREADS), ORIGIN, "a", false)!;
    expect(result.threads.map((t) => t.id)).toEqual(["t1"]);
    expect(result.threadsLeftOut).toEqual({ resolved: 1, overLimit: 0 });
    expect(result.threads[0]!.pin).toEqual({ x: 10, y: 21, on: null });
    expect(result.threads[0]!.comments).toEqual([
      expect.objectContaining({ id: "c1", replyTo: null, text: "The logo is too small", likes: 0 }),
      expect.objectContaining({ id: "c2", replyTo: "c1", author: "Grace", likes: 1 }),
    ]);
    expect(result.notes).toEqual([{ id: "n1", x: 1, y: 2, color: "yellow", text: "Remember the launch", updatedBy: "Ada" }]);
  });

  it("includes resolved threads when asked", () => {
    expect(
      readCanvas(data(THREADS), ORIGIN, "a", true)!
        .threads.map((t) => t.id)
        .sort(),
    ).toEqual(["t1", "t2"]);
  });

  it("is null for a canvas that doesn't exist", () => {
    expect(readCanvas(data(THREADS), ORIGIN, "nope", false)).toBeNull();
  });

  it("returns at most MAX_THREADS threads, most recently updated first, and says how many were left out", () => {
    const many = Array.from({ length: MAX_THREADS + 5 }, (_, i) => thread(`m${i}`, "a", [], false, new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString()));
    const result = readCanvas(data(many), ORIGIN, "a", false)!;
    expect(result.threads).toHaveLength(MAX_THREADS);
    expect(result.threads[0]!.id).toBe(`m${MAX_THREADS + 4}`);
    expect(result.threadsLeftOut.overLimit).toBe(5);
  });
});

describe("searchComments", () => {
  it("finds comments by text or author, case ignored, newest first", () => {
    expect(searchComments(data(THREADS), ORIGIN, "LOGO", undefined, 20).map((m) => m.commentId)).toEqual(["c4", "c1"]);
    expect(searchComments(data(THREADS), ORIGIN, "grace", undefined, 20).map((m) => m.commentId)).toEqual(["c2"]);
  });

  it("can keep to one canvas and a limit, and finds nothing for a blank query", () => {
    expect(searchComments(data(THREADS), ORIGIN, "a", "b", 20).map((m) => m.commentId)).toEqual(["c5"]);
    expect(searchComments(data(THREADS), ORIGIN, "o", undefined, 1)).toHaveLength(1);
    expect(searchComments(data(THREADS), ORIGIN, "   ", undefined, 20)).toEqual([]);
  });

  it("says which canvas and thread each match is on", () => {
    expect(searchComments(data(THREADS), ORIGIN, "ship", undefined, 20)[0]).toMatchObject({
      canvasId: "b",
      canvasName: "Beta",
      url: "https://example.test/c/b",
      threadId: "t3",
      threadResolved: false,
    });
  });
});

describe("handleMcp over HTTP", () => {
  let server: http.Server;
  let url: URL;

  beforeAll(async () => {
    server = http.createServer((req, res) => void handleMcp(req, res, data(THREADS), ORIGIN, "1.2.3"));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    url = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`);
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it("lists read-only tools and answers calls through the SDK's client", async () => {
    const client = new Client({ name: "test", version: "0" });
    await client.connect(new StreamableHTTPClientTransport(url));
    expect(client.getServerVersion()).toMatchObject({ name: "canvas-comments", version: "1.2.3" });

    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["get_canvas", "list_canvases", "search_comments"]);
    for (const tool of tools) expect(tool.annotations?.readOnlyHint).toBe(true);

    const listed = await client.callTool({ name: "list_canvases", arguments: {} });
    const text = (listed.content as { type: string; text: string }[])[0]!.text;
    expect(JSON.parse(text).map((c: { id: string }) => c.id)).toEqual(["b", "a"]);

    const missing = await client.callTool({ name: "get_canvas", arguments: { canvasId: "nope" } });
    expect(missing.isError).toBe(true);
    await client.close();
  });

  it("refuses GET, with 405", async () => {
    const res = await fetch(url, { headers: { accept: "text/event-stream" } });
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST");
  });

  it("refuses a body that isn't JSON, with 400", async () => {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: "{" });
    expect(res.status).toBe(400);
  });
});
