---
title: Project structure
sidebar_label: Project structure
---

# Project structure

```text
.
├── src/
│   ├── shared/
│   │   ├── protocol.ts        Types, limits and the avatar palette, shared by client and server
│   │   ├── airports.ts        AIRPORTS: the airports an aircraft widget can show, written by scripts/airports.mjs (don't edit)
│   │   ├── pictures.ts        initialSize(): a new picture's size on the canvas
│   │   ├── airportSearch.ts   searchAirports(): finding airports by city, name, code or country; countryName(). For the app and the assistants' tools
│   │   ├── config.ts          ClientConfig: the settings the browser gets from GET /api/config (the feeds whose keys the server has, who can ask Ollama)
│   │   ├── canvasItems.ts     Positions and sizes of every canvas type's items (used by items.tsx, robots.ts and seed.ts)
│   │   ├── checklist.ts       A checklist's height from its tasks, and each canvas type's starting checklists
│   │   ├── polyline.ts        Google's encoded polylines: encodePolyline(), decodePolyline() (route shapes)
│   │   ├── geo.ts             Great-circle maths for routes: distances, routeFits(), greatCircle(), routeNear() (the Pacific crossing), splitRoute(), routeProgress(), minutesToArrival()
│   │   ├── geo.test.ts        Tests for the route maths
│   │   ├── feeds.ts           Live data rules shared by server and client: history per key, keys per feed, which kinds merge, when positions expire, when a feed is Paused
│   │   ├── diagramTitle.ts    A Mermaid diagram's name: its title, or its first line (canvas, History, file names)
│   │   ├── modelLibrary.ts    The 3D model library: MODEL_ASSETS (id, name, category, colour, finish), finishes, shapes and their limits (no imports: scripts read it)
│   │   ├── stroke.ts          Highlighter line maths shared by client and server: simplifyStroke(), eraseStroke() (cutting a line where the eraser passed)
│   │   ├── sun.ts             Where the sun is in the sky from a place at a time (sunPosition()), and towards it in the 3D view (sunVector())
│   │   ├── sun.test.ts        Tests for it
│   │   ├── weather.ts         Weather for aircraft maps and the 3D view: WEATHER_LEVELS, the sets (winds, air: temperature and cloud, surface), the grid's points and bounds, sampleField(), sampleWind(), sampleWindAt() (any height), windShear(), simulatedWeather()
│   │   ├── weather.test.ts    Tests for the weather's maths
│   │   ├── ai.ts              AI providers shared by client and server: AI_PROVIDERS, each one's company, assistant and where to make a key; ApiKeyInfo
│   │   ├── video.ts           Video links shared by client and server: parseVideoLink() (which sites, the canonical link), videoEmbed(), videoPoster(), videoName()
│   │   ├── video.test.ts      Tests for reading video links
│   │   ├── stroke.test.ts     Tests for the line maths
│   │   ├── mentions.ts        Mentions of the assistants in a comment (@Claude, @ChatGPT, @Gemini, @OpenRouter, @Ollama): mentionedProviders() for the server, mentionParts() for highlighting; and of people: peopleMentioned()
│   │   ├── newForYou.ts       What's new for someone: newFor(), newByCanvas() for the dashboard, and what they've read (Reads); newForYou.test.ts beside it
│   │   ├── mentions.test.ts   Tests for finding mentions
│   │   ├── arrange.ts         Several items' boxes: alignBoxes(), distributeBoxes(), groupZ() (front or back together), touches(); the app's selection and MCP's align_items
│   │   ├── arrange.test.ts    Tests for lining up and spacing out
│   │   ├── path.ts            Freeform shapes: their points and curves stretched to the box, the box of what they draw, smoothing, several outlines in one, and whether a point is on one; path.test.ts beside it
│   │   ├── svgPath.ts         An SVG path's commands as a freeform shape's points and curves: readPath(), asNonzero(); svgPath.test.ts beside it
│   │   ├── fade.ts            Fading fills, for CSS and SVG, and read back from both; fade.test.ts beside it
│   │   ├── shapeLook.ts       Each shape type's starting look (SHAPE_DEFAULTS), and what else changes when one replaces another: retypedFields(); shapeLook.test.ts beside it
│   │   ├── textSize.ts        About how much room text takes in a text box, for the server, which can't draw it; textSize.test.ts beside it
│   │   ├── frameHtml.ts       A frame as a web page (Download as HTML): frameHtml(), and what it leaves out; frameHtml.test.ts beside it
│   │   ├── pageColours.ts     A web page's own names for its colours: choosing them, and fitting them in with the canvas's; pageColours.test.ts beside it
│   │   ├── pageItems.ts       A web page as items (Add a web page): pageItems(), and finding rows and columns; pageItems.test.ts beside it
│   │   ├── autoLayout.ts      Rows and columns in frames: layOut(), Homes, flowOrders(), shiftToIndex()
│   │   ├── autoLayout.test.ts Tests for them
│   │   ├── colourFilter.ts    CSS colour filters on pixels, for a web page's pictures; colourFilter.test.ts beside it
│   │   ├── colours.ts         Named colours: which field has the name of which colour, what a shape's colours should be, when it loses a name, a frame's own values; colours.test.ts beside it
│   │   ├── components.ts      Components and linked copies: followed() (what makes a copy like its component), componentsOn() (what's in each), withLinks(), trespasses(), relinked()
│   │   ├── canvasFile.ts      A canvas as a file: its format and version, FILE_FIELDS (what's kept of each kind), and writing it as text
│   │   ├── components.test.ts Tests for them, with random changes and undos
│   │   ├── region.ts          A box with round corners that something is cut off to, by a frame or on a web page
│   │   ├── scaleFrame.ts      A frame resized with what's in it: scaledFrame(), scaleLimits(); scaleFrame.test.ts beside it
│   │   ├── frames.ts          What's in a frame, and what moves with it: framesOf(), frameContents(), carried()
│   │   ├── frames.test.ts     Tests for it
│   │   ├── gltf.ts            Checks on binary glTF files (glbProblem()), before a 3D model is uploaded and before it's kept
│   │   ├── layers.ts          Layer order of notes, diagrams, widgets and 3D models: sorting, ranks for z-index, Bring forward/Send backward
│   │   └── layers.test.ts     Tests for the layer order
│   ├── server/
│   │   ├── index.ts           HTTP server, static files, /docs, WebSocket handling, presence, heartbeat
│   │   ├── threads.ts         Comment rules: validation, create, add, edit, like, delete, resolve
│   │   ├── threadMessages.ts  What people's messages about comments and threads do: checked, saved, sent and recorded; ThreadServer: what they need from index.ts
│   │   ├── threadMessages.test.ts Tests for them over real connections: who's told, what's saved and recorded, who's refused
│   │   ├── threads.test.ts    Tests for the comment rules, including keeping and restoring deleted comments
│   │   ├── canvases.ts        Canvas rules: names, templates, create, rename, the summaries for the index
│   │   ├── canvases.test.ts   Tests for the canvas rules
│   │   ├── canvasMessages.ts  What people's messages about whole canvases do, copying and deleting included; CanvasServer: what they need from index.ts
│   │   ├── canvasMessages.test.ts Tests for them over real connections, and that deleting one leaves nothing of it in the data folder
│   │   ├── canvasFiles.ts     Canvases as files: writing one, reading one that nobody vouches for, and keeping it until canvas.open; addresses for assistants to send one to
│   │   ├── canvasFiles.test.ts Tests there and back with random canvases, on another server, and with every kind of bad file
│   │   ├── fixtures/          A canvas file of each version, which must keep opening; and ai-stand-in.mjs, which sends a test server's AI requests to FakeAi
│   │   ├── notes.ts           Sticky note rules: cleaning, create, change, moving the comments pinned to a note, and NOTE_RULES for sharedItems.ts
│   │   ├── notes.test.ts      Tests for the sticky note rules
│   │   ├── checklists.ts      Checklist rules: cleaning, create, change, tick, a template's starting checklists, and CHECKLIST_RULES for sharedItems.ts
│   │   ├── checklists.test.ts Tests for the checklist rules
│   │   ├── strokes.ts         Highlighter stroke rules: cleaning its points, colour and thickness, fitting its box, erasing, change, and STROKE_RULES for sharedItems.ts
│   │   ├── savingOnce.test.ts  Tests for writing each file once when many items change
│   │   ├── strokes.test.ts    Tests for the highlighter stroke rules
│   │   ├── videos.ts          Video rules: a link only from YouTube, Vimeo, Loom, Google Drive or a video file, in its canonical form; sizes, create, change, and VIDEO_RULES for sharedItems.ts
│   │   ├── assistants.ts      AI assistant rules: provider, sizes, questions, the conversation; the canvas as text for a provider (canvasText()), the instructions, conversationFor(), and mentionConversation() for a mention in a comment
│   │   ├── assistantTools.ts  The canvas assistant's tools: the MCP endpoint's own, tied to its canvas, and the summary of what it changed
│   │   ├── assistantTools.test.ts Tests for the assistant's tools
│   │   ├── assistants.test.ts Tests for the AI assistant rules and what's sent to a provider
│   │   ├── aiProviders.ts     Asking Anthropic (the SDK), OpenAI, Gemini and OpenRouter with a person's key and model: answer(), checkKey(), modelFor() (AI_MODEL_*), problems in words
│   │   ├── aiProviders.test.ts Tests for each provider's request and answer, against a fake fetch
│   │   ├── ollama.ts          Asking the server's own Ollama (OLLAMA_*): ollamaSettings(), answerWithOllama(), waiting for one that sleeps, and what's cut to fit its model (fitMessages())
│   │   ├── ollama.test.ts     Tests for its settings, what's cut, its requests, tool calls and problems, against a fake fetch
│   │   ├── ollamaAnswers.test.ts Tests for who can ask it, on a real server with a stand-in for it
│   │   ├── videos.test.ts     Tests for the video rules
│   │   ├── images.ts          Picture rules: an uploaded file's type by its first bytes (imageFileType(), SVG refused), names, sizes, create, change, and IMAGE_RULES for sharedItems.ts
│   │   ├── images.test.ts     Tests for the picture rules
│   │   ├── shapes.ts          Shape and text box rules: one item kind with a type (rect, ellipse, line, text, frame, path), its defaults, fields, create, change, and SHAPE_RULES for sharedItems.ts
│   │   ├── shapes.test.ts     Tests for the shape rules
│   │   ├── items.ts           Several items of any kinds at once (items.create, items.update, items.delete, items.restore): cleaning the lists, each kind's own message, carrying on past one that fails
│   │   ├── items.test.ts      Tests for them
│   │   ├── sharedItems.ts     SharedItems: one path for changing, deleting and bringing back every kind of item, by people and assistants; ItemRules: what differs between the kinds
│   │   ├── sharedItems.test.ts Tests for the order a change is done in, edits that share a history line, and sizes given by assistants
│   │   ├── inTurn.ts          InTurn: runs changes to one canvas's items one at a time, in order
│   │   ├── inTurn.test.ts     Tests for it
│   │   ├── server.test.ts     Tests for the whole server, over /ws and /mcp: what every kind of item has in common
│   │   ├── testkit.ts         Test helpers for the server tests: TestServer (index.ts in its own process), Person, signed in or not, Assistant, and FakeAi, a stand-in for the AI services (not built)
│   │   ├── flags.ts           Hidden and locked items: the canvas's two lists, and refusing changes to locked ones
│   │   ├── flags.test.ts      Tests for them
│   │   ├── pictureFetch.ts    fetchPicture(), fetchPictureOrDrawing() and fetchPage(): a picture, a drawing's or a web page's code from a link someone else chose, only from public addresses
│   │   ├── pictureFetch.test.ts Tests that try to get round that, against a pretend website, and for imageInfo.ts
│   │   ├── imageInfo.ts       imageSize(): a picture's size from its file's header
│   │   ├── uploads.ts         UploadStore: uploaded image and 3D model files, each kept once by its SHA-256 (the uploads folder, or the uploads table), and pruning unused ones
│   │   ├── uploads.test.ts    Tests for the uploaded files
│   │   ├── uploadQuota.ts     UploadQuota: how many MB of new files each person may upload a day (UPLOAD_QUOTA_MB), in memory
│   │   ├── uploadQuota.test.ts Tests for the upload quota
│   │   ├── diagrams.ts        Mermaid diagram rules: cleaning the text, sizes, create, change, and DIAGRAM_RULES for sharedItems.ts
│   │   ├── diagrams.test.ts   Tests for the diagram rules
│   │   ├── widgets.ts         Widget rules: feed, view and key checks, sizes, create, change, History subject, and WIDGET_RULES for sharedItems.ts
│   │   ├── widgets.test.ts    Tests for the widget rules
│   │   ├── models.ts          3D model rules: library model, colour, finish and shape checks, sizes, create, change, History subject, and MODEL_RULES for sharedItems.ts
│   │   ├── models.test.ts     Tests for the 3D model rules
│   │   ├── gltf.test.ts       Tests for the glTF checks in shared/gltf.ts
│   │   ├── modelMaker.ts      Having a 3D model made by Tripo: starting it, asking how it's coming along, fetching and checking the file
│   │   ├── modelMaker.test.ts Tests for asking Tripo and checking its files
│   │   ├── modelJobs.ts       ModelJobs: follows the models being made until they're ready, also after a restart; limits per person
│   │   ├── modelJobs.test.ts  Tests for following them
│   │   ├── modelLibrary.test.ts  Tests that every library model has its .glb and picture, and is in the AsyncAPI document
│   │   ├── feeds/             Live data (see Live data)
│   │   │   ├── hub.ts         FeedHub: runs feeds while watched, batches every 250 ms, keeps snapshots, idle stop
│   │   │   ├── service.ts     The feeds service: its own process (npm run dev:feeds), the feeds and lookups for the canvas server
│   │   │   ├── link.ts        The canvas server's link to the feeds service: its messages, and the feeds kept local
│   │   │   ├── remote.ts      RemoteFeeds (feeds mirrored from the service) and SplitFeeds (local and remote together)
│   │   │   ├── apis.ts        FeedApis: the flight search, flight status, transit routes and weather lookups
│   │   │   ├── normalize.ts   Checking and tidying each source event into a FeedEvent
│   │   │   ├── buffer.ts      FeedBuffer (each key's latest and recent events) and PendingBatch (merging between batches)
│   │   │   ├── simulated.ts   The simulated feeds: buses, prices, alerts, riders, and aircraft from simulatedAircraft.ts
│   │   │   ├── simulatedAircraft.ts  Simulated aircraft (sim.aircraft): made-up flights on routes between European airports, for testing
│   │   │   ├── sources.ts     Every feed's source, by feed id: the simulated ones, the MBTA's, adsb.lol's, Coinbase's and people online
│   │   │   ├── presence.ts    People online (app.online): who's on each canvas, the dashboard and in all, every 2 s
│   │   │   ├── presence.test.ts  Tests for counting, keys and labels, and the source's timing
│   │   │   ├── poll.ts        pollingSource(): polling a service (timeout, one at a time, RetryLater, logging once); ChangeFilter, boundedBody()
│   │   │   ├── adsbLol.ts     Aircraft around a point (an airport), or one flight by callsign, from adsb.lol's open API
│   │   │   ├── transitRoutes.ts  TransitRouteBook: a Boston route's name, shapes and stops from the MBTA V3 API (GET /api/transit/route)
│   │   │   ├── routes.ts      RouteBook: flights' routes, airports and airlines from the VRS standing data; the flight search's resolve(); its files kept in <DATA_DIR>/cache/routes/
│   │   │   ├── ais.ts         aisShipKind(): the map marker for an AIS ship type code
│   │   │   ├── digitraffic.ts Ships and trains in Finland from Fintraffic's open Digitraffic APIs
│   │   │   ├── trainTimetables.ts  TrainTimetables: a train's journey with its timetable, as a route (GET /api/transit/route); Finland's from Digitraffic
│   │   │   ├── trafikverket.ts  trafikverketLookup(): a Swedish train's journey from Trafikverket's open API, for Oxyfi's trains
│   │   │   ├── oxyfi.ts       Trains in Sweden from Oxyfi's WebSocket (Trafiklab): NMEA positions
│   │   │   ├── coinbase.ts    Crypto prices from Coinbase's public WebSocket: subscribing, reconnecting, watching for silence
│   │   │   ├── testkit.ts     Test helpers shared by the feed tests: a fake clock, a small protobuf writer (not built)
│   │   │   ├── gtfsRealtime.ts  Reading GTFS-Realtime vehicle positions (Protocol Buffers) without a library
│   │   │   ├── gtfsVehicles.ts  A GTFS-Realtime vehicles source: polling with ETags, sending only what moved
│   │   │   └── *.test.ts      Tests for each, with a fake clock
│   │   ├── store.ts           ThreadStore, CanvasStore, NoteStore, DiagramStore, WidgetStore, ModelStore, ChecklistStore, StrokeStore, VideoStore, ImageStore and AssistantStore (a file per canvas) and TrashStore (deleted comments, kept a day): in-memory maps, writes through a Backend (JSON files), upgrades on load
│   │   ├── store.test.ts      Tests for saving and loading thread, canvas, note, widget and deleted-comment files
│   │   ├── range.ts           parseRange(): the part of a static file a Range header asks for (the website's video)
│   │   ├── range.test.ts      Tests for Range headers
│   │   ├── thumbnails.ts      ThumbnailStore: canvas thumbnail images, one file per canvas
│   │   ├── thumbnails.test.ts Tests for the thumbnail files
│   │   ├── pageMeta.ts        Link-preview tags (Open Graph) for canvas pages
│   │   ├── pageMeta.test.ts   Tests for the link-preview tags
│   │   ├── agents.ts          AgentPresence: AI assistants' pointers, labels and presence on a canvas while they work through /mcp
│   │   ├── agentUndo.ts       What undoing an assistant's change puts back, keeping what others changed since
│   │   ├── agentUndo.test.ts  Tests for it
│   │   ├── agents.test.ts     Tests for assistants' presence, labels and leaving
│   │   ├── layout.ts          Geometry for the MCP tools: the box around items, overlaps, and findSpace() for an empty spot
│   │   ├── layout.test.ts     Tests for the layout geometry and findSpace()
│   │   ├── mcp.ts             The MCP endpoint at /mcp: tools for AI assistants (list, read, search and find space; with a token, comment, reply, resolve, and add, change, delete and restore notes, checklists and diagrams)
│   │   ├── mcp.test.ts        Tests for the tools, and for the endpoint through the MCP SDK's client, with and without a token
│   │   ├── persistence.ts     Backend interface (readAll, write, delete) the stores save through, and FileBackend, the one-JSON-file-per-item implementation
│   │   ├── migrations.ts      Postgres schema migrations (MIGRATIONS) and migrate(), applied at startup when STORAGE=postgres (db.ts); importData.ts copies a data folder in
│   │   ├── history.ts         HistoryStore (a JSON-lines log per canvas), rebuilding history from threads
│   │   ├── claims.ts          Claims: items AI assistants are working on, which others' tools leave alone (memory only)
│   │   ├── claims.test.ts     Tests for holding, letting go and running out
│   │   ├── cursors.ts         Where everyone's mouse pointer is (memory only), and checking positions
│   │   ├── cursors.test.ts    Tests for the cursor positions
│   │   ├── robots.ts          Robot users: pretend people moving pointers and replying, for demos
│   │   ├── robots.test.ts     Tests for the robots' movement and replies
│   │   ├── robotLines.ts      What robot users say when they reply, for each kind of canvas
│   │   ├── history.test.ts    Tests for the history
│   │   ├── rateLimit.ts       Per-visitor rate limits: token buckets, visitor address
│   │   ├── weather.ts         WeatherBook: weather from Open-Meteo for GET /api/weather, one set per grid, kept an hour, within a daily and hourly budget
│   │   ├── weather.test.ts    Tests for it: parsing, caching, the budget, the simulated weather
│   │   ├── locate.ts          IpLocator: roughly where a visitor's network is, from DB-IP's database, for GET /api/locate
│   │   ├── locate.test.ts     Tests for it: private addresses, records, monthly downloads
│   │   ├── rateLimit.test.ts  Tests for the rate limits
│   │   ├── avatars.ts         AvatarStore: username → avatar colour, saved to avatars.json
│   │   ├── auth.ts            Optional sign-in with Google or GitHub: /auth routes, signed cookies, AccountStore (accounts.json)
│   │   ├── mentionTurns.ts    MentionTurns: whose turn it is in each thread where assistants were mentioned, handovers and stopping (memory only)
│   │   ├── mentionTurns.test.ts Tests for the order, limits, handovers and stopping
│   │   ├── mentionAnswers.test.ts Tests for whole answers to a mention on a real server: the canvas changed, undone and stopped
│   │   ├── mentionInbox.ts    MentionInbox: mentions of people's own agents by their tokens' handles, waiting for get_mentions (memory only)
│   │   ├── mentionInbox.test.ts Tests for queueing, waiting, marking and dropping them
│   │   ├── reads.ts           What signed-in people have read: ReadStore (reads.json), cleanRead(); reads.test.ts beside it, on the running server
│   │   ├── tokens.ts          Personal access tokens for the MCP endpoint's write tools: TokenStore (tokens.json, hashes only), /api/tokens
│   │   ├── apiKeys.ts         People's own AI API keys: ApiKeyStore (secrets/api-keys.json, AES-256-GCM under KEYS_SECRET, each key's model), /api/keys
│   │   ├── apiKeys.test.ts    Tests for the key encryption and routes
│   │   ├── tokens.test.ts     Tests for making, checking, expiring and revoking tokens, and their routes
│   │   ├── auth.test.ts       Tests for signing, names, profiles and the sign-in flow
│   │   ├── version.ts         The client version (a hash of the built index.html), sent on every connection
│   │   ├── studio.ts          The AsyncAPI Studio address for /asyncapi
│   │   ├── asyncapi.test.ts   Checks public/asyncapi.yaml describes every message in protocol.ts, and the Studio address
│   │   ├── release.ts         Which GitHub release this server is, looked up from its commit
│   │   ├── backup.ts          Backups: the export bundle for GET /api/export, its token check, and restoring
│   │   ├── backup.test.ts     Tests for exporting, restoring and the token check
│   │   ├── release.test.ts    Tests for the release lookup
│   │   ├── version.test.ts    Tests for the client version
│   │   ├── seed.ts            Test content generator (npm run seed), development only
│   │   └── tsconfig.json      Editor-only config, extends ../../tsconfig.server.json and includes the tests
│   └── client/
│       ├── main.tsx           Entry point: the app, and the update notice
│       ├── appVersion.ts      Notices a newer client version from the server (versionWatcher, useUpdateAvailable)
│       ├── appVersion.test.ts Tests for noticing a new version
│       ├── UpdateNotice.tsx   "New version ready": Reload or Later
│       ├── ConnectionBanner.tsx "You're offline", "Can't reach the server", "You're back online", or "Reload"
│       ├── connection.ts      Checking the connection: pings, retry delays, when to say it's lost
│       ├── online.ts          useOnline(): navigator.onLine, with useSyncExternalStore
│       ├── App.tsx            Username gate, then the page for the address; the board: header, canvas, comments panel, state
│       ├── route.tsx          Addresses (/dashboard, / redirecting there under Vite, and /c/<id>): useRoute, navigate, Link, setBeforeLeave (work to finish before leaving a page)
│       ├── route.test.ts      Tests for reading addresses
│       ├── CanvasIndex.tsx    The dashboard: canvas types, New canvas form, canvases as a list or grid, ⋯ menu; the canvas name and rename; not found
│       ├── CanvasFiles.tsx    Download as a file and Open a file…: the button, how far it has got, and what went wrong
│       ├── WebPageDialog.tsx  Add a web page: an address, a file or pasted code, and as on a computer or a phone
│       ├── webPage.ts         From a page's code to messages that add it: newPage(), its pictures' uploads, pageAt() for one at an address, looksLikePage()
│       ├── pageReader.ts      Lists what's seen on a page, laid out in a hidden frame: readPage()
│       ├── svgReader.ts       An SVG file as shapes, or why it can't be: readDrawing(), looksLikeSvg()
│       ├── hiddenFrame.ts     Lays a page or a drawing out in a hidden frame that runs no scripts: inHiddenFrame()
│       ├── colourReader.ts    Reads any CSS colour as red, green, blue and how solid it is
│       ├── gradientPainter.ts A web page's gradients as one colour (painted small by the browser, and averaged), and its soft glows as drawings
│       ├── canvasFile.ts      Fetching a canvas's file, and sending one: its pictures and 3D models first, one by one
│       ├── CanvasOptions.tsx  Background and grid…: a canvas's background colour, background picture, grid and snap to grid
│       ├── dashboard.ts       The dashboard's filter, sort and stable order (pure functions)
│       ├── dashboard.test.ts  Tests for the dashboard's order
│       ├── useRealtime.ts     WebSocket connection, reconnection, canvas and thread state, requests
│       ├── undo.ts            Undo and redo rules: steps, their messages and reverses (pure functions)
│       ├── undo.test.ts       Tests for the undo rules
│       ├── useUndo.ts         A canvas page's undo and redo lists; sends changes so they can be undone
│       ├── selection.ts       What's selected on a canvas: the rules for choosing one item or several (pure functions)
│       ├── selection.test.ts  Tests for the selection rules
│       ├── useSelection.ts    A canvas page's selection: the selected items themselves, and choosing others
│       ├── useComponents.ts   Components on the canvas page: useLinks() (what's linked to what), moving a copy by what's in it, what the options bar offers
│       ├── useComponents.test.ts Tests for the notice of what copies got
│       ├── ComponentButtons.tsx The options bar's buttons for components and linked copies, and their mark
│       ├── useHighlighter.ts  The Highlighter tool: its colour and size, and drawing with it
│       ├── useEraser.ts       The Eraser tool: its size, and rubbing out strokes
│       ├── usePen.ts          The Pen tool: what's drawn so far, and adding it
│       ├── useClipboard.ts    Copy, paste and files dropped on a canvas: what each is, for the canvas page to add
│       ├── UndoButtons.tsx    The Undo and Redo buttons, and the notice of what was undone
│       ├── CanvasToolbar.tsx  The canvas's tools, down the left (CanvasToolbar), and what the tool or selection can change (ContextToolbar)
│       ├── BarMenu.tsx        What that bar is made of: its buttons, its menus, and on phones its panel for the rest
│       ├── DiagramEditor.tsx  The diagram editor: Mermaid text beside a live preview, saved as you type; Download .mmd
│       ├── Tooltip.tsx        Formatted tooltips: a control's name, shortcut keys and a hint
│       ├── CloseButton.tsx    The × that closes every panel, dialog and open thread
│       ├── SparkIcon.tsx      The sparks that mark the assistant and 3D models AI has made
│       ├── keptText.ts        What's written in a comment box but not sent, for when it's opened again
│       ├── keys.ts            Whether undo's keys belong to a text box or to the canvas
│       ├── dragCursor.ts      The cursor for the whole page while something is dragged
│       ├── CommentsPanel.tsx  Thread list with filters, and the single-thread view
│       ├── ThreadCard.tsx     A thread's comments: nesting, reply, edit, like, delete
│       ├── CommentText.tsx    A comment's words, with mentions of the assistants highlighted
│       ├── UndoAnswer.tsx     Undo changes on an assistant's reply, and what it says afterwards
│       ├── UndoAnswer.test.ts Tests for its wording
│       ├── mentionsContext.ts What a comment box offers after "@" (MentionsContext, mentionOptions(), mentionAt()) and Stop for my mentions
│       ├── mentionsContext.test.ts Tests for finding the @ being typed and the choices
│       ├── Composer.tsx       Text box used for new comments, replies and edits
│       ├── ConfirmDialog.tsx  Styled confirmation dialog (native <dialog>)
│       ├── StartHere.tsx      On an empty canvas: three ways to begin
│       ├── HistoryPanel.tsx   The canvas's history, in a panel on the right
│       ├── ModelBrowser.tsx   The 3D model library: search, categories and a picture of each model
│       ├── ColourChoice.tsx   A choice of colours in the shape editor: named ones, ordinary ones, any; and Name this colour
│       ├── ColourSquare.tsx   A named colour as a square with the browser's colour picker, sent when it rests
│       ├── FrameColours.tsx   A frame's own values for the named colours in it
│       ├── ColourList.tsx     The named colours in the layers panel: change, rename, delete
│       ├── ShapeEditor.tsx    The selected shape's colours, outline, corners and angle
│       ├── ModelEditor.tsx    The selected 3D model's colour, finish and shape (stretch, pinch, bulge, twist)
│       ├── PersonPanel.tsx    One person's activity and online state; PersonButton makes names open it
│       ├── Share.tsx          Share button: the system share sheet on touch devices, or the link and embed code (CopyField, shared)
│       ├── AccessTokens.tsx   AI access on the dashboard: the MCP address, and making and revoking access tokens
│       ├── AssistantPanel.tsx  the AI assistant's panel over the canvas: service menu, Clear, the conversation, the question box
│       ├── LayersPanel.tsx    Everything on the canvas as a list: select, reorder, hide, lock; and its button
│       ├── layerTree.ts       The list's rows, where one can be dropped, and what an eye or padlock changes
│       ├── layerTree.test.ts  Tests for it
│       ├── ApiKeys.tsx        API keys on the dashboard: adding, replacing and removing a key for each AI provider; also opened from an assistant
│       ├── useApiKeys.ts      The signed-in person's API keys (providers and hints), shared by the dialog and the assistants
│       ├── share.test.ts      Tests for the embed code
│       ├── UsernameGate.tsx   First screen: choose a username and avatar colour
│       ├── VideoLinkDialog.tsx  Asks for a video's link (Video tool, Change the video's link): says which site it is as it's typed
│       ├── modelUpload.ts     3D models from files: which files are models, making one ready (canvas/modelConvert.ts), uploading it, its name
│       ├── imageUpload.ts     Pictures from files: which files are pictures, preparing one (prepareImage(): as it is, or redrawn as WebP at most 2,560 px), uploading it, and its name
│       ├── PlaybackBar.tsx    Comment playback controls and countdown ring
│       ├── ShortcutsDialog.tsx Keyboard shortcuts dialog (native <dialog>)
│       ├── playback.ts        Playback order and position (pure functions)
│       ├── useNews.ts         What's new for me on a canvas, and marking it read: useNews(), ReadsHere; on the dashboard: useNewsByCanvas()
│       ├── NewDot.tsx         The blue dot on what has something new for me
│       ├── newArrivals.ts     Holds other people's new threads back from the list (the "N new comments" button)
│       ├── newArrivals.test.ts  Tests for which threads are held back
│       ├── playback.test.ts   Tests for playback order and position
│       ├── typingState.ts     Other people's typing, without your own; keeps unchanged state
│       ├── typingState.test.ts  Tests for the typing state
│       ├── timeline.ts        A thread's top-level comments and events in one list, by time
│       ├── timeline.test.ts   Tests for the timeline order
│       ├── typing.tsx         "is typing" signal (throttled) and indicator
│       ├── typing.test.ts     Tests for who it says is typing
│       ├── cursors.ts         Other people's cursors (CursorStore) and sending your own, throttled
│       ├── cursors.test.ts    Tests for the cursor store and throttling
│       ├── feeds.ts           Live data received: FeedStore (each feed's keys and recent events, and moving things' trails, outside React state)
│       ├── feeds.test.ts      Tests for the feed store
│       ├── avatar.tsx         Avatar component, palette, initials, readable text colour, AvatarContext; AccountsContext (pictures, ✓)
│       ├── auth.ts            Sign-in on the client: useAuth() (GET /auth/me), sign-in links, name check, sign out
│       ├── aircraft.ts        Aircraft types (maker, model, seats, shape) by ICAO designator, airlines by callsign: aircraftType(), airlineFor()
│       ├── flags.ts           Flat country flags (country-flag-icons): flagUrl()
│       ├── registration.ts    The country an aircraft's registration belongs to, from its nationality mark: registrationCountry()
│       ├── registration.test.ts Tests for registration countries
│       ├── aircraft.test.ts   Tests for the aircraft and airline tables
│       ├── speedUnits.ts      Units: tables' speed units (km/h, mph, knots, Mach): formatSpeed(), speedOfSound(), useSpeedUnit(); metric or imperial, useUnitSystem(), formatDistance(), formatAltitude()
│       ├── speedUnits.test.ts Tests for the units
│       ├── airports.ts        Airports by city, and near each other, for the airport map
│       ├── airports.test.ts   Tests for the airport search
│       ├── config.ts          useConfig(): the server's settings for the browser (GET /api/config), fetched once they arrive (a failure asked again)
│       ├── theme.tsx          Light and dark theme: the saved choice, the browser setting, and the Theme button
│       ├── ui.ts              Shared Tailwind class strings (buttons, fields)
│       ├── media.ts           useMediaQuery(), and the WIDE, PHONE, TOUCH and READING queries (phones, touch screens)
│       ├── WidgetPage.tsx     A live data widget on its own page (/widgets/<feed id>), watched with feed.watch
│       ├── WidgetsIndex.tsx   The widgets page (/widgets): every feed by kind, aircraft near every airport, Find a widget
│       ├── WidgetCard.tsx     A feed as a card linking to its page, on the dashboard and the widgets page
│       ├── AirportMap.tsx     The widgets page's world map: a dot per city, each opening its airport's aircraft
│       ├── time.ts            "5 minutes ago", "1 h 20 min", and 24-hour clock times with their time zone
│       ├── time.test.ts       Tests for the durations
│       ├── FlightSearch.tsx   The widgets page's flight search: useFlightSearch() (GET /api/flight) and FlightCard
│       ├── transit.ts         useTransitRoute(): a transit route's details from GET /api/transit/route, kept for the page
│       ├── flightNumber.ts    looksLikeFlight(): whether what's typed could be a flight number
│       ├── locate.ts          findMe(): where the person is, from the device, else GET /api/locate
│       ├── flightNumber.test.ts  Tests for it
│       ├── styles.css         Tailwind import, the app's own styles and animations
│       ├── tokens.css         Colour tokens, light and dark palettes; shared with the website
│       └── canvas/
│           ├── InfiniteCanvas.tsx  Camera, pointer/wheel/gesture/keyboard input, zoom controls
│           ├── camera.ts           Pure pan and zoom maths
│           ├── items.tsx           The item sets of each kind of canvas, and their rendering
│           ├── items.test.ts       Tests that the items match their shared positions and preview fingerprints
│   │   ├── itemMessages.ts    What people's messages about items do: one goes to its kind's SharedItems; a selection, hiding and locking, the eraser, taking models apart and frames' layouts are here; ItemServer: what they need from index.ts
│   │   ├── itemMessages.test.ts Tests for messages that touch several items at once, over real connections
│   │   ├── colours.ts         Rules for named colours: cleaning, limits, putColour(), those that come and go with items, and for assistants: names in place of colours, editedColours()
│   │   ├── colourMessages.ts  What people's messages about named colours do; ColourServer: what they need from the server
│   │   ├── colourMessages.test.ts Tests for named colours on the running server: following, linked copies, undo by assistants
│   │   ├── componentMessages.ts What people's messages about components and linked copies do; ComponentServer: what they need from the server
│   │   ├── componentMessages.test.ts Tests for components on the running server: following, refusing, every kind of item, one in another, own widths, limits, undo by assistants, restarts, copied canvases, people changing things at once
│   │   ├── frameOverlap.test.ts  Pages dragged over each other, on the running server
│   │   ├── frameCopies.ts     Copies of a frame with changes of their own, for copy_frame: copyOfFrame(); frameCopies.test.ts beside it, on the running server
│   │   ├── components.ts      Rules for components: refuseTrespass() (what a linked copy refuses), cleaning, newPart()
│           ├── Model3D.tsx         three.js models of the canvas types (lazy-loaded chunk)
│           ├── Models.tsx          3D models from the library on the canvas: frame, dragging, resizing, selecting
│           ├── LibraryModel.tsx    One library model, drawn by modelScene.ts (lazy-loaded with three.js)
│           ├── modelScene.ts       Drawing every library model (or one of its parts) into its own 2D canvas with the shared renderer; loading .glb files; where each part is drawn, for taking a model apart
│           ├── extractLayout.ts    The frames for a model's parts when it's taken apart: each its size and height, side by side
│           ├── glRenderer.ts       The page's one WebGL renderer, shared by everything drawn in 3D (renderInto)
│           ├── Flights3D.tsx       An aircraft feed's 3D view: turning, panning, zooming (pinch too), hover tips and summaries, below it on a phone (lazy-loaded with three.js)
│           ├── flightScene.ts      The 3D view's scene: ground, rings, altitude scale, aircraft, shadows and trails, the weather layer's slab, wind streaks and isobars, and its labels
│           ├── skyDome.ts          The 3D view's sky (SkyDome): a dome round the camera coloured for the sun now, its disc and glow, stars at night, and the sunlight
│           ├── sky.ts              The sky's colours, stars and daylight for the sun's height (skyLook()); no three.js
│           ├── sky.test.ts         Tests for it
│           ├── Weather.tsx         The weather layers' menu (LayersControl), key (LayerKey) and data (useWeather()), for an aircraft map and 3D view
│           ├── weatherLayer.ts     The layers (LAYERS) as both views draw them: their colours, the fading edge, isobars (contours()), the wind's streaks (WindStreaks), and every height's haze (hazeColor()) and marks (scatterMotes()); no three.js
│           ├── weatherLayer.test.ts Tests for it
│           ├── MapWeather.tsx      A weather layer on an aircraft map: the colour field, isobars and streaks, on a canvas between the basemap and the positions
│           ├── flight3d.ts         The 3D view's maths: the scene's area and height scale, positions, the camera's orbit and pan (panOrbit()), long trails
│           ├── reshape.ts          Stretching, pinching, bulging and twisting a model's vertices, fitted back into its frame
│           ├── explode.ts          A model's pieces (its parts, and each part's pieces that don't touch; a one-piece model's faces), pulled apart from its centre
│           ├── explode.test.ts     Tests for exploding
│           ├── reshape.test.ts     Tests for reshaping
│           ├── orientation.ts      A model's orientation: wrapping angles, turning by a drag, where its axes point
│           ├── orientation.test.ts Tests for orientation, checked against three.js
│           ├── frameImage.ts       Saving a frame: its picture's size, the file's name, and saving it (share sheet or download)
│           ├── frameImage.test.ts  Tests for its size and name
│           ├── thumbnail.ts        Thumbnails: the items' fingerprint, capturing the items as an image
│           ├── CommentPins.tsx     Pins and the new comment box, in world space
│           ├── ClaimOutlines.tsx Items AI assistants are working on, outlined with their names
│           ├── RemoteCursors.tsx   Other people's mouse pointers, in world space
│           ├── Notes.tsx           Sticky notes: drawing, dragging, writing in them; their colours
│           ├── Checklists.tsx      Checklists: drawing, dragging, ticking, writing in them
│           ├── Strokes.tsx         Highlighter strokes: drawing them, the line being drawn, selecting and dragging, the pieces left while the eraser rubs, the eraser's pointer
│           ├── Videos.tsx          Videos on the canvas: title bar, picture and play button, the site's player once pressed (each person's own), dragging, resizing
│           ├── Images.tsx          Pictures on the canvas: the image, dragging, resizing from the corner keeping its shape (keepShape()), imageUrl()
│           ├── Shapes.tsx          Shapes and text boxes on the canvas: drawing each type, dragging, the eight handles (a line's two), writing in them (ShapeText)
│           ├── shapeGeometry.ts    Resizing and turning a box by its handles and moving a line's end: resizeTurned(), turnedTo(), moveLineEnd()
│           ├── shapeGeometry.test.ts Tests for the resizing and turning maths
│           ├── Cuts.tsx            Cuts off what sticks out of frames, with a style sheet for the items' elements
│           ├── cuts.ts             The part of the canvas each item shows in: cutsOf(), cutPath(); cuts.test.ts beside it
│           ├── CopyDrag.tsx        Dragging anything in a linked copy moves the copy: round all the items' layers
│           ├── Selection.tsx       Several selected items: an outline round each, the box round them all, dragging them together (SelectionGroup)
│           ├── wallpaper.ts        Background pictures: wallpaperUrl() (the app's own or an uploaded one), useWallpaperDark() (measures an uploaded one)
│           ├── wheelScroll.ts      useWheelScroll(): lets the wheel scroll a list inside an item instead of zooming (widgets)
│           ├── strokes.test.ts     Tests for simplifying and drawing lines, and strokes as items
│           ├── Diagrams.tsx        Mermaid diagrams on the canvas: drawing, dragging, selecting
│           ├── PointSummary.tsx    A map point's summary: speed gauge, compass, and an aircraft's airline, type, drawing and figures
│           ├── slider.ts           A panel as a slider of slides (touch, mouse drag, trackpad, buttons): useSlider(), slideOutcome()
│           ├── swipe.test.ts       Tests for reading a swipe
│           ├── TransitSummary.tsx  A transit vehicle's trip in its summary: route, where it's going, next stop, stops left
│           ├── transitPath.ts      transitLine(): the pattern a vehicle is on, split where it is; tested in transitPath.test.ts
│           ├── FlightRoute.tsx     An aircraft's route in its summary: RouteSummary (its map, airports, progress, distance left, estimated arrival), RouteBar (the progress bar with the aircraft on it, in the table too), routeLabel()
│           ├── AircraftSide.tsx    An aircraft drawn from the side, as SVG
│           ├── TailFin.tsx         An airline's tail fin (its Soaring Symbols drawing, or its colours), for an aircraft's summary
│           ├── aircraftShapes.ts   Aircraft drawings from their proportions: sideView(), and the map's markers seen from above
│           ├── aircraftShapes.test.ts  Tests that every type draws in its box, and the markers' kinds and sizes
│           ├── motion.ts           Aircraft between polls: forecast() (dead reckoning from speed, track, bank and climb) and Motion, the glide to each new position
│           ├── motion.test.ts      Tests for the forecast, the glide and when it stops
│           ├── markers.ts          Map markers seen from above for aircraft and vehicles (car, truck, bus, tram, train, boat, ship…): markerFor()
│           ├── markers.test.ts     Tests that every kind has a marker, and which marker a point gets
│           ├── markerGroups.ts     Colour groups for map markers by a pattern in the label (a train's type, a line, a route): MARKER_GROUPS
│           ├── markerGroups.test.ts Tests for the groups, their colours and counts
│           ├── AirportPicker.tsx   An aircraft widget's airport button and its searchable list of airports
│           ├── Widgets.tsx         Live data widgets: frame, header (view, key, Live), map, chart, table and number views
│           ├── widgetDraw.ts       Drawing maps and charts on a <canvas>: Web Mercator views, scales, ticks, labels, colours, hit testing, the table's order (tableOrder, stepKey), a map's height above a summary (mapHeight)
│           ├── widgetDraw.test.ts  Tests for the drawing maths
│           ├── MapTiles.tsx        A map's basemap in its own canvas (MapTiles), kept until the next picture is drawn, and its credit (MapCredit)
│           ├── basemap.ts          CARTO's vector styles (styleUrl), the key on their requests (withKey), the zoom and credit (MAP_CREDIT)
│           ├── vectorMap.ts        One off-screen MapLibre GL JS map that draws every map in turn (renderMap)
│           ├── tiles.test.ts       Tests that the tiles cover a view exactly, wrap round the world and stop at the poles
│           ├── tableSearch.ts      A table's search: what each row is searched by, and the rows a query keeps
│           ├── tableSearch.test.ts Tests for the table's search
│           ├── gltfLoader.ts       The page's one glTF loader, with the Draco, Meshopt and KTX2 decoders, and counting what a file really holds
│           ├── modelConvert.ts     Makes a .glb of an uploaded .gltf, .stl or .obj file with three.js, and checks it opens (loaded only when needed)
│           ├── Pen.tsx             Freeform shapes by hand: the one being drawn (PenPreview), and changing a shape's points and curves (PointEditor)
│           ├── pen.ts              What a press with the Pen tool does, and adding, moving, curving and deleting points; pen.test.ts beside it
│           ├── clipboard.ts        Copying and pasting one item or several: what a copy keeps, and where it lands (the last copy in the tab)
│           ├── mermaid.ts          Loading Mermaid when first needed, drawing (strict security, per theme, cached), frame sizes, recognising pasted Mermaid
│           ├── mermaid.test.ts     Tests for those helpers, against the sample files
│           ├── world.ts            WorldContext: world coordinates for content dragged on the canvas, and snapping to the grid (place, size); SettledZoomContext
│           ├── minimap.ts          The minimap's maths (frame, layout, view) and drawing
│           ├── minimap.test.ts     Tests for the minimap's maths
│           └── assets/             Images used by items
├── scripts/
│   ├── bench-canvas.mjs       Canvas performance benchmark (npm run bench:canvas)
│   ├── airports.mjs           The airports list, src/shared/airports.ts, from OurAirports' data (npm run airports)
│   ├── icons.mjs              The app icon's PNG and ICO sizes, from public/favicon.svg (npm run icons)
│   ├── template-previews.mjs  Pictures of each canvas type, into public/templates/ (npm run template-previews)
│   ├── sample-previews.mjs    Thumbnails of the sample diagrams, into public/samples/mermaid/ (npm run sample-previews)
│   ├── model-assets.mjs       The 3D model library's glTF files, built with three.js, into public/models/ (npm run model-assets)
│   ├── model-previews.mjs     A picture of each library model, into public/models/ (npm run model-previews)
│   ├── wallpapers.mjs         The canvas background pictures, drawn as SVG from fixed seeds, into public/wallpapers/ (npm run wallpapers)
│   ├── readmeStage.mjs        The made-up review the README's pictures and demo use: its own server and data, four pretend people
│   ├── restore-backup.mjs     Writes a backup from /api/export back into a data folder (after npm run build)
│   ├── readme-images.mjs      The README's hero and screenshots, light and dark, into assets/readme/ (npm run readme-images)
│   ├── readme-demo.mjs        The README's demo recording, as assets/readme/demo.gif and the website's site/public/demo.mp4 (npm run readme-demo; needs ffmpeg)
│   ├── assistantStage.mjs     The demo's poster, and @Claude changing it as the script says (assistantStandIn.mjs sends the server's requests to it)
│   ├── docs-images.mjs        The user guide's screenshots, into docs-site/docs/user-guide/img/ (npm run docs-images)
│   ├── docs-image-index.mjs   The docs' picture indexes (Images and diagrams; Screens at a glance in the user guide), written by docusaurus.config.ts on each docs build or preview
│   ├── docs-image-index.test.mjs Tests for it: anchors, finding pictures, the page
│   ├── site-images.mjs        The website's screenshots, light and dark, cropped, into site/src/assets/shots/ (npm run site-images)
│   ├── profile-renders.mjs    Counts component re-renders per interaction (npm run profile:renders)
│   ├── release.mjs            Creates the GitHub release for a deployed commit, or backfills them (see Deployment, Releases)
│   ├── releaseVersion.mjs     The next version, and the release's title and notes (pure functions)
│   └── releaseVersion.test.mjs Tests for the versions and notes
├── samples/mermaid/           Sample .mmd files: every flowchart shape and line, decisions, one of each common diagram type, and an invalid one
├── public/favicon.svg         The app icon (the source); favicon.ico, favicon-32.png, apple-touch-icon.png and icon-512.png are made from it
├── public/asyncapi.yaml       The WebSocket API as an AsyncAPI 3.0 document, served at /asyncapi.yaml
├── public/samples/mermaid/    Each sample diagram's thumbnail, for the editor's Start from a sample menu
├── public/models/             The 3D model library: <id>.glb (glTF 2.0) and <id>.webp for each model
├── public/wallpapers/        The canvas background pictures (CANVAS_WALLPAPERS): <id>.svg, made by npm run wallpapers
├── public/templates/          Each canvas type's preview picture, and keys.json (their items fingerprints); copied into the build
├── assets/readme/             The README's hero image, screenshots and demo GIF (npm run readme-images, readme-demo); not served by the app
├── site/                      The website at / (Astro): see [The website](website.md)
│   ├── src/pages/             One file per page: index.astro (/), features.astro, build.astro, changelog.astro
│   ├── src/layouts/Base.astro The head, navigation and footer of every page
│   ├── src/components/Shot.astro A screenshot in the page's theme (light and dark versions)
│   ├── src/components/Architecture.astro The architecture as boxes and arrows, on the build page
│   ├── src/components/Pair.astro Who built it: my GitHub avatar and Claude's mark (src/assets/oliver.jpg, claude.svg)
│   ├── src/components/canvas/ The home page's canvas: Item.astro (an item), Pin.astro (a pin and its thread), Comment.astro
│   ├── src/scripts/canvas.ts  The home page's canvas: camera, panning and zooming, map, threads, tour, pointers
│   ├── src/landing.ts         The home page's people, scripted threads and tour stops
│   ├── src/features.ts        The features page's text
│   ├── src/releases.ts        The GitHub releases, fetched at build time, for the changelog (releases.test.ts)
│   ├── src/assets/shots/      The screenshots (npm run site-images)
│   ├── src/facts.ts           Read from the repository at build time: figures, limits, and decision(n) for links to DECISIONS.md
│   ├── public/                The demo video and its poster (npm run readme-demo), copied as they are
│   ├── src/styles/site.css    Tailwind, with the app's colour tokens (src/client/tokens.css)
│   ├── src/styles/canvas.css  The home page's canvas, and its page view
│   ├── src/links.ts           Addresses the website links to: the app, the docs, GitHub
│   └── astro.config.mjs       Astro: one folder per page, Tailwind, the app's icons under astro dev
├── docs-site/                 Docusaurus documentation (this site); docs/technical/images.md and docs/user-guide/screens.md are generated (git-ignored)
├── .github/workflows/ci.yml   CI: typecheck, lint, formatting, test, build (app and docs)
├── .github/workflows/release.yml A GitHub release for each successful Railway production deploy
├── .github/workflows/backup.yml  A nightly encrypted copy of the production data, kept 30 days
├── .github/dependabot.yml     Weekly dependency update PRs (see Deployment)
├── .claude/settings.json      Claude Code's shared settings: lets agents branch, commit, push and call gh api without a permission prompt
├── .oxlintrc.json             Lint rules (npm run lint)
├── .prettierrc.json           Code formatting (npm run format), and .prettierignore: what it leaves alone
├── browser-tests/             The app in Chrome, one or two people at once: comments, items, frames, web pages, phones, selection, clipboard, drawing, dashboard, connection; helpers in browserkit.ts (npm run test:browser)
├── vitest.browser.config.ts   Their settings
├── vitest.config.ts           Unit tests: src/**/*.test.ts and scripts/**/*.test.mjs, in Node (npm test)
├── LICENSE.md                 Functional Source License 1.1, MIT Future License (FSL-1.1-MIT)
├── REVIEWERS.md               A guide for reviewers: the submitted version, where to look first, what came after
├── DECISIONS.md               Product and technical decisions, with reasons
├── PRODUCT.md                 Who the app is for, what matters now, what it won't do, and the words it uses
├── AGENTS.md                  Notes for coding agents and contributors
├── index.html                 Vite HTML entry
├── vite.config.ts             Vite: React, Tailwind, dev proxy
├── tsconfig.json              Client (and shared) TypeScript config, used by Vite and editors
├── tsconfig.server.json       Server (and shared) TypeScript config, builds to dist/node; leaves out tests
└── tsconfig.test.json         Type-checks the server tests
```

