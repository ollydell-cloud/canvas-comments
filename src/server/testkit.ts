import { type ChildProcess, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { WebSocket } from "ws";
import type { CanvasTemplate, ClientMessage, ServerMessage, TokenScope } from "../shared/protocol.js";
import { ApiKeyStore } from "./apiKeys.js";
import { type Account, SESSION_COOKIE, SESSION_TTL_MS, sign } from "./auth.js";
import { SECRETS_DIR } from "./backup.js";
import { TokenStore } from "./tokens.js";

/**
 * Test helpers for the whole server (not built): `index.ts` running as its own process on a free
 * port with an empty data folder, people connected to `/ws`, and an assistant connected to `/mcp`.
 */

const START_MS = 20_000;
const WAIT_MS = 5_000;
/** How long nothing must come for things to have settled(): longer than a save takes on a busy machine, such as CI's, where 40 was too short. */
const QUIET_MS = 120;
/** Signs the test server's sessions, for signedIn(). */
const SESSION_SECRET = "a secret only the tests use, long enough";
const KEYS_SECRET = "another secret only the tests use, long enough";

export type Message<T extends ServerMessage["type"] = ServerMessage["type"]> = Extract<ServerMessage, { type: T }>;

export class TestServer {
  private child: ChildProcess | null = null;
  private port = 0;
  private output = "";
  private readonly people: Person[] = [];
  private readonly made: { id: string; owner: string }[] = [];

  private constructor(
    private readonly dir: string,
    private readonly ai: FakeAi | null,
    private readonly env: Record<string, string>,
  ) {}

  /** Starts a server with an empty data folder. `ai`: a stand-in for the AI services, which people from tokens() then have a key for. `env`: more settings. */
  static async start({ ai = null, env = {} }: { ai?: FakeAi | null; env?: Record<string, string> } = {}): Promise<TestServer> {
    const server = new TestServer(await mkdtemp(path.join(tmpdir(), "canvas-comments-test-")), ai, env);
    await server.run();
    return server;
  }

  get url(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  /** What the server has printed: for a test that fails without saying why. */
  get log(): string {
    return this.output;
  }

  /** `port`: 0 for any that's free. */
  private async run(port = 0): Promise<void> {
    // Only what it needs: a developer's own keys, database or feeds service must not reach a test.
    const { PATH, HOME, SystemRoot } = process.env;
    const child = spawn(
      process.execPath,
      ["--import", "tsx", ...(this.ai ? ["--import", "./src/server/fixtures/ai-stand-in.mjs"] : []), "src/server/index.ts"],
      {
        env: {
          PATH,
          HOME,
          SystemRoot,
          PORT: String(port),
          DATA_DIR: this.dir,
          SESSION_SECRET,
          IP_LOCATION: "off",
          TRUST_PROXY: "1",
          ...(this.ai && { KEYS_SECRET, AI_STAND_IN: this.ai.url }),
          ...this.env,
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    this.child = child;
    this.port = await new Promise<number>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`The server didn't start in ${START_MS} ms:\n${this.output}`)), START_MS);
      const read = (chunk: Buffer) => {
        this.output += chunk.toString();
        const port = /listening on :(\d+)/.exec(this.output.slice(this.output.lastIndexOf("canvas-comments listening")))?.[1];
        if (!port) return;
        clearTimeout(timer);
        resolve(Number(port));
      };
      child.stdout.on("data", read);
      child.stderr.on("data", read);
      child.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`The server stopped (${code}):\n${this.output}`));
      });
    });
  }

  /** Stops the server as Railway does, with SIGTERM, which saves what's waiting to be written. */
  private async halt(): Promise<void> {
    for (const person of this.people.splice(0)) person.leave();
    const child = this.child;
    this.child = null;
    if (!child || child.exitCode !== null) return;
    const gone = new Promise<void>((resolve) => child.once("exit", () => resolve()));
    child.kill("SIGTERM");
    await gone;
  }

  /** Stops it and starts it again with the same data. `whileStopped` can change its files. Everyone has to connect again, at another address unless `samePort`. */
  async restart(whileStopped?: (dir: string) => Promise<void>, { samePort = false } = {}): Promise<void> {
    await this.halt();
    this.output = "";
    await whileStopped?.(this.dir);
    await this.run(samePort ? this.port : 0);
  }

  /** The files in the data folder with this text in their name or in them, such as a canvas's id, by their path there. */
  async filesWith(text: string): Promise<string[]> {
    const all = await readdir(this.dir, { recursive: true, withFileTypes: true });
    const files = all.filter((f) => f.isFile()).map((f) => path.relative(this.dir, path.join(f.parentPath, f.name)));
    const holding = await Promise.all(files.map(async (file) => file.includes(text) || (await readFile(path.join(this.dir, file))).includes(text)));
    return files.filter((_, i) => holding[i]).sort();
  }

  async stop(): Promise<void> {
    await this.halt();
    await rm(this.dir, { recursive: true, force: true });
  }

  /** Someone on a canvas (or the dashboard, without one). Each has an address, and so rate limits, of their own. */
  async person(name: string, canvasId?: string): Promise<Person> {
    const person = await Person.connect(this.url, name, canvasId);
    this.people.push(person);
    return person;
  }

  /** The same for someone signed in: one of the people tokens() made. */
  async signedIn(name: string, canvasId?: string): Promise<Person> {
    const person = await Person.connect(this.url, name, canvasId, sessionOf(name));
    this.people.push(person);
    return person;
  }

  /** A new canvas, owned by `owner`. */
  async canvas(owner: string, template: CanvasTemplate = "blank"): Promise<string> {
    const person = await this.person(owner);
    const answer = await person.ask({ type: "canvas.create", name: "Test canvas", template });
    person.leave();
    if (answer.type !== "canvas.upsert") throw new Error(`No canvas: ${JSON.stringify(answer)}`);
    this.made.push({ id: answer.canvas.id, owner });
    return answer.canvas.id;
  }

  /** A canvas a test made by itself, for clear() to delete too. */
  owns(id: string, owner: string): void {
    this.made.push({ id, owner });
  }

  /** After each test: everyone leaves, and the canvases it made are deleted, since a server holds only so many. */
  async clear(): Promise<void> {
    for (const person of this.people.splice(0)) person.leave();
    for (const { id, owner } of this.made.splice(0)) {
      const person = await Person.connect(this.url, owner);
      await person.ask({ type: "canvas.delete", canvasId: id } as ClientMessage);
      person.leave();
    }
  }

  /** Signed-in people with an access token each, made by restarting the server with their accounts saved. */
  async tokens(people: Record<string, TokenScope>): Promise<Record<string, string>> {
    const made: Record<string, string> = {};
    await this.restart(async (dir) => {
      const at = new Date().toISOString();
      const accounts = Object.keys(people).map((name): Account => ({
        id: `github:${name}`,
        provider: "github",
        name,
        picture: null,
        createdAt: at,
        lastSignInAt: at,
      }));
      await writeFile(path.join(dir, "accounts.json"), JSON.stringify(accounts));
      const store = new TokenStore(path.join(dir, "tokens.json"));
      for (const [name, scope] of Object.entries(people)) made[name] = store.create(`github:${name}`, "Test", Date.now(), scope).token;
      await store.flush();
      if (!this.ai) return;
      const keys = new ApiKeyStore(path.join(dir, SECRETS_DIR, "api-keys.json"), KEYS_SECRET);
      for (const name of Object.keys(people)) {
        keys.set(`github:${name}`, "openrouter", "a made-up key");
        keys.set(`github:${name}`, "openai", "a made-up key");
      }
      await keys.flush();
    });
    return made;
  }

  /** An assistant connected to the MCP endpoint, with a token or without. */
  assistant(token?: string): Promise<Assistant> {
    return Assistant.connect(this.url, token);
  }
}

