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
| `geo_point` | `lat`, `lon`, `heading`, `speed`, `label` (the last three may be `null`); for aircraft, `aircraft` (`AircraftFacts`: `type`, `reg`, `category`, `altitude`, `ground`); for other vehicles, `vehicle` (one of `VEHICLE_KINDS`: `car`, `truck`, `bus`, `tram`, `subway`, `train`, `boat`, `ferry`, `ship`, `tanker`) | Map, Table |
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

- **A buffer** (`FeedBuffer` in `buffer.ts`): what a new viewer needs. Each key keeps its latest event (and a position its trail: see Trails under [On the client](#on-the-client)), and prices and counters keep their last 480 (`HISTORY_PER_KEY` in `src/shared/feeds.ts`, two minutes at the simulated rate), for the chart. A feed keeps at most 1000 keys (`LIMITS.feedKeysMax`; 100 alerts), dropping the ones updated longest ago. Positions also expire: a key whose latest `geo_point` is more than 5 minutes old (`CURRENT_FOR_MS` and `isCurrent()` in `src/shared/feeds.ts`) is dropped from snapshots (`FeedBuffer.prune()`) and hidden by pages (`latestEvents()`), so a vehicle that stops reporting leaves the map.
- **A pending batch** (`PendingBatch`): events since the last delivery. For every kind but `status_event`, a newer event replaces an older one of the same key (`COALESCE`), so 30 buses moving 5 times between deliveries cost 30 events, not 150. Every alert is kept.

Every `LIMITS.feedBatchMs` (250 ms) the hub adds each pending batch to its buffer and hands it to `deliver`, so a feed sends at most four messages a second however fast its source is. Events a source emits while starting go straight into the buffer, so the first snapshot already has them.

## Running only while watched

`syncFeeds()` in `index.ts` works out which feeds are wanted (`feedsOn()`: the feeds of the widgets on every canvas with someone on it, and every feed in `watching`: those watched on a widget's own page) and tells the hub (`want()`). It runs when people join or leave a canvas (`broadcastPresence()`), when a widget is added, changed or deleted (`widgetsChanged()`), and when a connection starts or stops watching a feed (`watchFeed()`: `feed.watch`, a new `hello`, or closing).

- A wanted feed that isn't running starts: its source's `start(emit)` is called.
- A feed no longer wanted keeps running for `LIMITS.feedIdleMs` (30 s), so a reload or a quick visit elsewhere doesn't reconnect to a service; then it's stopped and its buffer dropped.
- On shutdown, `feedHub.stopAll()` stops every source.

## Snapshot, then batches

A viewer never starts with an empty map:

1. After `hello`, the server sends the canvas's `snapshot` (with its `widgets`), then a `feed.snapshot` of each feed they use (`sendFeedSnapshot()`).
2. Then `feed.batch` messages, to everyone on each canvas that uses the feed (`deliverFeed()`).
3. When a widget brings a feed new to its canvas, everyone there gets that feed's `feed.snapshot` (`widgetsChanged()`).

A widget's own page works the same way for one feed: `feed.watch` puts the connection in `watching`, it gets the feed's `feed.snapshot` at once, and `deliverFeed()` sends it every batch of that feed, whatever canvas (if any) it's on.

A feed that is still starting gives an empty snapshot; its first batch follows.

## Slow connections

`deliverFeed()` checks each connection's `bufferedAmount` before sending. Over `LIMITS.feedBackpressureBytes` (1 MB), it skips the batch and remembers the feed (`behind`, a `WeakMap` per connection). On a later delivery, once the connection is under the limit again, it gets a fresh `feed.snapshot` of each skipped feed instead of the batch. A slow viewer so misses steps on the way, never the current state, and the server's memory doesn't grow with their queue.

## Simulated feeds

## Real feeds

`sources.ts` gives every feed's source (`feedSources()`, a function from a feed id to its `FeedSource`, which the hub calls when a feed starts); a test checks it has one for every id in `FEEDS` and every airport, and none for anything else. Only Oxyfi's needs a key.

**Feeds that need a key** name its environment variable in `needsKey` (`FeedInfo`). `feedSources()` gives such a feed a source only when the variable is set (read from its `env` argument), and `keyedFeeds()` lists those that have one for `GET /api/config` (`ClientConfig.keyedFeeds`; never the key itself). The client lists only those with `useFeeds()` (`src/client/config.ts`), in the dashboard's widgets and the toolbar's feed menu; a widget already on a canvas keeps its feed in the menu, and shows **Waiting**.

| Feed | Source | How |
|---|---|---|
| `mbta.vehicles` | The MBTA's public GTFS-Realtime vehicle positions, `https://cdn.mbta.com/realtime/VehiclePositions.pb`: about 600 buses, trains and ferries, about 70 KB | Polled every 15 s |
| `digitraffic.ships` | Fintraffic's Digitraffic AIS API, `https://meri.digitraffic.fi/api/ais/v1/locations?from=…` (positions from the last 5 minutes: about 550 ships, about 20 KB gzipped), and `/api/ais/v1/vessels` for names and ship types | Polled every 30 s; names every 30 minutes |
| `digitraffic.trains` | Digitraffic's railway API, `https://rata.digitraffic.fi/api/v1/train-locations/latest` (about 80 trains, 2 KB gzipped), and its GraphQL `currentlyRunningTrains` for their types and commuter lines | Polled every 15 s; types every 5 minutes |
| `aircraft.<IATA code>`, such as `aircraft.LHR` | adsb.lol's open ADS-B API, 60 nautical miles (`AIRCRAFT_RADIUS_NM`) around one of the airports in `AIRPORTS`: about 120 aircraft at Heathrow | Polled every 15 s |
| `oxyfi.trains` | Oxyfi's train positions through Trafiklab, `wss://api.oxyfi.com/trainpos/listen?v=1&key=…`: regional trains with Oxyfi's onboard routers, each once a second. Only with `OXYFI_API_KEY` | Streamed |
| `app.online` | This server: who's connected, by room (`presence()` in `index.ts`, from `onlineByCanvas()` and the index's room) | Sent every 2 s |
| `coinbase.crypto` | Coinbase Exchange's public market data WebSocket, `wss://ws-feed.exchange.coinbase.com`: BTC, ETH, SOL and DOGE in US dollars (`COINBASE_PRODUCTS`) | Streamed |

**Polling** (`pollingSource()` in `poll.ts`) is shared by the polled sources: it polls at once and then every `everyMs`, one request at a time, each abandoned after `timeoutMs` (10 s unless the source allows longer; logged as "timed out after 10 s", not as the `AbortError` it causes); logs a failure once, then once more when it works again, and keeps polling; skips polls while a `RetryLater` it was thrown says to wait; and aborts a request in flight when stopped, sending nothing after. Each start calls the source's `poller()` afresh, so what a poll remembers (an ETag, what was sent, in a `ChangeFilter`) starts again with the hub's emptied buffer. `boundedBody()` refuses a response over a size limit, by its `Content-Length` and again as read.

**GTFS-Realtime** is a Protocol Buffers file fetched over HTTP, not a stream. `gtfsVehicles()` (`gtfsVehicles.ts`) polls it every 15 s (`everyMs`), and:

- **Asks only for changes:** sends `If-None-Match` with the last `ETag`, so an unchanged file is a 304 with no body.
- **Sends only what moved:** remembers each vehicle's last position, speed and time, and emits only those that differ. A batch is the vehicles that reported since the last poll.
- **Maps the fields:** the key is the vehicle's id (else the entity's), the label its route (`routeLabel()`: "Route 66" for bus numbers, "Red" or "CR-Worcester" otherwise), its `vehicle` kind from a `kind` function if the source has one (`mbtaVehicleKind()`: Red, Orange and Blue lines are `subway`, Green and Mattapan `tram`, `CR-` routes `train`, `Boat-` routes `ferry`, others `bus`), `ts` the vehicle's timestamp (else the header's), speed converted from m/s to km/h. A vehicle `STOPPED_AT` a stop with no speed given is stopped (speed 0, hollow on the map).
- **Is careful:** a 5 MB limit (`GTFS_MAX_BYTES`), with the timeout and failure handling of `pollingSource()`.