## Build output

```text
dist/
├── client/   Vite build of the React app
└── node/     Compiled server (dist/node/server/index.js is the entry point)
docs-site/build/  Docusaurus build, served at /docs
site/dist/        Astro build of the website, served at /
```

`dist/`, `docs-site/build/`, `site/dist/` and `data/` are git-ignored. The docs are built inside `docs-site/` rather than `dist/`, because the root `package.json` sets `"type": "module"`. That would make Node treat Docusaurus's CommonJS build files as ES modules, and the build would fail.

## Where to make common changes

| Change | Files |
|---|---|
| A new message or field | `src/shared/protocol.ts`, then `src/server/threads.ts` and `src/server/index.ts`, then the client |
| A new rule for comments | `src/server/threads.ts` |
| A new stored field | `src/shared/protocol.ts`, plus a default in `upgrade()` in `src/server/store.ts` so old files still load |
| A canvas item | `src/client/canvas/items.tsx`. Changing items changes what `itemsKey()` gives, so thumbnails are recaptured |
| Canvas input or camera behaviour | `src/client/canvas/InfiniteCanvas.tsx`, `src/client/canvas/camera.ts` |
| Pins | `src/client/canvas/CommentPins.tsx` |
| Colours | `src/client/tokens.css` (the app and the website) |
| The website | `site/src/pages/`, `site/src/layouts/Base.astro` (see [The website](website.md)) |