/** The cookie of someone signed in, as auth.ts sets it. */
export const sessionOf = (name: string) => `${SESSION_COOKIE}=${sign({ a: `github:${name}` }, SESSION_SECRET, SESSION_TTL_MS)}`;

let people = 0;

/** One browser tab, without the browser: its connection, and every message it has been sent. */
export class Person {
  readonly messages: ServerMessage[] = [];
  private readonly waiting = new Set<() => void>();
  private asked = 0;

  private constructor(
    readonly name: string,
    private readonly ws: WebSocket,
    readonly address: string,
  ) {}

  static async connect(url: string, name: string, canvasId?: string, cookie?: string): Promise<Person> {
    const n = ++people;
    const address = `10.0.${n >> 8}.${n & 255}`;
    const ws = new WebSocket(`${url.replace("http", "ws")}/ws`, { headers: { "x-forwarded-for": address, ...(cookie && { cookie }) } });
    const person = new Person(name, ws, address);
    ws.on("message", (raw) => {
      person.messages.push(JSON.parse((raw as Buffer).toString()) as ServerMessage);
      for (const check of person.waiting) check();
    });
    await new Promise<void>((resolve, reject) => {
      ws.once("open", resolve);
      ws.once("error", reject);
    });
    person.send({ type: "hello", author: name, canvasId });
    await person.sees(canvasId ? "snapshot" : "canvases");
    return person;
  }

