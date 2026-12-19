import http from "node:http";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CanvasSummary, Comment, Note, Thread } from "../shared/protocol.js";
import { MAX_THREADS, handleMcp, listCanvases, readCanvas, searchComments, type McpContext, type McpData, type McpWrites } from "./mcp.js";
import { UserError } from "./threads.js";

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
    images: () => [],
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

/** Records what the write tools asked for, and answers as the server would. */
function fakeWrites() {
  const calls: unknown[][] = [];
  const writes: McpWrites = {
    async startThread(author, canvasId, text, at) {
      calls.push(["startThread", author, canvasId, text, at]);
      if (canvasId === "locked") throw new UserError("This canvas is locked. Only Grace can change it.");
      return thread("new", canvasId, [comment("c9", author, text, "2026-05-01T00:00:00.000Z")]);
    },
    async reply(author, threadId, text, replyTo) {
      calls.push(["reply", author, threadId, text, replyTo]);
      return thread(threadId, "a", [comment("c9", author, text, "2026-05-01T00:00:00.000Z", { parentId: replyTo })]);
    },
    async resolve(author, threadId, resolved) {
      calls.push(["resolve", author, threadId, resolved]);
      return thread(threadId, "a", [], resolved);
    },
    async addNote(author, canvasId, text, x, y, color) {
      calls.push(["addNote", author, canvasId, text, x, y, color]);
      return { ...note, canvasId, text, x, y, color, createdBy: author };
    },
  };
  return { calls, writes };
}

const TOKEN = "ccp_valid";

describe("handleMcp over HTTP", () => {
  let server: http.Server;
  let url: URL;
  const fake = fakeWrites();
  const ctx: McpContext = {
    data: data(THREADS),
    writes: fake.writes,
    author: (token) => (token === TOKEN ? "Ada" : null),
    origin: ORIGIN,
    version: "1.2.3",
  };

  beforeAll(async () => {
    server = http.createServer((req, res) => void handleMcp(req, res, ctx));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    url = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`);
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  async function connect(token?: string) {
    const client = new Client({ name: "test", version: "0" });
    const headers: Record<string, string> = token === undefined ? {} : { authorization: `Bearer ${token}` };
    await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers } }));
    return client;
  }
  const result = (r: Awaited<ReturnType<Client["callTool"]>>) => JSON.parse((r.content as { text: string }[])[0]!.text);

  it("without a token, lists only the read-only tools and answers calls through the SDK's client", async () => {
    const client = await connect();
    expect(client.getServerVersion()).toMatchObject({ name: "canvas-comments", version: "1.2.3" });

    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["get_canvas", "list_canvases", "search_comments"]);
    for (const tool of tools) expect(tool.annotations?.readOnlyHint).toBe(true);

    expect(result(await client.callTool({ name: "list_canvases", arguments: {} })).map((c: { id: string }) => c.id)).toEqual(["b", "a"]);
    expect((await client.callTool({ name: "get_canvas", arguments: { canvasId: "nope" } })).isError).toBe(true);
    await client.close();
  });

  it("with a valid token, adds the write tools, which act as the token's owner", async () => {
    const client = await connect(TOKEN);
    expect(client.getInstructions()).toContain("connected as Ada");
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["add_comment", "add_note", "get_canvas", "list_canvases", "reply", "resolve_thread", "search_comments"]);
    for (const name of ["add_comment", "add_note", "reply"]) expect(tools.find((t) => t.name === name)!.annotations?.readOnlyHint).toBe(false);

    const added = result(await client.callTool({ name: "add_comment", arguments: { canvasId: "a", text: "Looks good", x: 5, y: 6 } }));
    expect(added).toMatchObject({ url: "https://example.test/c/a", thread: { id: "new", comments: [{ author: "Ada", text: "Looks good" }] } });
    await client.callTool({ name: "add_comment", arguments: { canvasId: "a", text: "On the note", pinTo: "n1" } });
    await client.callTool({ name: "reply", arguments: { threadId: "t1", text: "Done", replyTo: "c1" } });
    await client.callTool({ name: "resolve_thread", arguments: { threadId: "t1" } });
    await client.callTool({ name: "resolve_thread", arguments: { threadId: "t1", resolved: false } });
    const noted = result(await client.callTool({ name: "add_note", arguments: { canvasId: "a", text: "Idea", x: 1, y: 2 } }));
    expect(noted.note).toMatchObject({ text: "Idea", color: "yellow" });

    expect(fake.calls).toEqual([
      ["startThread", "Ada", "a", "Looks good", { x: 5, y: 6, pinTo: undefined }],
      ["startThread", "Ada", "a", "On the note", { x: undefined, y: undefined, pinTo: "n1" }],
      ["reply", "Ada", "t1", "Done", "c1"],
      ["resolve", "Ada", "t1", true],
      ["resolve", "Ada", "t1", false],
      ["addNote", "Ada", "a", "Idea", 1, 2, "yellow"],
    ]);
    await client.close();
  });

  it("shows a broken rule as a tool error, and checks arguments before calling the server", async () => {
    const client = await connect(TOKEN);
    const locked = await client.callTool({ name: "add_comment", arguments: { canvasId: "locked", text: "Hi", x: 0, y: 0 } });
    expect(locked.isError).toBe(true);
    expect(result(locked).error).toContain("locked");
    const before = fake.calls.length;
    expect((await client.callTool({ name: "add_note", arguments: { canvasId: "a", text: "", x: 0, y: 0 } })).isError).toBe(true);
    expect((await client.callTool({ name: "add_note", arguments: { canvasId: "a", text: "x", x: 0, y: 0, color: "black" } })).isError).toBe(true);
    expect(fake.calls.length).toBe(before);
    await client.close();
  });

  it("refuses an invalid or malformed token with 401, rather than falling back to read-only", async () => {
    for (const authorization of ["Bearer ccp_wrong", "Basic abc"]) {
      const res = await fetch(url, {
        method: "POST",
        headers: { authorization, "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      });
      expect(res.status).toBe(401);
      expect(res.headers.get("www-authenticate")).toContain("invalid_token");
    }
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
