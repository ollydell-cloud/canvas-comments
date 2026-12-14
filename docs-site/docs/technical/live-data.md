---
title: Live data
sidebar_label: Live data
---

# Live data

Widgets show live data on a canvas: vehicles on a map, prices on a chart, alerts in a table, a number. The widget is saved like a note (see [Data model](data-model.md#widget)); the data isn't. It comes from **feeds** that the server runs, in memory, only while someone is watching.

```
source ──raw events──▶ normalize() ──▶ FeedHub ──batch every 250 ms──▶ deliverFeed() ──▶ feed.batch
(a service or                          buffer per feed                 per canvas, per          to each
 a simulation)                         (snapshot)                      connection               viewer
```

The server is in `src/server/feeds/`; the client side in `src/client/feeds.ts` and `src/client/canvas/Widgets.tsx`.

## Feeds and kinds

Every feed is listed in `FEEDS` in `src/shared/protocol.ts`, with its id, name, a sentence about it, and its **kind**. The kind decides the shape of the payload and which views can show it (`VIEWS_FOR_KIND`):

| Kind | Payload | Views |
|---|---|---|
| `geo_point` | `lat`, `lon`, `heading`, `speed`, `label` (the last three may be `null`) | Map, Table |
| `price_tick` | `price` | Chart, Number, Table |
| `status_event` | `level` (`info`, `warning`, `critical`), `text` | Table |
| `counter` | `value`, `label` | Number, Chart, Table |

Each event belongs to a **key** within its feed: a vehicle, a symbol, an alert, a counter. A widget can show one key (`key`) or all of them (`key: null`). The server refuses a widget whose view doesn't fit its feed's kind (`requireCompatible()` in `widgets.ts`), and the toolbar only offers views that fit.

## The envelope

Every event, whatever its source, reaches clients in one shape, `FeedEvent`:

```json
{ "feedId": "sim.vehicles", "kind": "geo_point", "key": "bus-12", "ts": 1765720000000,
  "payload": { "lat": 52.0123, "lon": 5.0042, "heading": 90, "speed": 8.3, "label": "Line 2" } }
```

A source only gives `key`, an optional `ts` and the payload (`RawEvent`); the hub adds `feedId` and `kind` from `FEEDS`.

## Normalising

`normalize(feedId, kind, raw, now)` in `normalize.ts` checks every event before it's kept, and returns `null` for one that doesn't fit, which is dropped:

- **Key:** text, trimmed, 1 to `LIMITS.feedKeyMax` (64) characters.
- **Time:** a missing `ts`, or one more than a day away from the server's clock, becomes now.
- **Numbers:** finite, or the event is dropped. Latitudes and longitudes must be on the globe, rounded to 6 decimals; headings are wrapped to 0–360; prices must be above 0; prices and counters are rounded to 4 decimals. A missing or negative speed, or a missing heading, becomes `null`.
- **Text:** control characters removed and spaces collapsed; a status's text cut to 280 characters, labels to 80. A status without text is dropped; an unknown level becomes `info`.

Clients never send feed events, so the server's own sources are the only input; normalising still protects clients from a source that changes its format.

## Batching

`FeedHub` (`hub.ts`) keeps, for each running feed:

- **A buffer** (`FeedBuffer` in `buffer.ts`): what a new viewer needs. Each key keeps its latest event, and prices and counters keep their last 480 (`HISTORY_PER_KEY` in `src/shared/feeds.ts`, two minutes at the simulated rate), for the chart. A feed keeps at most 500 keys (`LIMITS.feedKeysMax`; 100 alerts), dropping the ones updated longest ago.
- **A pending batch** (`PendingBatch`): events since the last delivery. For every kind but `status_event`, a newer event replaces an older one of the same key (`COALESCE`), so 30 buses moving 5 times between deliveries cost 30 events, not 150. Every alert is kept.

Every `LIMITS.feedBatchMs` (250 ms) the hub adds each pending batch to its buffer and hands it to `deliver`, so a feed sends at most four messages a second however fast its source is. Events a source emits while starting go straight into the buffer, so the first snapshot already has them.

## Running only while watched

`syncFeeds()` in `index.ts` works out which feeds are wanted (`feedsOn()`: the feeds of the widgets on every canvas with someone on it) and tells the hub (`want()`). It runs when people join or leave a canvas (`broadcastPresence()`), and when a widget is added, changed or deleted (`widgetsChanged()`).

- A wanted feed that isn't running starts: its source's `start(emit)` is called.
- A feed no longer wanted keeps running for `LIMITS.feedIdleMs` (30 s), so a reload or a quick visit elsewhere doesn't reconnect to a service; then it's stopped and its buffer dropped.
- On shutdown, `feedHub.stopAll()` stops every source.

## Snapshot, then batches

A viewer never starts with an empty map:

1. After `hello`, the server sends the canvas's `snapshot` (with its `widgets`), then a `feed.snapshot` of each feed they use (`sendFeedSnapshot()`).
2. Then `feed.batch` messages, to everyone on each canvas that uses the feed (`deliverFeed()`).
3. When a widget brings a feed new to its canvas, everyone there gets that feed's `feed.snapshot` (`widgetsChanged()`).

A feed that is still starting gives an empty snapshot; its first batch follows.

## Slow connections

`deliverFeed()` checks each connection's `bufferedAmount` before sending. Over `LIMITS.feedBackpressureBytes` (1 MB), it skips the batch and remembers the feed (`behind`, a `WeakMap` per connection). On a later delivery, once the connection is under the limit again, it gets a fresh `feed.snapshot` of each skipped feed instead of the batch. A slow viewer so misses steps on the way, never the current state, and the server's memory doesn't grow with their queue.

## Simulated feeds

`simulated.ts` has the four feeds the app has now, so widgets work without any outside service or key. Each takes a clock and a random function, so tests can run them step by step.

| Feed | What it does |
|---|---|
| `sim.vehicles` | 30 buses on 5 loop routes around a made-up town near 52.0, 5.0; each moves every second and sometimes waits at a stop (speed 0) |
| `sim.prices` | Four made-up symbols (`NORD`, `KITE`, `OPAL`, `VEGA`) on a random walk, every 200 ms |
| `sim.alerts` | A made-up service alert every 3 to 8 seconds, three at the start |
| `sim.riders` | Riders today (rising) and buses in service (27 to 30) |

## On the client

- **`FeedStore`** (`src/client/feeds.ts`) keeps each feed's keys and events outside React state, like `CursorStore`. `snapshot()` replaces a feed, `batch()` adds to it (and is ignored before a snapshot), each with the same per-key limits as the server. `useRealtime` clears it when a new canvas `snapshot` arrives.
- **Views** (`Widgets.tsx`) subscribe to one feed. The map and chart are drawn on a `<canvas>` (`widgetDraw.ts`), at most once per animation frame however many batches arrive, so hundreds of points don't become hundreds of DOM elements. The table and number are React components, re-rendered on the feed's version. Each widget has a hidden table for screen readers.
- **Colours:** series colours are `--series-1` to `--series-8` in `tokens.css`, in a fixed order, with their own dark values; they were checked for colour blindness and contrast. A key keeps its colour (by its place among the feed's keys). Text is never drawn in a series colour.
- **Charts:** one axis. Several series are shown as the change in % since the start of the window, so different prices can share it; each line is named at its end, with at most four lines (the rest are listed as "+N more"). The window is the last two minutes, or less while the feed is young.
- **Thumbnails:** each view registers a snapshot with `registerSnapshot()`, so the canvas's thumbnail shows the drawing (see [Canvas internals](canvas.md#thumbnails)).
- **Live or paused:** the header shows **Live**, **Waiting** (no data yet) or **Paused** (nothing for 5 seconds).

## Adding a real source

A source is a `FeedSource`: `start(emit)` connects, calls `emit()` with `RawEvent`s, and returns a function that disconnects. To add one:

1. Add the feed to `FEEDS` in `protocol.ts` (id, name, about, kind), and the same id to `FeedId` in `public/asyncapi.yaml`.
2. Write the source in `src/server/feeds/`, mapping the service's messages to `RawEvent`s. Reconnect with a delay after errors; the hub only starts and stops it.
3. Add it to the `sources` the hub is created with in `index.ts`.
4. Add a line to the user guide's feeds list (`user-guide/widgets.md`).

**Keys and secrets** go in environment variables on Railway, read by the source. Never in `protocol.ts`, the repository, the docs or a message to clients. Without its variable, a source shouldn't be listed.

Some services aren't WebSockets: GTFS-Realtime transit feeds are Protocol Buffers fetched over HTTP, and OpenSky's aircraft API is polled and rate-limited. Their sources poll on a timer inside `start()`; the hub doesn't care how events arrive. Respect each service's rate limits: the hub runs a feed at most once however many people watch it, which is what keeps the load to one connection per service.

## Limits

| Limit | Value |
|---|---|
| Widgets per canvas | `LIMITS.widgetsMax` (50) |
| Widget size | 160 to 2000 world pixels a side |
| Batch interval | `LIMITS.feedBatchMs` (250 ms) |
| Idle stop | `LIMITS.feedIdleMs` (30 s) |
| Keys per feed | 500 (alerts: 100) |
| History per key | 480 events for prices and counters, 1 for the others |
| Slow connection | `LIMITS.feedBackpressureBytes` (1 MB) waiting |

Feeds are in memory on the one server, like everything else (see `DECISIONS.md`, 68).