  send(msg: ClientMessage): void {
    this.ws.send(JSON.stringify(msg));
  }

  /** The first message of a type that `matches`, already sent or still to come. `from`: skip this many (a mark()). */
  sees<T extends ServerMessage["type"]>(type: T, matches: (msg: Message<T>) => boolean = () => true, from = 0): Promise<Message<T>> {
    const find = () => this.messages.slice(from).find((m): m is Message<T> => m.type === type && matches(m as Message<T>));
    return new Promise((resolve, reject) => {
      const check = () => {
        const found = find();
        if (!found) return;
        clearTimeout(timer);
        this.waiting.delete(check);
        resolve(found);
      };
      const timer = setTimeout(() => {
        this.waiting.delete(check);
        const got = this.messages.slice(from).map((m) => (m.type === "error" ? `error (${m.message})` : m.type));
        reject(new Error(`${this.name} wasn't sent the ${type} expected. Sent since: ${got.join(", ") || "nothing"}.`));
      }, WAIT_MS);
      this.waiting.add(check);
      check();
    });
  }

  /** How many messages have come so far: to look only at later ones. */
  mark(): number {
    return this.messages.length;
  }

  /** Sends a request and gives its one answer: the change, an error or "ok". */
  async ask(msg: ClientMessage): Promise<ServerMessage> {
    const requestId = `${this.name}-${++this.asked}`;
    const from = this.mark();
    this.send({ ...msg, requestId } as ClientMessage);
    const answer = () => this.messages.slice(from).find((m) => (m as { requestId?: string }).requestId === requestId);
    return new Promise((resolve, reject) => {
      const check = () => {
        const found = answer();
        if (!found) return;
        clearTimeout(timer);
        this.waiting.delete(check);
        resolve(found);
      };
      const timer = setTimeout(() => {
        this.waiting.delete(check);
        reject(new Error(`${this.name}'s ${msg.type} wasn't answered.`));
      }, WAIT_MS);
      this.waiting.add(check);
      check();
    });
  }

  /**
   * Resolves once this person has been sent what's under way: for checking that something wasn't
   * sent, or what the history holds. The server answers a change before it has written its line in
   * the history and laid out its frame, so this waits until nothing has come for a moment (but for
   * feeds, which keep coming).
   */
  async settled(): Promise<void> {
    await this.ask({ type: "ping" } as ClientMessage);
    const count = () => this.messages.filter((m) => !m.type.startsWith("feed.")).length;
    for (let before = -1; before !== count();) {
      before = count();
      await new Promise((resolve) => setTimeout(resolve, QUIET_MS));
    }
  }

  leave(): void {
    this.ws.close();
  }
}

/** An AI assistant using the MCP endpoint through the SDK's client. */
export class Assistant {
  private constructor(private readonly client: Client) {}