`decodeVehiclePositions()` (`gtfsRealtime.ts`) reads the file without a protobuf library: about 200 lines that read only `FeedMessage` → `FeedEntity` → `VehiclePosition` (trip's `route_id`, position, `current_status`, timestamp, vehicle `id` and `label`) and skip every other field, as the format requires. Coordinates may be `float` or `double`. Deleted entities, trip updates, alerts and vehicles without a position are left out; anything that isn't valid Protocol Buffers throws `GtfsDecodeError`. Tests build messages with a small writer in `testkit.ts` (shared test helpers, with the fake clock; left out of the build), so no real feed is stored in the repository.

**Aircraft** (`adsbLolAircraft()` in `adsbLol.ts`) come from [adsb.lol](https://adsb.lol)'s open API, `/v2/point/<lat>/<lon>/<radius>` for 60 nautical miles around an airport (`aircraftSource()` in `sources.ts`): about 120 aircraft at Heathrow, about 70 KB, polled every 15 s. adsb.lol is run by volunteers from their receivers' data, needs no key or account, and publishes it under the Open Database Licence (ODbL). `aircraftToEvents()` turns its aircraft (readsb's JSON: `ac` and `now`) into positions: the key is the transponder's address (`hex`), the label the callsign (`flight`) or else the registration (`r`), speed from knots (`gs`) to km/h, heading the track; on the ground (`alt_baro: "ground"`) and not moving is stopped. The time is when the position was seen, `now` less `seen_pos` seconds. An aircraft is sent when it changed, and every 2 minutes anyway (`RESEND_MS`), so one parked at its gate doesn't expire from the map after 5 minutes. A 429 makes the source wait as long as `Retry-After` says (5 minutes if it doesn't).

The aircraft feed first used the OpenSky Network, which drops connections from cloud hosts, Railway's included, before any request is made, with or without an account (see `DECISIONS.md`, 71). Saved widgets on its old ids, `opensky.london` and then `aircraft.london`, are moved to `aircraft.LHR` when they're loaded (`RENAMED_FEEDS` in `protocol.ts`, and `upgradeWidget()` in `widgets.ts`, called by `WidgetStore`), and the old widget pages (`/widgets/aircraft.london`) redirect to the new one (`App.tsx`).

**Digitraffic** (`digitraffic.ts`) is Fintraffic's open data: Finland's shipping, railways and roads, under CC BY 4.0 (credited in each feed's `about`), with no key or account. It asks clients to name themselves in a `Digitraffic-User` header (`canvas-comments`) and to accept gzip, and answers 429 to those that ask too often (`RetryLater`, as for adsb.lol). Both sources use `getJson()`, with a 4 MB limit.

- **Ships** (`digitrafficShips()`, `shipsToEvents()`): each AIS position is keyed by the ship's MMSI and labelled with its name from the vessels list (`shipsByMmsi()`, fetched at start and every 30 minutes, `SHIPS_EVERY_MS`). Speed over ground is converted from knots, unknown at 102.3, and 0 (stopped) under half a knot (`STOPPED_KNOTS`), since a ship at anchor drifts; the heading is the ship's own, else its course over ground (AIS's "unknown" values, 511 and 360, are left out). Its `vehicle` is `aisShipKind()` of its AIS type, `ship` when the type isn't known. A position older than `CURRENT_FOR_MS` is left out (the API also lists ships that stopped reporting days ago, which `normalize()` would otherwise date as now), and one is sent only when the ship reported again (a `ChangeFilter` on its time), so a moored ship, which reports every 3 minutes, stays on the map.
- **Trains** (`digitrafficTrains()`, `trainsToEvents()`): keyed by train number, with speed in km/h as given and `vehicle: "train"`. The API gives no heading, so it's the bearing (`bearing()`) from where the train last was (`TrainTrail`) once it has moved 20 m (`MOVED_M`), and unknown before that. Labels come from GraphQL (`trainLabels()`): a commuter train by its line (**A train**), others by type and number (**IC 27**), with codes that don't read as names spelt out (`TRAIN_TYPES`: **Freight**, **Night train**). They're asked for every 5 minutes, and sooner, at most once a minute, when a train appears that isn't known, and kept once known (up to `MAX_LABELS`), since a train can go on reporting its position after it's no longer listed as running.

Digitraffic's road data has no feed: its maintenance vehicles (snowploughs, gritters) have no lasting id, a new one for each stretch of work, and report up to an hour late, so one truck would show several times; and it has no positions for other road vehicles, only counts at measuring points (see `DECISIONS.md`, 79).

**Oxyfi** (`oxyfi.ts`) streams GPS positions from the routers on board regional trains in Sweden (Värmlandstrafik, Norrtåg, Tåg i Bergslagen, Blekingetrafiken, Kalmar länstrafik; not SJ's), each train once a second, through Trafiklab. Each message is NMEA 2.2's `$GPRMC` sentence followed by Oxyfi's fields (`oxyfiEvent()`): `$GPRMC,142937,A,5948.7028,N,01307.9771,E,49.53,349.7,101212,1.8,E*3A,,1421.trains.se,,8955.public.trains.se@2012-12-10;8957.public.trains.se@2012-12-10,oxyfi`. Positions are degrees and minutes (`ddmm.mmmm`), speed knots, the track degrees, time and date UTC; only fixes (`A`) are used. The key is the vehicle (`1421.trains.se`), which keeps its number for life; the label is its first public train number (**Train 8955**), as on timetables, and none when it has only internal ones. The checksum isn't checked, since Trafiklab's sample has a wrong one; each field is checked instead. `oxyfiTrains()` keeps one WebSocket, like Coinbase's, but waits 5 s doubling to 10 minutes between attempts, since Oxyfi closes a connection when another opens with the same key, and replaces it after 10 minutes of silence (none run at night). The key goes in the address (`?v=1&key=`), so nothing that logs includes it. **Its log lines** say what happened: `Feed Oxyfi connected` once per start; `closed the connection (code 1006); Oxyfi said "authincorrect": check OXYFI_API_KEY` with the close's code and Oxyfi's last reply that wasn't a position (it says `authincorrect` for a wrong key, then closes), logged again only when the reason changes; and once per start, a position it couldn't read. Text from Oxyfi goes through `loggable()`: one line, at most 120 characters, and never the key.

**Aircraft by airport:** each airport is its own feed, `aircraft.<IATA code>`, so everyone watching the same airport shares one poll, and the hub starts only the airports someone is watching. The airports are `AIRPORTS` in `src/shared/airports.ts`: about 130 of the world's busiest, with their names, cities, countries and positions from [OurAirports](https://ourairports.com/data/) (public domain), written by `scripts/airports.mjs` (`npm run airports`). To add an airport, add its code to `CODES` in the script (and its city to `CITIES` if OurAirports names a suburb), and run it. `FEEDS` lists only Heathrow's (`DEFAULT_AIRPORT`), for the toolbar's menu and the dashboard; `feedInfo()` makes the others' `FeedInfo` from their airport (`airportFeed()`), once each, so anything that checks a feed id (the server's widget rules, `feed.watch`, the hub, the client) accepts any listed airport and refuses other codes. A `FeedInfo` with `airport` set shows the airport button in the widget's header (`AirportButton` in `src/client/canvas/AirportPicker.tsx`): a list of the airports, searched with `searchAirports()` in `src/client/airports.ts` (case and accents ignored; an exact code first, then cities, codes, words of a name, and countries by their English names from `Intl.DisplayNames`). It's in a portal on `document.body` with a fixed position, so it keeps its size at any zoom and the wheel scrolls it; a press or a wheel outside it closes it, since the canvas may move. Choosing an airport sends `onSetup(id, { feedId })`: on a canvas the widget's `feedId` changes (and the toolbar's feed for new widgets), like choosing a feed in the toolbar, so it can be undone; on a widget page the page goes to the airport's address.

**What the app knows about aircraft** (`src/client/aircraft.ts`): adsb.lol sends a type designator (`t`, ICAO's code, such as `B738`), a registration, an ADS-B emitter category (`A1` light to `A5` heavy, `A7` rotorcraft) and the barometric altitude, which `aircraftToEvents()` passes on in `aircraft` (altitude in metres; `normalize()` checks each: a designator is 2–4 capitals or digits, a category a letter A–D and a digit, an altitude within 30 km). Names, figures and shapes are the client's: `aircraftType()` looks a designator up in a table of about 200 common types (`ROWS`: maker, model, length, typical seats, cruising speed, `Shape`, pilots), written by hand from makers' published figures; `shapeForCategory()` stands in for a type it doesn't know; `airlineFor()` reads the airline from a callsign's first three letters (`AIRLINES`, about 200 ICAO airline codes, cargo airlines marked). Each airline may have tail colours (`TAILS`: the fin's colour, then up to three bands, written by hand from its livery, approximately) and, for a regional airline, whom it flies as (`FLIES_AS`: Envoy as **American Eagle**, with American's colours; SkyWest, which flies for several, has none). `TailFin` (`src/client/canvas/TailFin.tsx`) draws them as a swept fin with bands parallel to its leading edge, a thin outline for white fins, and a plain fin (`fill-line`) without colours; colours only, since logos are their owners' trademarks (see `DECISIONS.md`, 81). To add a type, add a row with the nearest shape preset (`NARROW`, `TAILJET`, `TP_HIGH`, `PISTON_HIGH`, `HELI`…) and check its drawing.

**Aircraft drawings** (`src/client/canvas/aircraftShapes.ts`) are made from a type's length and `Shape` (fuselage height, wing high or low, T-tail or not, where the engines are and what kind, an upper deck), not from pictures, so every type is drawn the same way. `sideView()` returns SVG paths in metres, nose at 0: an airliner's fuselage, fin, tailplane, wing, engines under the wings, on the tail or in the fin, windows spaced for the drawing's scale; light aircraft and helicopters have their own outlines. `AircraftSide` draws them with the theme's colours. On the map, `drawMap()` draws an aircraft (any point with `aircraft`) as `MARKER_PATHS` seen from above (swept wings for jets, straight for propellers, a rotor disc for helicopters), turned to its heading and sized by its length (`markerSize()`, 13 to 26 pixels).

**Vehicle markers** (`src/client/canvas/markers.ts`): a point with `vehicle` is drawn as that kind seen from above (`VEHICLE_PATHS`: a car with its windscreen, a truck's cab and trailer, a bus, a three-section tram, a three-car subway train, a train behind its locomotive, a boat, a ferry, a container ship with its holds, a tanker with its pipe deck), turned to its heading, at a size for its kind (`VEHICLE_SIZES`, 13 to 22 pixels). `markerFor()` chooses any point's marker: an aircraft's from its type or category, a vehicle's from its kind; points with neither stay dots. Every marker is a path in a box from −1 to 1, nose up, with windows and holds cut out as holes, and is drawn by `drawMarker()` in `widgetDraw.ts` with an outline in the card's colour, filled when moving and hollow when stopped. The summary names the kind (**Bus**, **Ferry**: `VEHICLE_NAMES`) and turns the same marker in its compass. A new feed of cars, trucks or ships only needs to set `vehicle` in its payloads. For ships from AIS, `aisShipKind()` (`ais.ts`) turns AIS ship type codes into kinds: 80–89 tanker, 70–79 and 90–99 ship (cargo and others), 60–69 and 40–49 ferry (passenger and high speed), other codes from 20 boat.

**Coinbase** (`coinbasePrices()` in `coinbase.ts`) is a WebSocket, so it streams rather than polls. On connecting it subscribes to the `ticker` channel (one message per trade, with its price and time, `tickerEvent()`) and `heartbeat` (every second, so a quiet market doesn't look like a dead connection). Coinbase sends each product's latest ticker on subscribing, so a new viewer starts with prices. Messages over 64 KB, or that aren't JSON, are ignored; an `error` message is logged. When the connection closes, the source reconnects after 1 s, doubling to at most a minute, back to 1 s once a ticker arrives; after 30 s without any message it replaces the connection. The socket is passed in (`connect`), so tests drive a fake one. BTC trades several times a second; the hub keeps each product's latest per batch, so clients still get at most four updates a second.

**People online** (`presenceSource()` in `presence.ts`) is a `counter` feed about the app itself. Every 2 s (`PRESENCE_EVERY_MS`) it reads `presence()`: each canvas with the names connected to it, and the names on the index or a widget page (`elsewhere`). `presenceEvents()` sends one event per canvas with anyone on it: the key is the canvas's name (cut to fit `LIMITS.feedKeyMax`; a second canvas of the same name, or one named like the totals, gets " (2)", in id order), the value how many people, and the label who ("Roadmap: Ann, Bo, 🤖 Ada and 1 more"). `Dashboard` counts `elsewhere`, and `Everyone` the distinct people plus each robot user per canvas (robots are names starting with `ROBOT_MARK`, always listed by `onlineByCanvas()` as on the dashboard, so the same robot on two canvases counts twice, as two pretend people). A canvas that empties is sent once more at 0 with "gone" in its label, then dropped. It's watched like any feed: it runs only while a widget or widget page shows it.

**Ranked feeds:** a feed marked `ranked` in `FEEDS` (only `app.online`) orders its keys by their latest value, largest first (`orderedKeys()` in `src/client/feeds.ts`), in the table, the key menu, the chart's lines (so **All** shows the busiest four) and the number's default key. A chart of several of its keys shows raw values, not % change (`chartData(feed, key, ranked)`), since counts of people compare directly.

**Prices keep eight significant digits** (`normalize()`), so DOGE at $0.04758 keeps its digits and BTC its cents. `formatValue()` shows values under 1 with four significant digits, and `formatPercent()` changes under 0.01% with two (−0.0043%), so a small move doesn't read as none.

**Words for positions:** a `geo_point` feed's `words` in `FEEDS` (`GeoWords`) name its keys and labels: "607 vehicles" and the **Vehicle** and **Route** columns by default (`GEO_WORDS`), "120 aircraft" and **Aircraft** and **Flight** for aircraft.

**Chart labels** at the line ends set the chart's right margin (`chartRight()` in `widgetDraw.ts`): wide enough for the longest ("BTC-USD 47,097"), at least 84 px and at most 40% of the chart; when the labels don't fit even then, they show the keys without their values.

**Paused:** each feed in `FEEDS` has `everyMs`, how often it usually sends. A widget says **Paused** after `pausedAfterMs(everyMs)`: 2.5 times that plus a second, at least 5 s (about 40 s for the MBTA).

**The poll timer:** a feed marked `polled` in `FEEDS` (the MBTA's and the aircraft) shows a small pie in place of the **Live** dot, filling clockwise from the last update over `everyMs` and staying full until the next arrives (`PollTimer` in `Widgets.tsx`), so a map that hasn't moved for 10 seconds reads as waiting for an update, not stuck. It's a CSS animation (`playback-countdown`, shared with the playback bar), keyed by the update's time so each update restarts it, with a negative `animation-delay` to start part-way; with reduced motion it moves in five steps. "When the last update was" is `FeedData.receivedAt`: a batch's arrival, or for a snapshot, its arrival less its `updatedMsAgo` (`FeedHub.updatedMsAgo()`, the server's time since the feed's last delivery), so someone who opens the canvas between updates sees the same timer as everyone else. Its tooltip and screen-reader text say how often ("updates every 15 seconds").

## Simulated feeds

`simulated.ts` has four made-up feeds, one of each kind, so widgets work without any outside service or key. Each takes a clock and a random function, so tests can run them step by step.

| Feed | What it does |
|---|---|
| `sim.vehicles` | 30 buses on 5 loop routes around a made-up town near 52.0, 5.0; each moves every second and sometimes waits at a stop (speed 0) |
| `sim.prices` | Four made-up symbols (`NORD`, `KITE`, `OPAL`, `VEGA`) on a random walk, every 200 ms |
| `sim.alerts` | A made-up service alert every 3 to 8 seconds, three at the start |
| `sim.riders` | Riders today (rising) and buses in service (27 to 30) |

## On the client

- **`FeedStore`** (`src/client/feeds.ts`) keeps each feed's keys and events outside React state, like `CursorStore`. `snapshot()` replaces a feed, `batch()` adds to it (and is ignored before a snapshot), each with the same per-key limits as the server. `useRealtime` clears it when a new canvas `snapshot` arrives.
- **Trails:** a `geo_point` key keeps only its latest event, so its earlier places are kept apart, as trails: `[lat, lon, ts]` points, by `extendTrail()` in `src/shared/feeds.ts`, which adds one at most every 5 seconds (`TRAIL_STEP_MS`) and only if it moved, keeps the last 12 (`TRAIL_POINTS`, a minute for a fast feed) and none more than 10 minutes (`TRAIL_MAX_AGE_MS`) before the newest, so a slow feed (ships) keeps its last few reports. The server's `FeedBuffer` keeps them while the feed runs (dropped with their key when it's pruned or pushed out, and with the feed when it stops, 30 seconds after its last viewer) and `feed.snapshot` sends them as `trails` (`FeedHub.trails()`, only keys with two places or more, left out when there are none), so someone who opens a map that others are watching sees the trails at once. At most 1000 keys × 12 points, a few hundred kB for the busiest feed before compression. The page's `FeedStore` starts from the snapshot's trails (`trails` on `FeedData`) and extends them by the same rules as batches arrive. `drawMap()` draws them first, under every marker (`drawTrail()`): a 2 px line in the series colour through the trail to the point's position now, each segment stronger, from 0.08 to 0.55 opacity (thicker and stronger for the picked or pointed-at point), skipping a segment across the date line.
- **Views** (`Widgets.tsx`) subscribe to one feed. The map and chart are drawn on a `<canvas>` (`widgetDraw.ts`), at most once per animation frame however many batches arrive, so hundreds of points don't become hundreds of DOM elements. The table and number are React components, re-rendered on the feed's version. Each widget has a hidden table for screen readers.
- **Colours:** series colours are `--series-1` to `--series-8` in `tokens.css`, in a fixed order, with their own dark values; they were checked for colour blindness and contrast. A key keeps its colour (by its place among the feed's keys). Text is never drawn in a series colour.
- **Rises and falls:** a price's **Change** in the table, the number view's change and the chart tip's percentages are coloured by sign (`changeColor()` in `Widgets.tsx`): `text-up` (green) above zero, `text-down` (red) below, `text-muted` at zero. `--up` and `--down` in `tokens.css` have a light and a dark value, each at least 4.5:1 on the card and the page; `--down` matches `--danger`. The ▲ or ▼ and the sign stay, so the colour is never the only cue. The chart's own drawing (lines and axis) doesn't use them.
- **Maps:** positions are placed in Web Mercator, the projection Google Maps uses (`worldX()`, `worldY()` and `project()` in `widgetDraw.ts`): at zoom z the world is 256 × 2^z pixels across. A map's view is a centre and a zoom (`MapView`), fitted to the positions with a 15% margin (`fitView()`), and kept while every position is inside it and fitting again wouldn't zoom in a whole level, so the map doesn't jitter or fetch new images as things move. With a Google Maps key (see [Google Maps](#google-maps)), the zoom is a whole number and the [Maps Static API](https://developers.google.com/maps/documentation/maps-static) draws the map under the dots; without one, or when the image fails, a faint grid does, and the zoom can be any number.
- **A point's summary:** tapping or clicking a point opens `PointSummary` (`PointSummary.tsx`) beside it: label (and for aircraft the airline, `airlineFor()`, its `TailFin` and whom it flies as; for other vehicles their kind), a speed gauge (`SpeedGauge`, a half circle up to the feed's `topSpeed`, `TOP_SPEED` by default, with a mark at the type's `cruise`), a compass (`HeadingDial`: the point's own marker turned to its heading, and `compassPoint()`, one of eight directions, with degrees), position and how long since it reported (`useNow()`, every second). An aircraft's adds `AircraftFacts`: its type drawn from the side (`AircraftSide`), its maker and model, registration, typical seats, crew (`crewLabel()`: pilots, and one cabin crew per 50 seats; none for cargo airlines), engines, length, and its altitude. On a wide screen with a mouse (`WIDE` and not `TOUCH`) and a map at least 560 px wide (`DOCK_MIN_WIDTH` in `Widgets.tsx`), it's `docked`: a panel at the map's right, its full height less 22 px at the bottom (`CREDIT_ROOM`) so Google's map credit stays visible, as Google's terms require. Otherwise it's beside the point, on the side with room, vertically centred on it as far as the widget allows (its height from a `ResizeObserver`), and follows it. Either way it scrolls when taller than the widget. The map's `<canvas>` notes the pointer at `pointerdown` and waits for its `pointerup` on `window` in the capture phase, since the widget's frame captures the pointer; within `CLICK_SLOP` it's a tap, and `pointNear()` finds the dot within 22 screen pixels for touch (`TOUCH`) or 12 for a mouse, divided by the canvas's zoom. A tap away from any dot closes it, as do its × and Escape. The open point is drawn last, larger, with a ring (`drawMap()`'s `pickedKey`), and found among the drawn points (`mapPoints()`), so it closes when the point expires. The card stops `pointerdown`, so pressing it doesn't select or move the widget. With the comment tool (`commenting` on `BodyProps`), taps don't open it.
- **Previous and next in a summary:** `StepBar` at the top of `PointSummary` has previous and next buttons, the position (`3 of 41`, a fixed width so the buttons don't move as the count changes) and the ×. `MapView` works out `tableOrder()` (`widgetDraw.ts`: each key's latest in the table's order, which `DataTable` uses too) while a point is open, and passes its `position` and `onStep`, which sets the picked key to `stepKey()` of the order as it is at that render. `stepKey()` finds the open key in the current order and returns its neighbour, wrapping round, so points that arrived or expired since don't shift or skip anything; if the open key is gone it returns the first or last. ← and → step too, handled on the summary's own `onKeyDown` (so only while focus is in it), not on `window`, where they step through playback. With fewer than two points the buttons are disabled rather than hidden, so nothing moves when a second arrives.
- **Summary below the map:** when a map is at least `BELOW_MIN` (160 px) taller than wide and not `docked`, `MapView` shows the summary `below` it (`placement` on `PointSummary`): the map's drawing, picture and hit testing use a shorter height from `mapHeight()` (`widgetDraw.ts`): the body's height less the summary's and `BELOW_GAP`, no taller than a square and no shorter than 60% of one, a square until the summary is measured. `PointSummary` measures what it shows inside its scrolling box with a `ResizeObserver` and reports it with `onHeight`; below the map it's the body's width, from the map's bottom to the body's, and scrolls if it's still too tall. The map is refitted to its new height like any resize.
- **Searching a table:** `DataTable` has a search box when given `search` (`TableView` passes it; the screen-reader copy under drawn views doesn't). The query is kept by `WidgetFrame` and `StandaloneWidget` (`search` and `onSearch` on `BodyProps`), so it survives switching view, and is cleared when the feed changes; it's this person's only, not saved. `searchRows()` (`tableSearch.ts`) filters `tableOrder()`'s rows by `searchText()`: the key and each field the row or the summary shows, plain (lower case, no accents), fields apart so a phrase can't span two. Rows containing the whole query win; with none, rows with every word. The count beside the box is a fixed width, so the box doesn't change size. The frame's `onPointerDown` skips `input`, so pressing the box doesn't drag the widget, and the canvas's keys ignore inputs. The map's previous and next go through every point, not only the ones the search found.
- **From the table:** a position feed's table (`DataTable`) is given `onShowOnMap` (`BodyProps`) by `WidgetFrame` and `StandaloneWidget`: a click on a row, or its key's button (`Show <key> on the map`, for the keyboard), sets the frame's `pick` and switches the view to `map` with `onSetup()` (on a canvas a `widget.update` through `useUndo()`, so it's undoable and everyone sees the map). `MapView` starts with `pick` as its picked point, so the summary opens there. Rows carry `data-show-on-map`, which the frame's `onPointerDown` skips like buttons, so the click isn't captured as a drag. Choosing a view in the header clears `pick`, so switching back to the map later doesn't open it again. Not on a read-only canvas, nor with the comment tool.
- **Charts:** one axis. Several series are shown as the change in % since the start of the window, so different prices can share it; each line is named at its end, with at most four lines (the rest are listed as "+N more"). The window is the last two minutes, or less while the feed is young.
- **Thumbnails:** each view registers a snapshot with `registerSnapshot()`, so the canvas's thumbnail shows the drawing (see [Canvas internals](canvas.md#thumbnails)).
- **A widget on its own page** (`/widgets/<feed id>`, `WidgetPage.tsx`): `useRealtime(author, color, null, feedId)` connects like the dashboard and sends `feed.watch` after every `hello`. `StandaloneWidget` in `Widgets.tsx` shows the same header and views as on a canvas, sized by a `ResizeObserver`, with a `WorldContext` whose points are the body's own pixels (for the hover tips). Its view and key are the page's state, kept in the address (`?view=`, `?key=`; `widgetPath()` in `route.tsx`) with `history.replaceState()`, not saved. The dashboard lists every feed in `FEEDS` with a link to its page (`WidgetList` in `CanvasIndex.tsx`, with `WidgetCard` from `WidgetCard.tsx`), and **All widgets** links to the widgets page.
- **The widgets page** (`/widgets`, `WidgetsIndex.tsx`): every feed `useFeeds()` lists, in sections by kind (`SECTIONS`) as `WidgetCard`s, then **Aircraft near airports**: `AirportMap` (`AirportMap.tsx`) and one link per airport in `AIRPORTS` to `aircraft.<code>`, which `FEEDS` lists only for the default airport. `AirportMap` is a Maps Static API image of the world (`staticMap()` from `widgetDraw.ts`), at the smallest whole zoom at least as wide as the map up to 2, and stretched to fit. There's one image per zoom and theme, so resizing seldom asks for another; without a key, it shows a plain background. It shows latitudes 72° N to 52° S, and places a dot per city (`citiesOf()` in `airports.ts`) in percentages with `worldX()` and `worldY()`. Dots closer than `DOT_ROOM` pixels at the current width are merged (`groupNear()`). A dot with one airport is a `Link` to it. A dot with several is a button that opens a list of them, which Escape or a click outside closes. On hover or focus, a tip names the dot's airports. **Find a widget** filters the cards by name and description (`fold()`, so accents don't matter) and the airports with `searchAirports()` (`airports.ts`: code, city, airport name, country); a word such as "aircraft" or "flights", or its beginning, shows every airport. What's typed is kept in `?q=` with `history.replaceState()`. Sections with nothing to show are left out. The page opens no connection: nothing on it changes. A widget's page links back to it in its breadcrumb.
- **Live or paused:** the header shows **Live**, **Waiting** (no data yet) or **Paused** (nothing for `pausedAfterMs()` of the feed's `everyMs`; see [Real feeds](#real-feeds)).

## Google Maps

Maps are images from Google's Maps Static API, one per view, under the `<canvas>` with the positions (`MapView` in `Widgets.tsx`).

- **The key** is `GOOGLE_MAPS_API_KEY` on the server, sent to the browser by `GET /api/config` (`ClientConfig` in `src/shared/config.ts`; `useConfig()` in `src/client/config.ts` fetches it once). A browser key is public by nature: anyone using the app can read it, so it must be restricted in Google Cloud to the app's address and to the Maps Static API (see [Deployment](deployment.md#google-maps)). Without it, maps show the grid.
- **The image** (`staticMap()` in `widgetDraw.ts`) is centred on the view at its whole zoom, `scale=2` for sharp screens, the widget's size up to 640 pixels a side (the API's limit). A larger widget asks for half the size one zoom out (a quarter, two out), which covers the same area, and shows it stretched. It's centred in the widget and cropped by it; since positions depend only on the centre and zoom, an image keeps lining up while a widget is resized, and a new one is asked for 0.4 s after resizing stops (`useSettled()`). A new image fades in once it has loaded; until then, and if it fails, the grid shows.
- **Styles:** both themes are muted so the blue positions stand out (`MAP_STYLE_LIGHT`, `MAP_STYLE_DARK`, as `style` parameters): grey land, pale or dark grey-blue water, white or dark roads, and no points of interest or road-number shields (`MAP_STYLE_COMMON`). Only road icons are hidden: hiding every label icon (`element:labels.icon`) also hides towns' names when zoomed out, where Google draws a town as a dot and its name. Changing theme asks for a new image.
- **Google's logo and terms** are part of the image, at its bottom. The widget's own caption ("30 vehicles · hollow: stopped") is at the top so it doesn't cover them, on a solid card background so it reads over any map.
- **Thumbnails:** the image is loaded with `crossOrigin="anonymous"` (Google answers with `Access-Control-Allow-Origin: *`), so a canvas's thumbnail can include it.
- **Cost:** each image is one Static Maps request, billed by Google after the monthly free allowance; the browser caches them, and a widget asks again only when its view, size or theme changes. Nothing is cached or stored by the server.

## Adding a real source

A source is a `FeedSource`: `start(emit)` connects, calls `emit()` with `RawEvent`s, and returns a function that disconnects. To add one:

1. Add the feed to `FEEDS` in `protocol.ts` (id, name, about, kind, `everyMs`), and the same id to `FeedId` in `public/asyncapi.yaml`.
2. Write the source in `src/server/feeds/`, mapping the service's messages to `RawEvent`s: with `pollingSource()` for a service you poll, or like `coinbasePrices()` for a WebSocket (reconnect with a growing delay, and watch for silence). The hub only starts and stops it.
3. Add it to `feedSources()` in `sources.ts`.
4. Add a line to the user guide's feeds list (`user-guide/widgets.md`).

**Keys and secrets** go in environment variables on Railway, read by the source. Never in `protocol.ts`, the repository, the docs or a message to clients. Without its variable, a source shouldn't be listed.

Some services aren't WebSockets: GTFS-Realtime transit feeds are Protocol Buffers fetched over HTTP, and adsb.lol's aircraft API answers one request at a time. Their sources poll with `pollingSource()`, like `gtfsVehicles()` and `adsbLolAircraft()`; the hub doesn't care how events arrive. A service that asks you to slow down (HTTP 429) should be answered with `RetryLater`, like adsb.lol's. Check that a service accepts connections from cloud hosts before relying on it: some, such as OpenSky, don't. Another agency's GTFS-Realtime vehicle positions need only a new entry in `feedSources()` with its URL, and `headers` for a key read from an environment variable if it wants one. Respect each service's rate limits: the hub runs a feed at most once however many people watch it, which is what keeps the load to one connection per service.

## Limits

| Limit | Value |
|---|---|
| Widgets per canvas | `LIMITS.widgetsMax` (50) |
| Widget size | 160 to 2000 world pixels a side |
| Batch interval | `LIMITS.feedBatchMs` (250 ms) |
| Idle stop | `LIMITS.feedIdleMs` (30 s) |
| Keys per feed | 1000 (alerts: 100) |
| Positions count for | 5 minutes after their last update |
| Polled response | 10 s timeout (a source can allow longer, `timeoutMs`); 5 MB for a GTFS-Realtime file, 2 MB for aircraft |
| WebSocket message | 64 KB; reconnect after 1 s to 1 min; replaced after 30 s silent |
| History per key | 480 events for prices and counters, 1 for the others |
| Slow connection | `LIMITS.feedBackpressureBytes` (1 MB) waiting |

Feeds are in memory on the one server, like everything else (see `DECISIONS.md`, 68 to 71).