`AGENTS.md`, at the root of the repository, has a longer table, with what to mind in each area.

### A new kind of item

A video, a shape and a sticky note are each a kind of item. Another one needs:

1. **Shared:** its type, messages and limits in `src/shared/protocol.ts`, and a place in the lists of kinds there (`AddedItem`, `NewItemMessage`, the `snapshot` message).
2. **Rules:** a file in `src/server/` like `videos.ts`, with its `ItemRules` for `sharedItems.ts`.
3. **Storage:** its store in `store.ts`, and `ITEM_KINDS` in `persistence.ts` for Postgres.
4. **Server lists:** `ITEM_STORES`, `SHARED`, `makeItem()` and `saveItems()` in `index.ts`; `LIMITED` there for its messages; `ITEM_KINDS` in `items.ts`; `KINDS` in `itemMessages.ts`; and `copyItems()` and `deleteCanvas()` in `canvasMessages.ts`. Its fields in `FILE_FIELDS` in `src/shared/canvasFile.ts`, and its case in `makeFrom()` in `canvasFiles.ts` if they don't match its create message ([Canvas files](canvas-file.md#changing-the-format)).
5. **Assistants:** `ADD_KINDS` or `PLACE_KINDS` in `mcp.ts`, and `canvasText()` in `assistants.ts`.
6. **On the canvas:** a layer in `src/client/canvas/` like `Videos.tsx`, its case in `CanvasItem` in `items.tsx`, `KINDS` in `Selection.tsx`, and its tool in `CanvasToolbar.tsx` and `ShortcutsDialog.tsx`.
7. **In the client:** its list in `useRealtime.ts`; its steps in `undo.ts` and `useUndo.ts`; `SelectKind` in `selection.ts` and its list in `useSelection.ts`; `createMessageFor()` in `canvas/clipboard.ts` and its list in `useClipboard.ts`; and lines in `HistoryPanel.tsx`.
8. **Tests:** an entry in `KINDS` in `server.test.ts`, and in the browser tests for selecting and copying, which go through every kind.
9. **Documentation:** as for any message, item and tool (`AGENTS.md`, Keep the documentation up to date).

The type checker finds many of these once the kind is in `protocol.ts`, but not all.
