---
title: Live data widgets
sidebar_label: Live data widgets
---

# Live data widgets

A widget shows live data on the canvas: vehicles moving on a map, prices on a chart, alerts in a table, or one big number. The data updates by itself, several times a second, for everyone who has the canvas open. You can pin comments to a widget like to anything else on the canvas.

Each widget shows one **feed**, a stream of live data. These are real:

- **Boston buses and trains (MBTA)**: every bus, train and ferry the MBTA (Boston's public transport) is running, where it is now.
- **Ships off Finland (Digitraffic)**: ships in Finnish waters and the northern Baltic, from Fintraffic, Finland's traffic agency: cargo ships, tankers, ferries, icebreakers, tugs and smaller boats, each with its name.
- **Trains in Finland (Digitraffic)**: every train running in Finland, also from Fintraffic: intercity trains (**IC 27**), Pendolinos (**S 47**), Helsinki's commuter trains by line (**A train**), night trains and freight trains.
- **Trains in Sweden (Oxyfi)**: regional trains in Värmland, Bergslagen, Norrland, Blekinge and Kalmar, each updated every second, from the routers on board, through Trafiklab. SJ's intercity trains aren't included. This feed is listed only where the app has been given a Trafiklab key.
- **Aircraft near London (LHR)**: aircraft within about 110 km (60 nautical miles) of an airport, from adsb.lol, which shares data from volunteers' receivers. It starts at London Heathrow; [choose another airport](#choose-the-airport) from a list of over a hundred of the world's busiest, or [use your location](#aircraft-around-you).
- **Crypto prices (Coinbase)**: Bitcoin, Ether, Solana and Dogecoin in US dollars, with every trade on Coinbase.

One shows this app itself:

- **People online (this app)**: how many people are online now on each canvas, on the dashboard, and in all, robot users included, so you can see which canvases are busiest.

The others are **simulated**, made-up buses, prices, service alerts, rider numbers and aircraft, so you can try every kind of widget. **Aircraft (simulated)** shows made-up flights between European airports, with their routes, taking off, flying and landing: everything an aircraft map can show, whatever the time of day.

You can put a widget on a canvas, or [watch it on its own page](#watch-a-widget-on-its-own-page) from the dashboard.

![Four widgets on a canvas: buses as dots on a map, four prices as lines on a chart, a table of service alerts, and the number of riders today. The price chart is selected, with Chart, Number and Table above it](img/widgets.jpg)

## Watch a widget on its own page

You don't need a canvas to watch a feed. The dashboard shows a few of the feeds under **Live data widgets**: select one to open it on its own page, as large as your window. On a phone, the page leaves out its line describing the feed, to give the widget more room.

To see every widget, select **All widgets** next to that heading. The **Widgets** page sorts them by what they show: **Maps**, **Prices**, **Alerts** and **Counts**. Last comes **Aircraft near airports**: **Use my location** (see [Aircraft around you](#aircraft-around-you)), a map of the world with a dot on each airport, then a list of every airport with its code, city and country.

- **On the map,** point at a dot to see its airport. Select it to open that airport's aircraft.
- **A city with several airports,** such as London or Tokyo, has one dot. So do airports too close together to tell apart on a small map, such as many of Europe's on a phone. Selecting the dot lists its airports: choose one. Press **Esc** or click elsewhere to close the list.

- Type in **Find a widget** to narrow the list. You can type a widget's name, a city (`tokyo`), an airport code (`LHR`) or a country (`finland`). The line under the box says how many widgets match, and the map shows only the matching airports.
- The page's address keeps what you typed, so the browser's back button returns to the same list.

### Follow a flight

Type a flight number in **Find a widget**, such as **AT270** or **BA 256**, as it's printed on a ticket or departure board. A **Flight** card appears first, with the flight's callsign (the name the aircraft broadcasts: **AT270** is **RAM270**, Royal Air Maroc), its airline and its route (**Casablanca (CMN) → Cairo (CAI)**). Select it to open the flight on its own map, wherever it is in the world.

- The flight's summary opens as soon as the aircraft is found, so its airline, type, speed, height and route are there straight away. Close it with **Esc** or by clicking the map away from the aircraft; it stays closed, and opens again when you click the aircraft.
- The map shows the aircraft with its route: a faint line from where it left to where it is now, and a dashed line on to where it's going, with each airport marked by its code. On a computer, the route is fitted to the part of the map beside the summary, so nothing hides behind it. The lines go through the aircraft, since flights rarely fly straight: they go round closed airspace and weather.
- It updates about every 30 seconds.
- If the flight isn't in the air, or no receiver can hear it (over oceans, for example), the map says so and shows the aircraft as soon as one does.
- Some flights say **Route not known**: routes come from a database people add to, which doesn't have every flight. You can still follow the aircraft.
- You can also type the callsign itself, such as **RAM270**.

- Choose how it's shown at its top right, as on a canvas: **Map**, **Chart**, **Number**, **Table** or, for aircraft, **3D**, whichever suit the feed, and **Which one** for a single price or count.
- For aircraft, choose the airport with the button showing its code, such as **LHR** (see [Choose the airport](#choose-the-airport)). Each airport has its own page and address.
- The page's address keeps your choice, so you can bookmark it or send it to someone and it opens the same way.
- Nothing on the page is saved and there's nothing to comment on. To discuss the data, add the widget to a canvas.
- Select **Widgets** at the top left to go back to every widget, or **Dashboard** to go back to your canvases.

## Add a widget

1. Select **Widget** in the toolbar, or press **W**.
2. Choose its feed in the menu in the bar that opens: **Buses (simulated)**, **Prices (simulated)**, **Service alerts (simulated)**, **Riders (simulated)**, **Aircraft (simulated)**, **Boston buses and trains (MBTA)**, **Aircraft near London (LHR)**, **Crypto prices (Coinbase)** or **People online (this app)**.
3. Click where the widget should go.

Or drag **Widget** from the toolbar and drop it where it should go. To add one in the centre of the view without the mouse, press **W** twice.

The widget fills with data straight away. Its top right corner says **Live** while data is arriving, **Paused** when nothing has come for longer than usual for that feed (a few seconds for simulated and crypto feeds, about 40 seconds for the MBTA and aircraft), and **Waiting** before the first data arrives.

A table or map widget's controls sit on one row: its name, the **Search** box, **Map** and **Table** (and **3D** for aircraft), and for aircraft the airport. On a phone, to fit, the name is left out (the page's title or the canvas shows it), and **Live** is shown by its dot or timer alone.

## Ways to show a feed

Each feed can be shown in the ways that suit its data:

| Feed | Shown as |
|---|---|
| **Buses**, **Boston buses and trains**, **Ships**, **Trains in Finland**, **Trains in Sweden**, **Aircraft** | **Map**: each vehicle is a dot on a map, with a short line showing which way it's going; each aircraft is a small plane (or helicopter) pointing the way it's flying, larger for bigger aircraft. Boston's vehicles are drawn as what they are: buses, trams, subway trains, commuter trains and ferries, each pointing the way it's going. Ships are drawn as cargo ships, tankers, ferries or boats, by the type each ship reports, and Finland's trains as trains. Other feeds can show cars and trucks the same way. A light trail behind each one shows where it has been in about the last minute, fading towards its oldest end (for ships, their last few reports). Trails are recorded while anyone is watching the map, so if someone else already has it open, you see the trails at once; if nobody had, they grow as you watch. A hollow one has stopped (an aircraft parked on the ground). Point at one to see its route or flight, and its speed. Tap or click one to open [its summary](#a-vehicles-or-aircrafts-summary). Or **Table**: one row per vehicle; tap or click a row (or its name, from the keyboard) to switch to **Map** with that one's summary open. On a canvas this changes the widget for everyone, like choosing **Map**, and you can undo it |
| **Aircraft** (around an airport, around your location, or simulated) | Also **3D**: see [Aircraft in 3D](#aircraft-in-3d) |
| **Prices**, **Crypto prices** | **Chart**: up to four prices as lines over the last two minutes. With more than one line, the chart shows how much each has gone up or down since the left edge, so they fit on one scale. Each line is named at its end, with its latest price. Point at the chart to see the values at that moment. Or **Number** (one price, large) or **Table** |
| **Service alerts** | **Table**: the latest alerts first, each with its level (**Info**, **Warning** or **Critical**) |
| **People online** | **Table**: one row per canvas with someone on it, busiest first, with who's there (robot users have 🤖 before their names). **Dashboard** counts people on the dashboard and on widget pages, and **Everyone** everyone online, each person once. Or **Chart** (the busiest four, as numbers of people) or **Number** (**Everyone** unless you choose a canvas) |
| **Riders** | **Number**: one value, large, with how much it changed while you've had the canvas open. Or **Chart** or **Table** |

### Colours on the map

On some maps, the colour of each vehicle says which service it is, on top of its shape saying what kind of vehicle it is. A key at the top left of the map lists the colours on it, one per line, and how many of each. When the list would cover too much of the map, on a small widget or a phone, it's folded away: select **Colours** at the top of the map to open or close it:

| Widget | Colours |
|---|---|
| **Trains in Finland** | **InterCity** (IC trains), **Pendolino** (S trains), **Night train**, **Commuter** (the lettered Helsinki-area lines, such as the A train), **Regional**, **Freight**, and grey for **Other** (trains whose type isn't known) |
| **Boston buses and trains** | **Red Line**, **Orange Line**, **Blue Line**, **Green Line**, **Commuter Rail**, **Ferry** and **Bus**, close to the lines' own colours, and grey for **Other** |
| **Buses (simulated)** | One colour per route, **Route 1** to **Route 5** |
| **Aircraft** around an airport, and **Aircraft (simulated)** | One colour per airline, for the eight airlines with the most aircraft on the map (the key lists them, most first), and grey for **Other**: the rest, and aircraft whose airline the app doesn't know |

An airline's colour is its own, from its tail fin (Wizz Air's magenta, British Airways' red), when that colour shows up on the map's background; otherwise it's one of the app's colours. White, black and grey fins don't count, since they don't tell airlines apart. Two airlines can have similar colours (Lufthansa and Aegean are both dark blue), so check the key or the summary. An airline keeps its colour while it stays among the eight, even as the numbers change.

Other maps, such as ships and trains in Sweden, use one colour: their shapes tell them apart (Sweden's trains don't say what type they are). Select a colour in the key to show only that group: it puts its name in the **Search** box (selecting **Ferry** shows only the ferries, on the map and in the table). Select it again, or clear the search, to show everything. The colour isn't the only clue: the key, a vehicle's summary and the table all name its group, and you can search for a group by name, such as **pendolino**, **commuter rail** or **wizz air**.

In the table, each vehicle's name or route starts with its marker's shape in its colour, so the table matches the map; point at it to see the group's name. **Boston buses and trains** and **Ships off Finland** tables have a **Type** column saying what each vehicle is (**Bus**, **Tram**, **Subway**, **Train**, **Ferry**; **Ship**, **Tanker**, **Boat**). Aircraft tables have an **Airline** column, with the airline's tail fin (worked out from the flight number; **–** when the app doesn't know it, as for private aircraft). On a phone, or when the table is narrow, aircraft tables show just the **Flight**, **Airline** and speed. On a computer, when the table is wide enough (about 640 pixels), they also show each flight's route as it is in its summary: **From** and **To** (the airport's code and city; point at it for the airport's full name and any stops), **Left** (the distance still to fly) and **Lands** (roughly when it lands, in your time zone, which the heading names, as in **Lands GMT**; point at it for how long that is from now). Flights whose route the app doesn't know show **–** there. When the table is wider still (about 1,080 pixels, such as on a widget's own page), **Left** also shows the bar from the summary, with the aircraft flying along it (its nose at how far it has got), and two more columns follow the speed: **Altitude** (point at it for the other unit; **ground** on the ground) and **Heading** (an arrow pointing the way it's flying, the degrees and the compass point, as in **43° NE**). Other vehicles' tables show **Heading** once they're about 640 pixels wide. Select a flight to see it on the map. An aircraft that isn't sending a flight number shows its transponder's code instead, in grey.

The speed column's heading is its unit, so the speeds are plain numbers (**603**). Select the heading to change the unit: **km/h**, **mph**, **kn** (knots) and, in aircraft tables, **Mach** (a fraction of the speed of sound, which is slower high up, where the air is colder). Mach is approximate: it's worked out from the speed over the ground and the altitude, so wind changes it; aircraft on the ground say **ground**. Your choice applies to every table and is kept in this browser.

### Metric or imperial units

Maps, tables and **3D** views of vehicles and aircraft have a **Metric** / **Imperial** switch after **Map**, **Table** and **3D** (when the widget is selected, on a canvas). On a phone, to save room, the switch shows just the unit chosen, **km** or **mi**: tap it to change. **Metric** shows distances in kilometres, altitudes in metres and speeds in km/h; **Imperial** shows miles, feet and mph. It changes the tables' **Left**, **Altitude** and speed columns, the summary's speed and altitude gauges and distance to go, and what pointing at an aircraft in **3D** shows. Choosing one also sets the speed column to km/h or mph; select the column's heading for knots or Mach as before. Your choice applies to every widget and is kept in this browser.

### Airports on the map

Aircraft maps, an airport's and a flight's, mark the airports the app can show aircraft around: a small grey dot with the airport's code, such as **LHR**. Zoom out to see more of them; where codes would overlap, some are left out until you zoom in. Point at one to see its name and city. On a widget's own page, select it to see the aircraft around that airport instead. The airports on a flight's route are marked in the route's colour instead.

### Weather on an aircraft map

Aircraft maps around an airport, around your location or simulated can show the weather over the area the widget watches. Select the layers button next to the zoom buttons at the bottom left (on a phone, above them), then choose a layer (where the list doesn't fit, such as on a phone held sideways, scroll it for the rest):

- **Winds**: the wind at one height. The map turns blue, darker where the wind is stronger (lighter in the dark theme), and thin streaks blow across it the way the wind blows, faster where it's stronger.
- **Turbulence**: where bumpy air is likely at one height, in orange, darker where it's likely to be worse (lighter in the dark theme), from **Light** to **Moderate** and **Severe**. Smooth air isn't drawn. It's an estimate, worked out from how sharply the wind changes between heights (wind shear), which causes most turbulence in clear air. It doesn't include turbulence from storms, mountains or other aircraft, and it isn't based on pilots' reports.
- **Temperature**: the air at one height, red where it's warmer than usual for that height and blue where it's colder. Grey is about usual. High up it's always well below freezing: at FL340, around −52 °C.
- **Clouds**: how much of the sky is cloud at one height, in grey, darker where it's thicker (lighter in the dark theme). Clear sky (under 10%) isn't drawn. Low down you'll see the clouds round a storm; at cruise height, thin high cloud along the jet stream.
- **Precipitation**: rain and snow at the ground in the last hour, in green, darker where it's heavier. Where it's dry, nothing is drawn.
- **Pressure**: the air pressure at sea level, blue for low and red for high, with lines (isobars) every 4 hPa, labelled with their pressure. Lows and highs drive the winds.
- **None** hides the weather.

For **Winds**, **Turbulence**, **Temperature** and **Clouds**, choose the height in the menu next to the layers button: **FL390**, **FL340** (the first shown, where most airliners cruise), **FL300**, **FL180** or **FL100**. These are flight levels, in hundreds of feet: FL340 is about 34,000 feet. In the **3D** view these start on **All heights**, which shows them all together (see [In 3D](#aircraft-in-3d)).

The key under the aircraft count shows what the colours stand for and the hour the weather is for. The weather comes from a weather forecast model (Open-Meteo), not from the aircraft. It's updated every hour, so it shows the general picture, such as the jet stream or a band of rain, rather than gusts or single showers. The **Aircraft (simulated)** widget shows made-up weather.

The layer stays when you switch between **Map** and **3D**. It's yours alone: on a canvas, others see their own. If you've asked your computer to reduce motion, the wind's streaks stand still. A flight's own map doesn't offer weather.

### Zoom in on a map

A map zooms by itself to show everything on it, and follows things as they move.

When you go to a vehicle or aircraft (select it on the map, use **‹** and **›** or the slider in its summary, select its row in the table, or switch from **3D** with one chosen), the map keeps its zoom and moves only if the vehicle is out of sight, to bring it to the middle. It follows the vehicle if it drives out of view.

To see its whole route, click the small route map in its summary (**Show this route on the map**): the map fits the vehicle and its route, a flight's airports, or the line a Boston bus, train or ferry, or a Finnish or Swedish train, is running on. Click it again to show everything. To see where it has been, click the small **Track** map in its summary (**Show this track**): the map fits its recent positions and where it is now. Click it again to show everything.

On an airport's or your location's aircraft map, the 60 nautical miles the widget watches are tinted and edged with a dashed line, so you can see where aircraft are reported from.

Close the summary, or select **Fit**, to show everything again. To look closer:

- **Zoom in or out** with **+** and **−** at the map's bottom left. With a vehicle's summary open, the map zooms in on that vehicle.
- **Move around** by dragging the map, once you've zoomed. On a canvas, dragging a map that you haven't zoomed still moves the widget, and you can always move it by its top row.
- **On a widget's own page** you can also scroll or pinch to zoom where the pointer or your fingers are, double-click to zoom in (**Shift** + double-click to zoom out), and drag the map at any time.
- **Fit** appears once you've zoomed or moved the map. Select it to show everything again, and the map goes back to following it.

The zoom is yours: it isn't saved, and other people on the canvas don't see it. Going to another vehicle moves the map to bring it into view, at the same zoom. To see an aircraft's whole route, click the route's small map in its summary (**Show this route on the map**); click it again to show everything.

### A vehicle's or aircraft's summary

Tap or click a vehicle or aircraft on a map to open its summary beside it. It shows:

- **Its name:** the route and what it is (**Bus**, **Ferry**), with its colour group when the map has them (**InterCity**), or for an aircraft its flight and **airline** (worked out from the flight number: **AAL1163** is American Airlines), with its tail fin in the airline's colours on the drawing of the aircraft (a plain grey fin if the app doesn't know them; when there's no drawing, a small fin beside the name instead). A regional airline that flies for a bigger one says so, such as **For American**, and its fin has that airline's colours. The fins show colours only, not airlines' logos.
- **Speed:** a gauge filling up to the fastest that feed's vehicles usually go: 120 km/h for buses, 130 km/h for Boston's trains, and 1,000 km/h for aircraft, a little above an airliner's cruising speed. On an aircraft's gauge a small mark shows its type's usual cruising speed.
- **Heading:** a compass with the vehicle or aircraft turned the way it's going, and the direction in words and degrees (**SW · 229°**).
- **Track:** a small map of where it has been: its recent positions as dots, joined by a line that fades as it gets older, to where it is now, with how many positions and over how long (**12 positions, the last 1 min**). It comes before an aircraft's route. From the **Map** it shows about the last minute (for ships, their last few reports); from **3D**, up to five minutes. Until there are any, it says **No earlier positions yet**.

A Boston bus, train or ferry's summary also shows its trip: the route's name and where it's going (**Orange Line, to Forest Hills**), the stop it's at or going to next (**Next stop: Chinatown**), and how many stops are left (**Then 9 more stops to Forest Hills**). Tap or click these lines to see every stop on its way, in the order it travels, top to bottom on a line in the route's colour, with small arrows on the line pointing the way it goes (**In order of travel, to Forest Hills**): stops it has passed are faint, the vehicle is drawn on the line just before the stop it's going to (or that stop is filled in when it's there), and the list opens at that stop. Tap or click again to close it. On the map, its route is drawn in its colour: faint where it has been, stronger where it's going, with its stops as small dots and the next one named. It can take a moment to appear the first time you open a route.

A train in Finland's summary shows its trip the same way, from its timetable: its name and where it's going (**IC 7, to Joensuu**), the next stop with its platform (**Next stop: Joensuu, track 1**), and when it's due and how late (**Due 19:32 EET, 3 min late**, in red when 3 minutes or more). Its list of stops has each stop's time from the timetable, with how late it was or is expected to be (**+3**), and **Cancelled** for a stop it won't call at. Times are Finnish time, as on the station clocks (the list says so above it: **Times in EET**), and update every minute while the summary is open.

A train in Sweden (**Trains in Sweden (Oxyfi)**) shows its trip in the same way, from Trafikverket's timetable, named by the company that runs it and its number (**Värmlandstrafik 8955, to Kil**), in Swedish time (**Times in CET**). This needs a Trafikverket key on the app's server too; without one, Swedish trains show without their trip.

An aircraft's summary also shows:

- **What it is, first:** its type, such as a **Boeing 737 MAX 8** or an **Airbus A380**, with a drawing of it from the side beside its name, and its registration (**N327VP**), after a small flag of the country it's registered in (registrations start with the country's mark: **N** is the United States, **G-** the United Kingdom, **HA-** Hungary). Point at the flag to see the country's name. Military aircraft and marks the app doesn't know have no flag. Every type is drawn in the same plain style from its real proportions, so you can tell a jumbo jet from a regional jet or a light aircraft at a glance. Its fin is painted in the airline's colours, as in the table's **Airline** column, or left plain grey when the app doesn't know them. The summary is laid out the same way on a computer and a phone: the drawing sits beside the aircraft's name, airline and whom it flies for, shortened to fit (the country as its code, **Republic Airways, US**, and the main airlines' names, **For American, Delta, United**), then its type, the gauges and its route. Tap or click the type's name (it has a small arrow) to open its typical seats, crew, engines and length under it; again to close them. They stay open as you go from one aircraft to the next.
- **Speed, heading and altitude** gauges come next, before the route, so they stay put as the route appears.
- **Its route**, when it's known: the airports it left from and is going to, by code and city (**CMN Casablanca → CAI Cairo**), any stops between them, a bar showing how far along it is, with the aircraft's own shape flying along it, its nose at how far it has got, how far it has left to fly (**2,510 km to go**, or in miles with [imperial units](#metric-or-imperial-units)), and roughly when it lands, in your own time (**Lands in about 3 h 5 min, around 18:40 GMT**). The arrival is an estimate from the distance left and the aircraft's speed now, with time to land added: winds and holding can change it by 10 or 20 minutes on a long flight, and it's left out on the ground or when the aircraft is too slow to say, such as while climbing out. Scheduled times aren't shown: the app has no timetable data. Below all this, a small map shows the whole route with the aircraft on it. On a phone the map is hidden at first, to save room: tap the route's details (a small arrow shows you can) to show it, and tap again to hide it. Click the small map to fit the big map to the route: the airports and the aircraft, beside the summary (see [Zoom in on a map](#zoom-in-on-a-map)); in **3D**, the view turns to take in the route, drawn on the ground. The small map is outlined while the route is shown; click it again to go back to the whole area. Point at an airport to see its full name and country. On the map, the route is drawn through the aircraft: a faint line behind it and a dashed line ahead, running off the edge of an airport's map towards where it's going. A route that crosses the Pacific is drawn the short way, across it, rather than right round the world. Pointing at an aircraft shows its route too, such as **Frankfurt (FRA) → Singapore (SIN)**. Routes come from a database people add to, so not every flight has one, and a route is left out when the aircraft is nowhere near it or is flying the other way (some airlines, often charter ones, reuse a flight number for different routes on different days). The route's space is kept for every airline flight, so the summary doesn't change size as you go from flight to flight or when a route arrives: grey bars show while the app is still looking (the first time an airline's routes are needed they can take a few seconds), and **Route not known for this flight** when there's none.
- **Seats** (typical for the type: each airline fits its own), **Crew** (pilots, and the cabin crew the rules require: one for every 50 seats), **Engines** and **Length**. For a cargo airline such as FedEx, the seats say **None: a freighter**.
- **Altitude:** a gauge beside the speed and heading, filling up to 45,000 feet with marks every 10,000, and the altitude in feet (point at it for metres), or in metres with [metric units](#metric-or-imperial-units) (point at it for feet), or **On the ground**.

The app knows about 200 common types, from airliners to light aircraft and helicopters. For another type it says the type's code (such as **Type B1**) and draws a typical aircraft of its size, if the aircraft reports one.

On a computer, with a wide enough map, the summary opens as a panel down the right side of the map, so it doesn't cover what's around the vehicle; the vehicle you chose is circled on the map, and the others fade back so it and its route stand out (one you point at shows clearly). They come back when you close the summary. On a phone held upright, or any map much taller than it is wide, the summary opens below the map instead of over it: the map smoothly gets shorter, at most down to a square, so both fit on the screen without scrolling, keeping the vehicle you chose in view without zooming (an aircraft's longer summary scrolls on its own). On a phone held sideways, a tablet, or a small widget, it opens beside the vehicle and follows it as it moves. It scrolls if the widget is too short for all of it.

To go through the vehicles one by one, use the bar at the top of the summary: **‹** for the one before and **›** for the next, in the same order as the widget's **Table** (by name, numbers in order), going round to the start after the last. Beside them, **3 of 41** says where you are, and the line with the blue handle shows it too: click a place on the line, or drag the handle along it, to jump straight there. You can also slide the summary itself, like a photo on a phone: drag it sideways and the next vehicle's summary comes in beside it, following your finger; let go once it's about a quarter of the way across (or flick it) and it slides the rest of the way, or let go sooner and it slides back. On a phone or tablet, use a finger; on a computer, swipe sideways with two fingers on a trackpad, or drag it with the mouse. Scrolling up and down still scrolls it. With the keyboard, press **Tab** to reach the summary (or click in it), then **←** and **→**. Vehicles come and go as the data updates; **‹**, **›** and sliding always go to the one next to the vehicle you're looking at in the list as it is now, so none are skipped or shown twice. If the vehicle you're looking at stops reporting, its summary closes.

Close it by tapping or clicking the map away from the vehicles, or by pressing **Esc**. With the **Comment** tool, a click adds a comment instead.

A table shows as many rows as fit, and says how many more there are. Make the widget taller to see more.

To find something, type in the **Search** box in the widget's top row, beside **Map** and **Table**. It looks through everything in a row and more: a vehicle's name and route, what kind of vehicle it is (**ferry**, **tram**), **stopped**, and for aircraft the flight, airline, type and registration (**american 737**, **N327VP**); a price's symbol; a number's name; an alert's level and message. Upper or lower case and accents don't matter, and it matches the start of words: **bus** finds buses, but not the Greenbush line. Rows with exactly what you typed come first ("route 3" finds Route 3's buses); if there are none, it shows rows that have every word somewhere, in any order. In a table, the end of the box says how many rows match while you search (**6 of 30**; on a phone, **6/30**). For vehicles and aircraft, the same search applies to the **Map**: it shows only the ones that match, zooms to fit them, and says how many it's showing (**6 of 30 vehicles**); a summary's **‹** and **›** go through only those. Search for "route 2" to see just Route 2's buses. The results keep updating as the data does, so with a search such as **stopped**, vehicles appear and disappear as they stop and start. A summary closes if a new search hides its vehicle. The search is yours alone: on a canvas, other people still see everything. It isn't saved, and stays when you switch between **Table** and **Map**; clear it with the **×** in the box.

A rise is shown in **green** with **▲** and a plus sign, a fall in **red** with **▼** and a minus sign: in a table's **Change** column, under a number, and when you point at a chart. No change stays grey.


## Aircraft in 3D

Aircraft widgets have a third view, **3D**: each aircraft is a small model plane at its position and its height, in its airline's colour (as on the map), pointing the way it's flying. It leans into its turns when its bank is known (from the aircraft's own replies to radar, or worked out from how fast it's turning), and its nose tips up as it climbs and down as it comes down, by the angle of its climb or descent. That angle is true to life, so it's gentler than the trail, whose heights are stretched (shown as **Heights ×4** round an airport). A thin line drops from each one to its shadow on the ground, so you can see where it is over the ground as well as how high it is. A trail behind each aircraft shows where it has been in the last five minutes, climbing and descending as it did, fading towards its oldest end. The trail starts with the minute the map keeps and grows while you watch.

The ground shows the same street map as the **Map** view, in light or dark to match the app, reaching well beyond the area the widget watches, and the rest of the world beyond that in less detail, so a long-haul flight's route shows all the way. Zoom out to see it. Round an airport (or your location), that area, 60 nautical miles round it, is tinted and edged, with rings every 20 nautical miles inside it, **N** for north, and the airports in the area. The scale at its west edge marks every 10,000 feet. Heights are drawn taller than life so climbing, cruising and descending aircraft can be told apart: the corner says by how much (**Heights ×4** round an airport). Each aircraft's flight is written beside it, unless it would cover another's.

Above the ground is the sky as it is now over the middle of the view: blue by day with the sun where it really is, orange and pink round sunrise and sunset, deep blue in twilight, and dark with stars at night. The aircraft are lit from the sun, warmer as it gets low, and more dimly at night. The view starts low enough to show a band of sky along the top; tilt it lower to see more. The sun is drawn larger than life so it shows. In the dark theme, the day's sky is a little deeper.

- **Turn, move and zoom:** use the buttons at the bottom left: **Turn left**, **Turn right**, **Zoom out** and **Zoom in**, and **Reset** to look from the south again, back in the middle. On the widget's own page, you can also drag to turn and tilt the view, right-drag or hold Shift and drag to move it over the ground, and scroll to zoom. On a phone or tablet, drag with one finger to turn and tilt it, and use two fingers to move it and pinch to zoom. On a canvas, dragging moves the widget until you've used the buttons; after that a drag turns the view, and a right-drag or Shift + drag moves it. Choosing an aircraft centres the view on it again. The view is yours alone: on a canvas, others see their own.
- **Point at an aircraft** to see its flight, airline, type and route, its speed and its height in feet.
- **Click an aircraft** to open [its summary](#a-vehicles-or-aircrafts-summary), as on the map. On a phone held upright (or a tall, narrow widget), the summary opens below the view rather than over it, and the view gets shorter to make room, as on the map. The view glides round to it and follows it as it flies, turning as it turns so you keep looking at it from the same side, and the other aircraft, their trails and their names fade, so the one you chose stands out. Click away from the aircraft to close it, and the view glides back to the middle.
- **See its route or track:** click the small route map in its summary to turn the view to take in its route, drawn through the air as a flight goes: climbing from the airport it left, cruising, and coming down to land, through the aircraft at its height, solid where it has flown and dashed where it's going, with a faint line under it on the ground and its airports marked. The climbs and descents are worked out from the distance, not reported by the aircraft. Click the small **Track** map to move the view ahead of the aircraft, low and a little to one side, looking back over it along where it has been, at the heights it flew. Click either again, or **Reset**, to go back.
- **See the weather:** select the layers button at the bottom left, as on the map (see [Weather on an aircraft map](#weather-on-an-aircraft-map)). In 3D, winds, turbulence, temperature and clouds show every height at once, from **FL100** to **FL390**, so you can see how high and how deep each is, and which aircraft are in it:
  - **Winds:** streaks blow at every height, in a blue haze that thickens where the wind is strong, such as in the jet stream. Slow air stays clear.
  - **Turbulence:** orange specks and haze where the air is likely to be bumpy. Smooth air stays clear.
  - **Temperature:** red specks and haze where it's warmer than usual for that height, blue where it's colder. Air at about its usual temperature stays clear.
  - **Clouds:** grey puffs, thicker where there's more cloud.

  To see one height on its own, choose it instead of **All heights** in the menu next to the layers button; the map keeps showing one height, as it's flat. One height of winds, turbulence, temperature or clouds is a see-through layer at that height, among the aircraft, marked on the scale at the left, such as **FL340 winds**. Precipitation and pressure lie just above the ground.
- **Switch views and keep your aircraft:** an aircraft you've chosen on the **Map**, in **3D** or in the **Table** stays chosen when you switch between them, with its summary open and the view on it. Switching to **3D** with one chosen starts closer in, round it.

## Change a widget

Select it with the **Select** tool (press **V**), then:

- **Show it another way:** choose **Map**, **Chart**, **Number**, **Table** or **3D** at the top of the widget.
- **Show one price or number:** choose it in the menu at the top of the widget. On a chart, **All** shows every line.
- **Show another feed:** select the widget, then choose the feed in the menu in the bar that opens. The widget keeps its way of showing data if the new feed can be shown that way.
- **Show aircraft near another airport:** select the button with the airport's code at the top of the widget (see [Choose the airport](#choose-the-airport)).
- **Move it:** drag it. Comments pinned to the widget move with it.
- **Resize it:** drag the square at its bottom right corner.
- **Copy it:** press **⌘ + C** (Mac) or **Ctrl + C**, then **⌘ + V** or **Ctrl + V** to paste a copy a little down and to the right.
- **Delete it:** select **Delete widget** in the toolbar, or press **Delete**.
- **Put it in front of or behind other things:** select **Arrange** in the toolbar (see [Which is on top](sticky-notes.md#which-is-on-top)).

### Choose the airport

An aircraft widget shows the aircraft around one airport. To change it, select the widget, then the button at its top showing the airport's code, such as **LHR**. A list of airports opens, by city:

- **Pick one from the list**, or
- **Search:** type a city (**Tokyo**), part of an airport's name (**Heathrow**), its three-letter code (**JFK**) or a country (**Japan**). Accents don't matter: **sao paulo** finds São Paulo. On a phone or tablet, tap the search box first. Use **↑** and **↓** to move through the results and **Enter** to choose, or click or tap one.

Or select **Use my location** at the top of the list, to see the aircraft around you instead (see [Aircraft around you](#aircraft-around-you)).

The airport shown now has a tick. Press **Esc**, or click outside the list, to close it without changing anything.

The widget then shows aircraft near the new airport; its name says which, such as **Aircraft near Tokyo (HND)**. Some cities have more than one airport (London, New York, Tokyo, Paris…): each is in the list, and their areas overlap. On a canvas, the airport you choose is also used for the next aircraft widget you add. Only the airports in the list can be chosen.

### Aircraft around you

Instead of an airport, an aircraft widget can show the aircraft within about 110 km of where you are. Select **Use my location**: at the top of the airport list (select the button with the airport's code), or on the **Widgets** page under **Aircraft near airports**.

- **Your browser asks** whether to share your location. If you allow it, the widget is centred on where your device is.
- **If you don't, or your device can't tell** (many desktop computers can't), the app works out roughly where your internet connection is, usually to the nearest town. To do that it looks your connection's address (your IP address) up in a free database of where networks are, from DB-IP, on the app's own server: your address isn't sent anywhere else, and the app doesn't keep it. That's why **IP Geolocation by DB-IP** is shown under the button. If that doesn't work either, the list says so: choose an airport instead.
- **The widget's name** says where it's centred, such as **Aircraft near Stockholm (59.650°N 17.924°E)**, naming the nearest city with an airport when there's one within 100 km. Its button shows **Near** and that airport's code, such as **Near ARN**, with a crosshair instead of a pin.
- **It stays where it was set.** The widget doesn't follow you as you move: select **Use my location** again to move it.
- **The map shows the area even with no aircraft in it,** such as at night or far from any receiver, with a note that none are within 60 nautical miles yet, beside a small radio mast sending out waves. They appear as soon as one is heard. The same goes for an airport's map.
- **On a canvas, everyone sees the location.** It's saved exactly, and it's in the widget's name, so anyone on the canvas can see roughly where you were. On a widget's own page, it's in the page's address, so it's in any link you share.

Anyone who can comment on a canvas can add, change or delete widgets. Everyone sees the change at once. History shows who did what, and you can [undo](conversations.md#undo-and-redo) your own changes, including bringing back a widget you deleted.

## Good to know

- **The data isn't saved.** A widget remembers its feed and how it shows it, not the data. When you open a canvas, its widgets show the data from the last few minutes, then keep updating.
- **Everyone sees the same data**, at the same moment.
- **The MBTA feed updates about every 15 seconds**, as often as the MBTA publishes it, so its vehicles jump rather than glide. A small timer beside **Live** fills up until the next update is due, then starts again when it arrives. A vehicle that stops reporting, for example at the end of its shift, disappears after 5 minutes.
- **Ships update about every 30 seconds.** A ship at sea reports every few seconds, one moored or at anchor every few minutes; a hollow ship is moored, at anchor or barely moving. Ships that stop reporting, or are far out of range, leave the map after 5 minutes.
- **Finland's trains update about every 15 seconds.** A train's direction is worked out from how it moved, so a train that has only just appeared, or hasn't moved since, shows its direction as **Unknown** until it moves.
- **Sweden's trains update every second**, so they glide along the map. Few run at night, when the map may be empty.
- **Aircraft update about every 15 seconds**, with the same timer as the MBTA. In between, the map and the 3D view keep each aircraft moving where it should be by now, from its last speed, direction, bank and climb, so they glide rather than jump. When the next update arrives, each one slides to where it really is over about a second. If no update comes, they stop when the widget says **Paused**. With reduced motion turned on in your device's settings, they stay where they were last reported. An aircraft parked at its gate shows as a hollow dot. An aircraft's route can take an update or two to appear when you first open an airport's map. A flight's own map loads its route straight away.
- **Searching for a city or airport code** in an aircraft widget finds the aircraft flying to or from it: **cairo** or **CAI**.
- **Crypto prices change with every trade**, several times a second for Bitcoin. Small moves show as small percentages, such as −0.0043%.
- **Maps come from OpenStreetMap**, the free map anyone can edit, drawn by CARTO, with their names at the bottom right (each a link). They follow the light or dark theme, and their colours are muted so the vehicles stand out. The map zooms to fit the vehicles, and moves only when one leaves it, so it doesn't jump around. Until the map has loaded, or if it can't, a faint grid shows instead: the dots still show where things are relative to each other.
- **People online updates every 2 seconds.** A canvas that everyone leaves shows 0 once, then leaves the table. Someone with two tabs on one canvas counts once there. Robot users count as online all the time, as they do on the dashboard, so a canvas with robots is listed even when no one has it open. Point at a cut-off row to see all of it.
- **Real feeds' data is theirs:** positions and prices come from the MBTA, adsb.lol and Coinbase, as they publish them, and can be late or missing.
- **A table shows every row.** Scroll inside it to see them all; its column names stay at the top. On a canvas, scrolling over a table scrolls the table until it reaches its first or last row, then moves the canvas again. Scrolling over any other widget moves the canvas, as it does everywhere else on it.
- **On a locked canvas**, widgets keep updating, but only the canvas's owner can change them.
