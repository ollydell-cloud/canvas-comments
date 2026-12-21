import { describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import type { FeedEvent } from "../../shared/protocol.js";
import { TRAIL_STEP_MS } from "../../shared/feeds.js";
import type { LinkMessage, LinkRequest } from "./link.js";
import { type FeedRunner, type LinkSocket, RemoteFeeds, SplitFeeds } from "./remote.js";
import { fakeClock } from "./testkit.js";

/** A link socket the test opens, closes and talks through. */
function fakeSocket() {
  const handlers: Record<string, ((arg?: unknown) => void)[]> = {};
  const sent: LinkRequest[] = [];
  const socket = {
    readyState: WebSocket.CONNECTING as number,
    send: (data: string) => void sent.push(JSON.parse(data) as LinkRequest),
    close: vi.fn(),
    on: (event: string, fn: (arg?: unknown) => void) => void (handlers[event] ??= []).push(fn),
  };
  const fire = (event: string, arg?: unknown) => handlers[event]?.forEach((fn) => fn(arg));
  return {
    socket: socket as unknown as LinkSocket,
    sent,
    open: () => {
      socket.readyState = WebSocket.OPEN;
      fire("open");
    },
    drop: () => {
      socket.readyState = WebSocket.CLOSED;
      fire("close");
    },
    receive: (msg: LinkMessage) => fire("message", JSON.stringify(msg)),
  };
}

const point = (key: string, ts: number, lat = 0): FeedEvent => ({
  feedId: "sim.vehicles",
  kind: "geo_point",
  key,
  ts,
  payload: { lat, lon: 0, heading: null, speed: null, label: null },
});

function setup() {
  const { clock, advance } = fakeClock();
  const sockets: ReturnType<typeof fakeSocket>[] = [];
  const connect = vi.fn((_url: string, _headers: Record<string, string>) => {
    const s = fakeSocket();
    sockets.push(s);
    return s.socket;
  });
  const deliver = vi.fn();
  const reset = vi.fn();
  const keyedFeeds = vi.fn();
  const feeds = new RemoteFeeds({ url: "http://feeds.internal:3002/", token: "secret", deliver, reset, keyedFeeds, clock, connect });
  return { feeds, sockets, connect, deliver, reset, keyedFeeds, advance, clock };
}

describe("RemoteFeeds", () => {
  it("connects to the service's /ws with the token, and asks for the wanted feeds once open", () => {
    const { feeds, sockets, connect } = setup();
    expect(connect).toHaveBeenCalledWith("ws://feeds.internal:3002/ws", { authorization: "Bearer secret" });
    feeds.want(["sim.vehicles"]);
    expect(sockets[0]!.sent).toEqual([]); // not open yet
    sockets[0]!.open();
    expect(sockets[0]!.sent).toEqual([{ type: "feeds.want", feedIds: ["sim.vehicles"] }]);
    feeds.want(["sim.vehicles"]); // the same set: nothing to say
    expect(sockets[0]!.sent).toHaveLength(1);
  });

  it("mirrors a feed from its snapshot and batches, and passes the batches on", () => {
    const { feeds, sockets, deliver, reset, advance, clock } = setup();
    feeds.want(["sim.vehicles"]);
    sockets[0]!.open();
    advance(10_000);
    const trail: [number, number, number][] = [
      [1, 0, clock.now() - TRAIL_STEP_MS],
      [2, 0, clock.now()],
    ];
    sockets[0]!.receive({
      type: "feed.snapshot",
      feedId: "sim.vehicles",
      kind: "geo_point",
      events: [point("bus", clock.now(), 2)],
      updatedMsAgo: 1_000,
      trails: { bus: trail },
    });
    expect(reset).toHaveBeenCalledWith("sim.vehicles");
    expect(feeds.snapshot("sim.vehicles")).toEqual([point("bus", clock.now(), 2)]);
    expect(feeds.trails("sim.vehicles")).toEqual({ bus: trail });
    expect(feeds.updatedMsAgo("sim.vehicles")).toBe(1_000);

    advance(2_000);
    const batch = [point("tram", clock.now())];
    sockets[0]!.receive({ type: "feed.batch", feedId: "sim.vehicles", events: batch });
    expect(deliver).toHaveBeenCalledWith("sim.vehicles", batch);
    expect(feeds.snapshot("sim.vehicles").map((e) => e.key)).toEqual(["bus", "tram"]);
    expect(feeds.updatedMsAgo("sim.vehicles")).toBe(0);
  });

  it("ignores feeds it doesn't want, and forgets those it stops wanting", () => {
    const { feeds, sockets, deliver } = setup();
    sockets[0]!.open();
    sockets[0]!.receive({ type: "feed.snapshot", feedId: "sim.vehicles", kind: "geo_point", events: [point("bus", 0)], updatedMsAgo: 0 });
    expect(feeds.snapshot("sim.vehicles")).toEqual([]);
    feeds.want(["sim.vehicles"]);
    sockets[0]!.receive({ type: "feed.snapshot", feedId: "sim.vehicles", kind: "geo_point", events: [point("bus", 0)], updatedMsAgo: 0 });
    feeds.want([]);
    expect(sockets[0]!.sent.at(-1)).toEqual({ type: "feeds.want", feedIds: [] });
    expect(feeds.snapshot("sim.vehicles")).toEqual([]);
    sockets[0]!.receive({ type: "feed.batch", feedId: "sim.vehicles", events: [point("bus", 1)] });
    expect(deliver).not.toHaveBeenCalled();
  });

  it("reconnects after the link drops, waiting longer each time, and asks again for every wanted feed", () => {
    const { feeds, sockets, advance } = setup();
    feeds.want(["sim.vehicles", "coinbase.crypto"]);
    sockets[0]!.open();
    sockets[0]!.drop();
    expect(sockets).toHaveLength(1);
    advance(1_000);
    expect(sockets).toHaveLength(2);
    sockets[1]!.drop(); // never opened
    advance(1_999);
    expect(sockets).toHaveLength(2);
    advance(1);
    expect(sockets).toHaveLength(3);
    sockets[2]!.open();
    expect(sockets[2]!.sent).toEqual([{ type: "feeds.want", feedIds: ["sim.vehicles", "coinbase.crypto"] }]);
  });

  it("passes on the service's keyed feeds, and stops for good with stopAll()", () => {
    const { feeds, sockets, keyedFeeds, advance } = setup();
    sockets[0]!.open();
    sockets[0]!.receive({ type: "feeds.hello", keyedFeeds: ["oxyfi.trains"] });
    expect(keyedFeeds).toHaveBeenCalledWith(["oxyfi.trains"]);
    feeds.stopAll();
    sockets[0]!.drop();
    advance(60_000);
    expect(sockets).toHaveLength(1);
  });
});

describe("SplitFeeds", () => {
  const runner = () =>
    ({
      want: vi.fn((_feedIds: Iterable<string>) => {}),
      snapshot: vi.fn(() => []),
      trails: vi.fn(() => ({})),
      updatedMsAgo: vi.fn(() => null),
      stopAll: vi.fn(),
    }) satisfies FeedRunner;

  it("sends local feeds to one runner and the rest to the other", () => {
    const local = runner();
    const remote = runner();
    const split = new SplitFeeds(local, remote, (id) => id === "app.online");
    split.want(["app.online", "sim.vehicles"]);
    expect(local.want).toHaveBeenCalledWith(["app.online"]);
    expect(remote.want).toHaveBeenCalledWith(["sim.vehicles"]);
    split.snapshot("app.online");
    split.snapshot("sim.vehicles");
    expect(local.snapshot).toHaveBeenCalledWith("app.online");
    expect(remote.snapshot).toHaveBeenCalledWith("sim.vehicles");
  });
});