  static async connect(url: string, token?: string): Promise<Assistant> {
    const client = new Client({ name: "test", version: "0" });
    const n = ++people;
    const headers: Record<string, string> = { "x-forwarded-for": `10.1.${n >> 8}.${n & 255}`, ...(token && { authorization: `Bearer ${token}` }) };
    await client.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`), { requestInit: { headers } }));
    return new Assistant(client);
  }

  async tools(): Promise<string[]> {
    return (await this.client.listTools()).tools.map((t) => t.name);
  }

  /** What a tool answers, or an Error with what it says went wrong. */
  async call(name: string, args: Record<string, unknown>): Promise<unknown> {
    const result = await this.client.callTool({ name, arguments: args });
    const text = (result.content as { text: string }[])[0]!.text;
    if (result.isError) throw new Error(text);
    return JSON.parse(text) as unknown;
  }

  /** Every text of a tool's answer, for one that gives more than JSON. */
  async texts(name: string, args: Record<string, unknown>): Promise<string[]> {
    const result = await this.client.callTool({ name, arguments: args });
    const texts = (result.content as { text: string }[]).map((c) => c.text);
    if (result.isError) throw new Error(texts[0]);
    return texts;
  }

  leave(): Promise<void> {
    return this.client.close();
  }
}

/** One request that an assistant's AI service got. */
export interface Asked {
  /** What it was told, and the message it answers: the person's comment or question. */
  system: string;
  message: string;
  tools: string[];
  /** What each of its tool calls so far answered, oldest first. */
  results: string[];
}
/** What the service answers with: tool calls to make, or its last words. */
export type Reply = { calls: { name: string; args: unknown }[] } | { text: string } | { status: number };

/**
 * A stand-in for OpenRouter and OpenAI, which answers as a test tells it to (`answer`). For TestServer.start({ ai }).
 * It's an Ollama too, for a server with its address as OLLAMA_URL: with one model, which can call tools.
 */
export class FakeAi {
  readonly asked: Asked[] = [];
  answer: (asked: Asked) => Reply | Promise<Reply> = () => ({ text: "Done." });
  /** Whether it says, as an Ollama, that its model can use tools. */
  callsTools = true;
  private constructor(
    private readonly server: http.Server,
    readonly url: string,
  ) {}

  static async start(): Promise<FakeAi> {
    const server = http.createServer((req, res) => void ai.serve(req, res));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const ai: FakeAi = new FakeAi(server, `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
    return ai;
  }

  private async serve(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    let text = "";
    for await (const chunk of req as AsyncIterable<Buffer>) text += chunk.toString();
    const json = (value: unknown) => void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(value));
    if (req.url === "/api/tags") return json({ models: [{ name: "test:1b" }] });
    if (req.url === "/api/show") return json({ capabilities: ["completion", ...(this.callsTools ? ["tools"] : [])] });
    const body = JSON.parse(text) as FakeRequest;
    const openRouter = body.messages !== undefined;
    const asked: Asked = openRouter
      ? {
          system: body.messages![0]!.content,
          message: body.messages![1]!.content,
          tools: (body.tools ?? []).map((t) => t.function!.name),
          results: body.messages!.flatMap((m) => (m.role === "tool" ? [m.content] : [])),
        }
      : {
          system: body.instructions ?? "",
          message: String(body.input![0]!.content),
          tools: (body.tools ?? []).map((t) => t.name!),
          results: body.input!.flatMap((m) => (m.type === "function_call_output" ? [m.output!] : [])),
        };
    this.asked.push(asked);
    const reply = await this.answer(asked);
    if (res.destroyed) return;
    if ("status" in reply) return void res.writeHead(reply.status).end("{}");
    const calls = "calls" in reply ? reply.calls.map((c) => ({ id: randomUUID(), name: c.name, arguments: JSON.stringify(c.args) })) : [];
    const said = "text" in reply ? reply.text : "";
    if (req.url === "/api/chat") {
      const tool_calls = "calls" in reply ? reply.calls.map((c) => ({ function: { name: c.name, arguments: c.args } })) : undefined;
      res.write(`${JSON.stringify({ message: { role: "assistant", content: said, tool_calls }, done: false })}\n`);
      return void res.end(`${JSON.stringify({ message: { role: "assistant", content: "" }, done: true, done_reason: "stop" })}\n`);
    }
    const answer = openRouter
      ? {
          model: "test",
          choices: [{ message: { role: "assistant", content: said, tool_calls: calls.map(({ id, ...f }) => ({ id, type: "function", function: f })) } }],
        }
      : {
          model: "test",
          output: [
            ...(said ? [{ type: "message", content: [{ type: "output_text", text: said }] }] : []),
            ...calls.map(({ id, ...f }) => ({ type: "function_call", call_id: id, ...f })),
          ],
        };
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(answer));
  }

  stop(): Promise<void> {
    this.server.closeAllConnections();
    return new Promise((resolve) => this.server.close(() => resolve()));
  }
}

/** The parts of the two services' requests that FakeAi reads. */
interface FakeRequest {
  messages?: { role: string; content: string }[];
  instructions?: string;
  input?: { type?: string; content?: unknown; output?: string }[];
  tools?: { name?: string; function?: { name: string } }[];
}
