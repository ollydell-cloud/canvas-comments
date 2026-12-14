import { describe, expect, it } from "vitest";
import { FEEDS } from "../../shared/protocol.js";
import { normalize, type RawEvent } from "./normalize.js";
import { DASHBOARD, EVERYONE, PRESENCE_EVERY_MS, type Presence, presenceEvents, presenceSource } from "./presence.js";
import { fakeClock } from "./testkit.js";

const value = (events: RawEvent[], key: string) => (events.find((e) => e.key === key)?.payload as { value: number; label: string } | undefined)?.value;
const label = (events: RawEvent[], key: string) => (events.find((e) => e.key === key)?.payload as { label: string } | undefined)?.label;

describe("presenceEvents", () => {
  const presence: Presence = {
    canvases: [
      { id: "b", name: "Roadmap", people: ["🤖 Ada", "Ann", "🤖 Ben", "Bo"] },
      { id: "a", name: "Demo", people: ["Ann"] },
      { id: "c", name: "Empty", people: [] },
    ],
    elsewhere: ["Cy", "Ann"],
  };

  it("counts each canvas's people, robots included, the dashboard's, and everyone once", () => {
    const events = presenceEvents(presence, 1000);
    expect(value(events, "Roadmap")).toBe(4);
    expect(value(events, "Demo")).toBe(1);
    expect(value(events, "Empty")).toBe(0);
    expect(value(events, DASHBOARD)).toBe(2);
    // Ann is in three places but counts once; robots count per canvas.
    expect(value(events, EVERYONE)).toBe(5);
    expect(label(events, EVERYONE)).toBe("Everyone online: 3 people, 2 robots");
  });

  it("labels each canvas with who's there, people before robots, up to three names", () => {
    const events = presenceEvents(presence, 1000);
    expect(label(events, "Roadmap")).toBe("Roadmap: Ann, Bo, 🤖 Ada and 1 more");
    expect(label(events, "Empty")).toBe("Empty: no one");
  });

  it("gives canvases with the same name, or the feed's own keys, a number, by id", () => {
    const events = presenceEvents(
      {
        canvases: [
          { id: "z", name: "Plan", people: [] },
          { id: "y", name: "Plan", people: ["Ann"] },
          { id: "x", name: EVERYONE, people: [] },
        ],
        elsewhere: [],
      },
      1000,
    );
    expect(value(events, "Plan")).toBe(1); // id y comes before z
    expect(value(events, "Plan (2)")).toBe(0);
    expect(label(events, "Plan (2)")).toBe("Plan (2): no one");
    expect(value(events, `${EVERYONE} (2)`)).toBe(0);
    expect(events.filter((e) => e.key === EVERYONE)).toHaveLength(1);
  });

  it("sends only events that pass normalize()", () => {
    const counter = FEEDS.find((f) => f.id === "app.online")!;
    expect(counter.kind).toBe("counter");
    const events = presenceEvents({ canvases: [{ id: "a", name: "x".repeat(200), people: ["Ann"] }], elsewhere: [] }, 1000);
    for (const e of events) expect(normalize(counter.id, counter.kind, e, 1000)).not.toBeNull();
  });
});

describe("presenceSource", () => {
  it("sends at once, then every 2 s, and a canvas that's gone once more at 0", () => {
    const { clock, advance } = fakeClock();
    let canvases: Presence["canvases"] = [{ id: "a", name: "Demo", people: ["Ann"] }];
    const sent: RawEvent[][] = [];
    const stop = presenceSource(() => ({ canvases, elsewhere: [] }), { clock }).start((events) => sent.push(events));
    expect(sent).toHaveLength(1);
    expect(value(sent[0]!, "Demo")).toBe(1);

    canvases = [{ id: "a", name: "Renamed", people: ["Ann"] }];
    advance(PRESENCE_EVERY_MS);
    expect(sent).toHaveLength(2);
    expect(value(sent[1]!, "Renamed")).toBe(1);
    expect(value(sent[1]!, "Demo")).toBe(0);

    advance(PRESENCE_EVERY_MS);
    expect(value(sent[2]!, "Demo")).toBeUndefined(); // only once
    stop();
    advance(PRESENCE_EVERY_MS * 3);
    expect(sent).toHaveLength(3);
  });
});
