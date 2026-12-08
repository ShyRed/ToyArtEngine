# Architecture overview

How ToyArtEngine fits together. Terms are defined in [CONTEXT.md](../../CONTEXT.md); the reasons behind
each choice are in [docs/adr/](../adr/README.md). This page describes the target architecture. The
binding API contract for the runtime that M01 builds (ECS, scheduler, loop, events, style, input,
animation, render, `createGame`, automation, errors) is [m01-runtime-api.md](m01-runtime-api.md); M02
(physics, Character Controllers, camera rigs, input feel, Level requests, replay) adds
[m02-runtime-api.md](m02-runtime-api.md), and M03 (Style Vector, blends, toy materials, outlines, post
pipeline, Quality Presets, Paper Cutouts, particles, feel, visual regression) adds
[m03-runtime-api.md](m03-runtime-api.md), and M04 (Data Documents, the Asset registry and import
tooling, Levels, Prefabs, Stable IDs, Chunk Keys, skeletal animation, JSON Schemas and the engine
catalog) adds [m04-runtime-api.md](m04-runtime-api.md), and M05 (the UI layer: Overlay Slots, Bound
Values, Screens, Binding Contexts, rebinding, Glyphs, String Tables, Local Settings, the dev console)
adds [m05-runtime-api.md](m05-runtime-api.md), and M06 (the Game server: hosting, the dev proxy,
SQLite storage and migrations, Accounts and tokens, Project documents and uploads, health, rate
limits, security headers, Native AOT, and the `@toyart/net` client) adds
[m06-runtime-api.md](m06-runtime-api.md), and M07 (the first Game template: the
`ToyArtEngine.Client` build targets, Client Sync with Managed Imports, the doctor, `dotnet new
toyart-game`, `toyartVite` and the generated-Game smoke test) adds
[m07-runtime-api.md](m07-runtime-api.md), and M08 (the in-game editor: Edit State and Test Runs,
Editor Commands, picking, Gizmos, the View Override, the inspector, Editor Extensions, saving with
conflicts and Drafts, Level format v3, Behavior hot reload) adds
[m08-runtime-api.md](m08-runtime-api.md), and M09 (the realtime protocol: the protocol DSL and its
generated codecs, the WebSocket at `/ws`, Rooms, single-player, the Entity store, replication with
Prediction and Interpolation, `game.room`, network diagnostics) adds
[m09-runtime-api.md](m09-runtime-api.md), and M10 (Game protocols and their codegen, Game Actions
and Rule Handlers, Networked Entities, Ownership Transfer, delegated simulation, Entity messages,
Interest Management, Game World persistence with Edit Layers and Player saves, graceful shutdown,
the Room Level flow, invite links) adds [m10-runtime-api.md](m10-runtime-api.md), and M11
(Procedural Building Blocks: Cosmetic Generators and toy meshes, Recipes and Generator Presets,
the seed hierarchy, the Generation Pool, Kit Pieces and the Kit Grid, instanced and Static Batch
rendering, `game.generation`, the editor's Kit brush and GLB bake, `procgen:preview` and
`procgen:bake`) adds [m11-runtime-api.md](m11-runtime-api.md); the later contract wins where they
disagree.

## 1. Big picture

A Game is a **TS client** (Deno + Vite, runs in the browser) plus a **C# server** (ASP.NET Core, Native AOT,
SQLite). The server is always present ([ADR 0021](../adr/0021-server-always-present-and-csharp-rule-handlers.md)).

```mermaid
flowchart LR
  subgraph Browser["Browser - TS client"]
    Game["Game code<br/>createGame + Behaviors"] --> Engine["@toyart/engine"]
    Engine --> Canvas["Canvas<br/>WebGPU / WebGL2"]
    Engine --> Overlay["HTML/CSS Overlay"]
  end
  subgraph Server["Game server - C# Native AOT"]
    Host["Game host<br/>Server/Program.cs"] --> Lib["ToyArtEngine.Server"]
    Lib --> DB[("SQLite file<br/>+ asset folder")]
  end
  Engine <-- "WebSocket<br/>MessagePack" --> Lib
  Engine <-- "HTTP API<br/>auth, assets, projects" --> Lib
  Lib -- "serves built client" --> Browser
```

## 2. Client packages

All packages live in `packages/<name>/`, are named `@toyart/<name>`, and export from `mod.ts`. Arrows
point from a package to what it depends on. `core` is at the bottom; `engine` is the umbrella at the top.
Nothing may depend on `engine`, and no package below `editor` may import `editor`.

```mermaid
flowchart BT
  core["core<br/>ECS, loop, time, scheduler,<br/>events, math, easing, registry"]
  render["render<br/>three.js WebGPU, cameras, toy material,<br/>outlines, post FX, cutouts, particles,<br/>environment light, bakes, grass, Impostors"]
  physics["physics<br/>Rapier, colliders,<br/>character controller, axis locks"]
  input["input<br/>actions, axes, contexts,<br/>rebinding, glyphs"]
  audio["audio<br/>mixer, voices, spatial, music,<br/>zones, impacts, toy-synth worklet"]
  animation["animation<br/>tweens, feel (squash, lean, idle),<br/>animator, Animation Graphs,<br/>Toy Figure clips, Face Decals"]
  assets["assets<br/>Asset registry, manifest, Data Documents,<br/>loaders by type, hot reload (three-free)"]
  style["style<br/>Style Presets, Style Vector,<br/>blends, layers, zones,<br/>Lighting Moods"]
  procgen["procgen<br/>Generator contract, cosmetic meshes,<br/>SFX synth, music sequencer,<br/>Mesh Detail, Toy Figures, Generation Cache"]
  world["world<br/>Levels, Prefabs, entity documents,<br/>Chunk Keys, World dumps; later streaming,<br/>Floating Origin"]
  net["net<br/>Accounts, HTTP, settings mirror,<br/>realtime client, Rooms, replication,<br/>prediction; generated protocol"]
  ui["ui<br/>Overlay Slots, Bound Values, Screens,<br/>UI Theme, String Tables, Glyphs;<br/>optional Preact binding"]
  editor["editor<br/>Preact + signals, lazily loaded:<br/>Edit State, commands, Gizmos,<br/>inspector, saving, extensions"]
  engine["engine<br/>createGame, public API re-exports"]
  protocol["protocol<br/>protocol DSL, Game codegen<br/>(tooling, M10)"]

  render --> core
  physics --> core
  input --> core
  audio --> core
  animation --> core
  assets --> core
  ui --> core
  ui --> input
  ui --> style
  ui --> assets
  render --> style
  render --> procgen
  audio --> style
  audio --> procgen
  audio --> assets
  animation --> style
  animation --> assets
  render --> assets
  style --> core
  procgen --> core
  procgen --> assets
  world --> core
  world --> assets
  world --> style
  world -. "by Resource name" .-> render
  world -. "by Resource name" .-> physics
  world -. "M12" .-> procgen
  net --> core
  net --> world
  protocol --> core
  editor --> world
  editor --> net
  editor --> ui
  editor --> input
  editor --> style
  editor --> procgen
  editor --> assets
  editor --> core
  editor -. "types + seams via the Editor Host" .-> render
  editor -. "types" .-> physics
  engine --> style
  engine --> world
  engine --> net
  engine --> ui
  engine --> input
  engine --> physics
  engine --> render
  engine --> animation
  engine --> procgen
  engine --> assets
  engine --> audio
  engine -. "dynamic import on F1" .-> editor
  engine -. "dynamic import when localPlayers.max > 1" .-> inputLocal["input/local"]
```

Rules:

- `core` has no dependencies on three.js, Rapier or the DOM.
- `physics` imports only `core`; Rapier is loaded through one dynamic `import()` in the Plugin's async
  `load`, typed by hand-written type-only declarations, so engine's static graph contains neither
  three.js nor Rapier ([ADR 0028](../adr/0028-rapier-compat-build-loaded-on-demand.md)).
- Render never imports physics: engine injects a read-only `CameraPhysics` seam, and engine's glue
  Systems are the only place where Actions, cameras and Character Controllers meet
  ([ADR 0029](../adr/0029-character-controllers-on-rapier-kcc-with-intent-data.md),
  [ADR 0032](../adr/0032-camera-rig-state-ownership.md)).
- Components are plain data; three.js objects (in `render`) and Rapier bodies (in `physics`) are derived
  state ([ADR 0005](../adr/0005-in-house-data-first-ecs.md)).
- **Visual Components** (`defineComponent(..., { visual: true })` in core) hold presentation state only:
  feel and the Feel Pose, `readability`, `styleOverride`, Style Zones, Paper Cutouts, Parallax Layers,
  particle emitters. Gameplay Tick Systems never read them and the default State Hash leaves them out, so
  presentation never changes replays ([ADR 0040](../adr/0040-feel-as-derived-visual-tick-data.md)).
- Since M03 `procgen` is worker-safe (the Generator contract PROC-01), and `render` may import
  `procgen` (Paper Cutout outlines, felt tuft scatter); since M11 `procgen` imports `core` and
  `assets` (the `recipe` document format; `assets` stays three- and DOM-free)
  ([ADR 0038](../adr/0038-generators-and-procedural-detail.md),
  [ADR 0077](../adr/0077-recipes-and-generator-presets-are-data-documents.md)). `animation` reads style but
  never render; render reads `feelPose` by Component name.
- Since M04 `assets` imports only `core`: the registry is three-free, and render registers the
  `mesh` and `texture` loaders after renderer init through dynamic imports, so headless Games run
  every Level, Prefab and animator path without three.js
  ([ADR 0045](../adr/0045-asset-ids-sidecars-projects-and-a-three-free-registry.md)). `world`
  imports `core`, `assets` and `style` and reaches physics, render and the Perspective by Resource
  name (`world.resource("physics")`), never by import. `animation` imports `assets` for clip
  metadata; `render` imports `assets` for handles and loaders.
- The import tooling (`tools/assets/`, WASM encoders) is imported by no package and never reaches a
  browser bundle ([ADR 0046](../adr/0046-wasm-import-toolchain-with-committed-outputs.md)).
- `net/src/generated/protocol.g.ts` is generated by `protocol/codegen.ts`; never edit it by hand.
- Since M10 `protocol` (`@toyart/protocol`) holds the protocol DSL and the Game codegen and imports
  only `core`. No runtime package imports it: schemas and codegen run at build time, and the
  generated `game_protocol.g.ts` of a Game imports only `@toyart/net`, whose descriptor types and
  payload codecs it uses ([ADR 0072](../adr/0072-game-protocols-travel-as-tagged-payloads.md)).
  `world` holds the client `SpatialIndex` (WLD-13).
- Since M05 `ui` imports `core`, `input`, `style` and `assets` (all core-only leaves). It never
  imports render or world: engine glue feeds it the screen projection through the `UiProjector`
  seam and Level loading progress through `setLoadingSource`. Preact appears only under
  `packages/ui/preact/` and, through dynamic imports, in the engine's dev panels; the static graph of
  `@toyart/engine` contains no Preact
  ([ADR 0051](../adr/0051-ui-state-is-pulled-once-per-frame.md)). Every Action and Axis belongs to one
  Binding Context in `input`, and Screens push those contexts
  ([ADR 0052](../adr/0052-binding-contexts-own-their-actions.md)).
- Since M06 `engine` imports `net`: engine glue (`engine/src/net/`) restores the Session and
  mirrors the `settings` document before the first Frame. The Access Token lives only in the
  closure of `createNetClient`, never in storage or a URL
  ([ADR 0057](../adr/0057-hmac-access-tokens-and-rotating-refresh-cookies.md)). Since M09 `net`
  imports `core` and `world` (replication spawns Prefabs for Remote Copies) and nothing else; it
  never imports physics, render, ui or engine. The engine wires physics (Correction smoothing
  through the physics teleport), ui (connection Screens) and the Player Character lookup into the
  replication Plugin through its options
  ([M09 contract §2](m09-runtime-api.md#2-packages-and-file-layout)).
- Since M08 the editor sits beside the engine, not below it: `@toyart/editor` imports core,
  input, assets, world, net, ui (with `@toyart/ui/preact`), style, Preact and `@preact/signals`,
  and render and physics for types only. It **never imports `@toyart/engine` and never imports
  three.js** (the layering test enforces both): the engine hands it an **Editor Host** with the
  World, the registry, time, input, UI, style, assets, the renderer seams, physics, the net client
  and a few callbacks, and the editor reaches render only through those seams. The engine imports
  the editor only through one dynamic `import()` behind a build-time literal, so its static graph
  never reaches the editor ([ADR 0065](../adr/0065-editor-ships-as-ts-source-behind-a-build-opt-in.md)).
- Since M20 `input` has a second, lazy entry, `@toyart/input/local` (still core-only): the Local
  Player driver (device assignment, joins, Device Loss, per-slot Inputs and recording streams).
  The eager `@toyart/input` keeps only the `localPlayers` Resource facade (slot 0) and the types.
  The engine reaches the driver and its own co-op runtime (`engine/src/local_coop/`: spawns,
  Keep-in-Frame Rules, HUD panels, arrows, badges, guest seats) through one dynamic `import()` in
  `local_coop_lazy.ts`, awaited by `start()` only when `localPlayers.max` is above 1. Render's
  Group Camera reads Player positions by Component name and never imports physics; the engine
  publishes the Tick framing into render's `groupFraming` Resource
  ([ADR 0100](../adr/0100-local-players-each-own-one-input-and-exclusive-devices.md),
  [ADR 0101](../adr/0101-group-camera-frames-players-from-tick-state.md)).
- Since M18 `input` has a third lazy entry, `@toyart/input/touch` (core and DOM only): the touch
  runtime (Touch Layouts, sticks, buttons, Look and Swipe Zones, layout validation, editing mode).
  The eager `@toyart/input` keeps the option types, `DEFAULT_TOUCH_LAYOUTS` and
  `touchControlsVisible`. The engine imports the entry once, in `engine/src/touch/touch_lazy.ts`,
  when Touch Controls become visible; Games never import it
  ([ADR 0120](../adr/0120-touch-layouts-are-data-per-perspective.md)). Other M18 code follows the
  same split: small eager facades (`game.platform`, `game.frameRate`, `game.profiler`,
  `game.targetAssist`, the settings appliers) with the page side of platform services, Device
  Loss Recovery, the colour vision layer data and the high-contrast token set behind `import()`.
- Since M16 the engine has three opt-in entries that nothing eager imports:
  `@toyart/engine/kit` (the Gameplay Kit, `engine/src/kit/`: one Plugin per feature, local rules
  offline and server-validated built-in Game Actions online,
  [ADR 0103](../adr/0103-gameplay-kit-is-an-opt-in-engine-entry.md)), `@toyart/engine/screens` (the Default
  Screens and the settings Screen, `engine/src/screens/`) and `@toyart/engine/testing`
  (`createTestWorld`, `engine/src/testing/`, for `deno test` only). Their texts are the opt-in
  engine String Tables (`packages/engine/strings/`). Pathfinding (`findPath`, `NavMap`) is pure code
  in `world/src/nav/`, and the decal renderer is a lazy chunk of `render`
  ([gameplay-kit.md](../gameplay-kit.md), [game-testing.md](../game-testing.md)).
- Game code imports only from `@toyart/engine` and its public subpaths: `@toyart/engine/vite` in
  `vite.config.ts`, optionally `@toyart/engine/preact` for Preact UI (the same module as
  `@toyart/ui/preact`, which engine packages and the editor use), and the opt-in
  `@toyart/engine/kit`, `@toyart/engine/screens` and `@toyart/engine/testing`.

## 3. Server modules

`ToyArtEngine.Server` is one ASP.NET Core library organized by feature folder (namespaces follow
folders). A Game's `Server/` project is a few lines: `builder.AddToyArtEngine()` and
`app.MapToyArtEngine()`, then its own services, `/api/game/` endpoints, sign-in methods
(`IAuthProvider`) and readiness checks through standard DI; Rule Handlers (since M10) and Critical
Generators (M12) register the same way. Solid links exist since M06 (Realtime and Rooms since M09,
Levels on the server, Gameplay and Persistence since M10); dashed ones arrive later.

```mermaid
flowchart TB
  subgraph Lib["ToyArtEngine.Server"]
    Hosting["Hosting + Configuration<br/>AddToyArtEngine, MapToyArtEngine,<br/>options, problems"]
    Client["Client<br/>embedded or folder client files,<br/>immutable assets/, SPA fallback"]
    Dev["Dev<br/>Dev Proxy to Vite (HTTP + HMR),<br/>Vite child process"]
    Security["Security<br/>headers, CSP, rate limits"]
    Health["Health<br/>/healthz, /readyz"]
    Auth["Auth and Accounts<br/>guest, password, IAuthProvider,<br/>Access + Refresh Tokens, roles"]
    Projects["Projects<br/>Project Documents, Revisions,<br/>Files Mode / Database Mode"]
    AssetsApi["Assets<br/>uploads, Upload Validation,<br/>content-addressed blobs"]
    Docs["Documents<br/>canonical JSON + MessagePack"]
    Storage["Storage<br/>SQLite (WAL), SQL migrations,<br/>hand-written repositories"]
    Realtime["Realtime<br/>/ws endpoint, origin check,<br/>handshake, Resume Tokens,<br/>decode limits, rate limits"]
    Rooms["Rooms<br/>Room manager, Join Codes,<br/>20 Hz tick loop per Room,<br/>Entity store, Snapshots,<br/>sanity checks"]
    Levels["World (M10)<br/>Level catalog: Spawn Points and<br/>Networked Entities from Level documents"]
    Gameplay["Gameplay (M10)<br/>Game protocols, Game Action dispatch,<br/>Rule Handlers, inventory, Edit Layers,<br/>data tables"]
    Persist["Persistence (M10)<br/>Game World and Player save stores,<br/>write-behind writer, graceful shutdown"]
    Worlds["Open Worlds (M13)<br/>Chunk streaming and activation"]
    Gen["Generation (M12)<br/>Critical Generator registry,<br/>Critical Data cache"]
    Kit["Gameplay Kit (M16)<br/>pickups, Flags, Dialogue, Build Mode,<br/>Spawners, World Transformations"]
  end
  Protocol["ToyArtEngine.Protocol<br/>generated message types"]
  GameProto["Game's GameProtocol.g.cs<br/>generated Game codecs"]

  Hosting --> Security
  Hosting --> Health
  Hosting --> Auth
  Hosting --> Projects
  Hosting --> AssetsApi
  Hosting --> Client
  Hosting --> Dev
  Health --> Storage
  Auth --> Storage
  Projects --> Docs
  Projects --> Storage
  AssetsApi --> Storage
  Hosting --> Realtime
  Realtime --> Auth
  Realtime --> Rooms
  Realtime --> Protocol
  Rooms --> Protocol
  Rooms --> Levels
  Rooms --> Gameplay
  Gameplay --> Kit
  Rooms --> Persist
  Levels --> Projects
  Gameplay --> Projects
  Gameplay --> GameProto
  Persist --> Storage
  Realtime -.-> Worlds
  Worlds -.-> Gen
  Worlds -.-> Persist
  Gen -.-> Storage
```

- **Storage.** One SQLite file (WAL, `busy_timeout`) plus a blob folder. Migrations are embedded
  `Storage/Migrations/NNNN_<slug>.sql` files, each applied in its own transaction at startup and
  pinned by hash; only `Storage/` touches SQL, always with parameters
  ([ADR 0011](../adr/0011-sqlite-with-handwritten-repositories.md)).
- **Accounts and tokens.** Accounts are separate from Players and connections
  ([ADR 0056](../adr/0056-accounts-players-and-connections-are-separate.md)). Passwords use
  PBKDF2-HMAC-SHA256 with 600,000 iterations; the server issues `tae1` HMAC Access Tokens (15 min)
  and rotating Refresh Tokens in an httpOnly `SameSite=Strict` cookie, stored hashed, with reuse
  detection per Session ([ADR 0057](../adr/0057-hmac-access-tokens-and-rotating-refresh-cookies.md)).
- **Project content.** One Project per server. Files Mode (Development) reads and writes the Game's
  Content Folder, so edits land in git and Vite reloads them; Database Mode (Production) keeps
  Revisions in SQLite over the shipped content. The server writes canonical JSON computed in C#,
  byte-identical to `@toyart/assets`, and never validates Component bodies
  ([ADR 0060](../adr/0060-project-content-files-in-development-revisions-in-production.md)).
- **Deployment.** The built client is embedded in the Native AOT executable; `e_sqlite3` ships
  beside it ([ADR 0059](../adr/0059-native-aot-deployment-embedded-client-and-sqlite-beside.md)).
  Client files, API and health share one origin; the server sends no CORS headers.
- **Realtime.** One WebSocket per client at `GET /ws`, one message per frame, subprotocol
  `toyart-msgpack` (or `toyart-json` for the JSON debug mode). The upgrade checks the `Origin`
  against the request's own origin and `ToyArt:Realtime:AllowedOrigins` (TAE8901). The first
  message is `Hello` with the Access Token (never in the URL) or a Resume Token; the server answers
  `Welcome` or `Refused`. Every client message is decoded with the byte and depth limits and the
  schema's field limits before a Room sees it (TAE8904, TAE8905); a token bucket limits messages
  per connection ([ADR 0069](../adr/0069-realtime-connections-handshake-and-resume.md)).
- **Rooms.** One Room is one running Level. Each Room runs its own tick loop task (20 Hz, absolute
  deadlines) with an inbox; only that loop changes the Room's state. The Entity store keeps plain
  data (net id, Owner, Prefab, Level, quantized transform, velocity and opaque Component blobs) and
  never simulates physics. Snapshots are deltas per connection against what was last enqueued,
  with no acks on the ordered transport
  ([ADR 0070](../adr/0070-rooms-tick-on-one-thread-and-send-deltas-without-acks.md)).
  `ToyArt:Realtime:Mode = SinglePlayer` turns create and quick join into a private one-Player Room
  on the same code path.
- **Levels on the server (M10).** The Room reads its Level document and the Prefabs it uses
  through the Project content (the Project store, else the served client's manifest), takes the
  Spawn Points and binds every `networked` Entity to a Net Id by Stable ID. It places Player
  Characters itself (saved position, else a Spawn Point) and assigns Owners: the Player holding an
  Entity, else the lowest-RTT Delegate, else the server
  ([ADR 0074](../adr/0074-networked-level-entities-and-delegated-simulation.md)). Each member
  receives the Entities within two Chunks of its Player Character
  ([ADR 0076](../adr/0076-interest-management-by-chunk-rings.md)). Code Levels keep the M09
  behaviour.
- **Gameplay (M10).** Game Actions arrive as tagged payloads in engine envelopes, are decoded by
  the Game's generated C# and run in Rule Handlers on the Room thread under a Room synchronization
  context; failures are codes plus String Table keys
  ([ADR 0072](../adr/0072-game-protocols-travel-as-tagged-payloads.md),
  [ADR 0073](../adr/0073-rule-handlers-run-on-the-room-thread.md)). Inventories, Player data and
  Edit Layers live in the Room.
- **Persistence (M10).** The Room thread never touches SQLite. Game World and Player save loads
  happen before a command reaches the Room; Rooms hand immutable batches of dirty records to one
  writer every 10 s and at shutdown, which commits each in a transaction
  ([ADR 0075](../adr/0075-game-world-persistence-with-edit-layers.md)). Graceful shutdown refuses
  new connections, writes final batches, drains the writer and closes within 10 s.
- **Tick profiling (M18).** `Diagnostics/RoomTickProfiler` times each Room tick's phases
  (`messages`, `actions`, `simulation`, `interest`, `snapshots`, `persistence`, `other`) with
  `Stopwatch` timestamps into rings of 600 Ticks. It feeds the metric
  `toyart.room.tick.phase.duration` and the admin Room detail (`tickProfile`, `tick`);
  `/api/admin/status` adds process memory. The Soak and the CI benchmarks read these numbers
  instead of a per-Player metric.

A Room is a Game World that is one Level; an Open World process hosts one large Game World. Both use the
same Game World module, so Chunk persistence, ownership and Interest Management are written once.

## 4. Runtime data flow on the client

Each Frame the scheduler runs Systems in fixed phases. Physics runs on a fixed step (default 60 Hz),
rendering at display rate.

```mermaid
flowchart LR
  Devices["Keyboard, mouse,<br/>gamepad, touch"] --> Input["input<br/>Actions and Axes"]
  NetIn["net: received<br/>Snapshots, ownership"] --> Systems
  Input --> Systems["Gameplay Systems<br/>Behaviors, Character Controller"]
  Systems --> Physics["physics<br/>Rapier fixed step,<br/>relative to Floating Origin"]
  Physics --> Sync["write back to<br/>transform Components"]
  Sync --> Style["style.evaluate<br/>blends, transitions,<br/>layers, zones"]
  Style --> Anim["animation<br/>tweens, animator to Animator Pose,<br/>feel to Feel Pose"]
  Anim --> Render["render<br/>sync Object3Ds, draw"]
  Sync --> NetOut["net: send updates<br/>for owned Entities"]
  Render --> UI["ui.flush<br/>Bound Values update<br/>Overlay DOM"]
```

Phases, in order: `input`, `preTick`, `tick`, `postTick`, `preRender`, `render`, `postRender`
([ADR 0025](../adr/0025-system-context-phases-and-deferred-structural-changes.md)). The three Tick
phases run 0 to 5 times per Frame at the fixed Tick rate; the others run once per Frame. Ordering
inside a phase uses `after`/`before` and Labels; the earlier stage names map onto phases and Labels
like this ([M01 contract §16](m01-runtime-api.md#16-doc-adr-and-stub-changes-shipped-with-m01)):

| Earlier name | Phase             | Label (M02/M09)  |
| ------------ | ----------------- | ---------------- |
| net-receive  | preTick           | netReceive       |
| gameplay     | tick              | before physics   |
| physics      | tick              | physics          |
| post-physics | postTick          | physicsWriteback |
| animation    | postTick          | animation        |
| net-send     | postTick          | netSend (last)   |
| render       | preRender, render | render.*         |
| ui           | input, postRender | ui               |

Since M02 the three physics `tick` Systems (`physics.sync`, `physics.controllers`, `physics.step`)
are members of the Label `physics` **and** of the trailing Label `phaseEnd`, so every other `tick`
System (gameplay, AI writing Character Intent, `engine.playerIntent`, `engine.cameraControl`) runs
before physics without declaring it; `physics.writeback` (Label `physicsWriteback`) runs first in
`postTick`. Level switches requested from gameplay (`world.resource("level").request(...)`) run at
the next Tick boundary (`simulation.afterTick`), never between Frames, so a replay that crosses a
portal is identical headless and in a browser
([M02 contract §4.9, §10.3](m02-runtime-api.md#49-systems)).

Since M03 `style.evaluate` runs in `postTick` after `physicsWriteback` and before `animation`: Style
Transitions, layer fades and Style Zones advance by Ticks, so the resolved Style Vector is deterministic Tick
state that render interpolates like transforms
([ADR 0033](../adr/0033-style-is-a-tick-evaluated-channel-vector.md)). `animation.feel` then turns the feel
Components into the Feel Pose, and the engine glue `engine.feelTriggers` turns landings and jumps into
squash triggers.

Since M04 `animation.animator` runs in `postTick` between `animation.tweens` and `animation.feel`:
it advances each Animator's state machine, blend weights and phase from Animation Graph documents and
manifest clip durations and writes Pose Rows into the Animator Pose; `render.skinning` (preRender,
after `render.sync`) samples the glTF tracks for those rows. `engine.levelPortals` (postTick) turns
a Level Portal's Trigger into a Level request
([ADR 0047](../adr/0047-skeletal-animation-as-visual-tick-data.md)). A Level switch by Asset ID holds
Ticks from the end of the fade-out until the Level and its dependencies are loaded, so the switch Tick
never depends on load time; headless code uses `game.stepAsync`
([ADR 0050](../adr/0050-tick-holds-for-asynchronous-level-loads.md)).

Since M05 the ui Plugin adds two frame-phase Systems with the Label `ui`: `ui.navigation` (`input`,
after `input.poll`) moves focus and activates items of the top Screen from the menu Actions and
opens Screens bound with `openOn`; `ui.flush` (`postRender`, after `input.haptics`; in browser
Games after `engine.overlay`) evaluates every Bound Value once and writes the DOM in a read pass
and a write pass, so UI shows the state of the last Tick drawn, at most one write per target per
Frame ([ADR 0051](../adr/0051-ui-state-is-pulled-once-per-frame.md)). `engine.settingsSave` runs
after `ui.flush` and writes changed Local Settings at most once per Frame
([ADR 0053](../adr/0053-local-settings-are-a-data-document.md)). Binding Context pushes, releases and
Binding changes are refused inside the Tick phases (TAE3017), so the routing every Tick sees is fixed;
a context switch releases the Actions that lost their context and suppresses held controls, so Input
Recordings replay unchanged ([ADR 0052](../adr/0052-binding-contexts-own-their-actions.md)). No new
Tick-phase System exists; UI reads real time only in frame phases.

Recenters of the Floating Origin happen between physics steps
([ADR 0015](../adr/0015-float64-positions-and-floating-origin.md)).

### Render pipeline (M03)

- **One toy uber-material.** Every Material Family renders through `ToyMaterial` (a standard node
  material with the custom toy lighting model); sheen, clearcoat, toon bands, rim and the shadow tint are
  lighting-model terms driven by uniforms, and each family has one fixed Detail Recipe
  ([ADR 0034](../adr/0034-one-toy-uber-material.md)). Materials are cached by family and color
  reference, never by color value.
- **Style is uniforms.** Render binds each Style Vector channel it uses to one shared TSL uniform and only
  writes `.value`; outline hulls fade by opacity, effects a preset turns off are weighted to 0, the light
  pool is fixed. A style change never builds a node or a pipeline.
- **One post graph per Quality Preset:** scene pass (MRT color, normal, emissive, shadow floor) → AO →
  edge ink (`high`) → depth of field → bloom (emissive only) → tone mapping → FXAA → grade in OKLab →
  vignette → grain → L floor. A Quality Preset switch is the only rebuild; it pre-compiles and renders
  once off screen before it shows
  ([ADR 0035](../adr/0035-quality-presets-are-the-only-rebuild-trigger.md)). Outlines are inverted hulls
  on every Quality Preset ([ADR 0036](../adr/0036-outline-methods.md)).
- **Captures** render the same pipeline as the screen (deterministic mode for visual regression,
  [ADR 0037](../adr/0037-visual-regression.md)); particles are analytic GPU particles evaluated from Tick
  time ([ADR 0041](../adr/0041-analytic-gpu-particles.md)).

### Documents and assets (M04)

- **The document is the product.** Everything M04 persists (Levels, Prefabs, the Asset Manifest,
  Animation Graphs, World Dumps) is a **Data Document**: a JSON value with the envelope `type`,
  `formatVersion`, optional `$schema` and `id` for Assets, whose body is described by the same core
  `Fields` that describe Components. One schema walk gives validation, default filling, canonical
  JSON, canonical MessagePack, the generated JSON Schemas under `schemas/` and the dependency graph.
  Ordered migrations upgrade old documents and old Component data on load and declare the fields they
  move or remove, so a leaf diff proves nothing is dropped
  ([ADR 0042](../adr/0042-data-documents-canonical-json-and-migrations.md)).
- **Stable IDs.** Document Entities carry an `"id"`; at runtime it lives in the core `uid`
  Component, indexed by the `stableIds` Resource. References in documents are those strings.
  Code-spawned Entities have no `uid`, so the M02 Input Recordings keep their State Hashes
  ([ADR 0043](../adr/0043-stable-entity-ids-and-document-references.md)).
- **Levels and Prefabs share one path.** Prefab Instances, Prefab Overrides, Prefab Variants and
  nesting are document transforms that flatten to the same entity list a Level holds; a Level is one
  Chunk by document and its `entities` are the Chunk Content M13 reuses. Saving merges the live World
  onto the loaded document; hot reload applies the document diff by Stable ID at a Tick boundary
  ([ADR 0044](../adr/0044-prefab-instances-overrides-variants-and-nesting.md),
  [ADR 0048](../adr/0048-levels-are-one-chunk-document.md)).
- **Asset registry.** The Resource `assets` resolves Asset IDs through the Asset Manifest and hands
  out ref-counted handles (released Assets are disposed at the end of the Frame); preloads report
  progress; types without a loader resolve to their manifest entry (headless). Render registers the
  `mesh` loader (GLTFLoader with Meshopt and three's glTF-only Draco decoder, lazy) and the
  `texture` loader (KTX2 with `detectSupport`, PNG, JPG, WebP).
- **Projects.** Each app declares its Project in one Project Definition (`toyart.project.ts`), read
  by `createGame({ project })`, `deno task assets:import`, `deno task schemas`/`catalog` and the
  headless tests. In dev, `toyartContentPlugin` (`@toyart/engine/vite`) serves the Content Folder,
  merges live-scanned documents into the manifest and sends one HMR event per changed file, without a
  page reload.

```mermaid
flowchart LR
  Src["content/source/<br/>GLB, PNG + sidecars"] --> Import["deno task assets:import<br/>(WASM encoders)"]
  Docs["content/levels, prefabs, anim<br/>(Data Documents)"] --> Import
  Import --> Out["content/imported/<br/>Meshopt GLB, KTX2"]
  Import --> Manifest["assets.manifest.json<br/>hashes, deps, meta"]
  Manifest --> Registry["Resource assets<br/>handles, ref counts"]
  Out --> Registry
  Docs --> Registry
  Registry --> World["world<br/>resolve + spawn Levels/Prefabs"]
  Registry --> Render["render<br/>mesh/texture loaders"]
```

### UI layer (M05)

- **One Overlay per Game.** `@toyart/ui` takes over the M01 Overlay root and builds fixed layers in
  z-order: `world` (Anchors) < `hud` (a 3 × 3 grid of nine Overlay Slots) < `touch` < `fade` <
  `modal` < `toast` < `dev`. Slots and layers pad themselves by the Safe Area, and every
  selector of the base CSS is scoped to the Overlay root, so nothing leaks into the host page or the
  editor.
- **Screens.** The Screen Stack (`ui.screens`) couples menus to input: a modal Screen pushes its
  Binding Context (default `menu`), may hold Ticks, makes everything below it `inert` and contains
  Tab; Focus Groups give keyboard, D-pad and left stick one navigation path. No `<dialog>` top layer
  is used, so the `dev` layer stays above menus.
- **Look and language.** The UI Theme writes `--toy-*` custom properties from the evaluated Style
  Vector; String Tables are Data Documents with an in-house ICU subset and a per-key fallback chain
  ([ADR 0054](../adr/0054-string-tables-and-an-icu-subset.md)); `<toy-glyph>` shows the control of
  an Action on the Active Device from vendor-neutral defaults or a Game's Glyph Set.
- **Local Settings.** One `settings` Data Document in `localStorage`, loaded before the first
  Frame, holds locale, quality, UI Theme pin, Binding overrides and accessibility choices
  ([ADR 0053](../adr/0053-local-settings-are-a-data-document.md)).
- **Dev UI.** The dev console (`game.commands`, Console Commands) and the Dev Tools Panel are Preact
  chunks imported behind an inline build-time gate, so a plain production build ships neither.
- **Errors.** `@toyart/ui` owns TAE94xx–95xx ([ADR 0055](../adr/0055-error-codes-for-toyart-ui.md)).

### Editor (M08)

The editor runs inside the Game page and edits the same Component data the Game runs
([ADR 0022](../adr/0022-in-place-lazy-loaded-editor.md)); the user guide is
[docs/editor.md](../editor.md).

- **Loading.** `createGame({ editor })` takes `"dev"` (default: dev and automation builds),
  `"ship"` (also production builds made with `toyartVite({ editor: true })`, for Accounts with the
  `editor` or `admin` role) or `false`. F1 is a DOM key listener of the engine (Ticks may be held,
  so it cannot be an Action read in a Tick); the first F1 imports the editor chunk, Editor
  Extensions listed in the Project Definition load with it, and the engine calls
  `startEditor(host)` once. Without the build opt-in a production build contains no editor code
  (`check:bundle`, PERF-09, [ADR 0065](../adr/0065-editor-ships-as-ts-source-behind-a-build-opt-in.md)).
- **Edit State and Test Runs.** Entering Edit Mode reloads the current Level from its authored
  document (Level Script not run) and holds Ticks: that World is the **Edit State**. A **Test Run**
  dumps it, runs the Level Script and releases the hold; stopping restores the dump exactly
  ([ADR 0063](../adr/0063-edit-mode-edits-the-authored-level.md)). Frames keep rendering while
  Ticks are held, so every edit shows in the next Frame.
- **Editor Commands.** Every change is an undoable command on Entities addressed by Stable ID;
  after each one the editor recomputes the hierarchy (`syncHierarchy`) and syncs physics
  (`syncNow`) because no Tick runs. A gizmo or slider drag is one undo step.
- **Render seams, not three.js.** Picking (`pick`, `pickRect`, `screenRay`, also for gameplay,
  REN-25), the selection outline, editor hide and lock, thumbnails and the **View Override** (the
  editor camera: a perspective or orthographic pose render draws through instead of the Used
  Camera) are optional `Renderer` members. Gizmos are SVG in the editor's Overlay layer, placed with
  render's projection ([ADR 0064](../adr/0064-screen-space-gizmos-and-a-render-view-override.md)).
- **UI.** The editor mounts with Preact into its own Overlay layer `editor`, above `dev`; its root
  carries `data-toyart-editor`, every CSS selector is scoped to it, and it lets pointer events
  through to the canvas outside its panels. The inspector is generated from Component schemas;
  Editor Extensions add panels, field editors, Gizmos, tools and palette commands through the same
  interfaces the built-in panels use. Shortcuts are Actions of the `editor` Binding Context,
  matched against DOM key events.
- **Saving.** Save writes the Edit State onto its base document (`levelDocumentFromWorld` with
  `removeMissing`) through the typed `projectDocuments` client of `@toyart/net`, with the loaded
  revision as `If-Match`. A 409 opens a diff with a client-side three-way merge or overwrite;
  Drafts keep unsaved edits in `localStorage`
  ([ADR 0066](../adr/0066-editor-saves-with-client-side-merge-and-drafts.md)). In Development the
  server writes the Content Folder, so saves land in git (SRV-31). Uploaded Assets reach the running
  registry through the server's uploads manifest.
- **Hot reload.** In dev, `toyartVite()` makes the Project Definition module accept HMR; the engine
  replaces changed Plugins' Systems and Behavior schemas in place at a Frame boundary
  (`Registry.hotReplace`), so the Edit State and unsaved edits survive.

```mermaid
flowchart LR
  F1["F1 (DOM key listener)"] --> Control["game.editor<br/>policy, role check"]
  Control -- "dynamic import()" --> Editor["@toyart/editor<br/>startEditor(host)"]
  Engine["@toyart/engine"] -- "Editor Host:<br/>World, registry, time, input,<br/>ui, assets, renderer seams, net" --> Editor
  Editor -- "Editor Commands" --> World["World<br/>(Edit State)"]
  Editor -- "pick, View Override,<br/>outline, thumbnails" --> Render["@toyart/render"]
  Editor -- "projectDocuments.put<br/>If-Match" --> Server["Game server<br/>documents API"]
```

### Performance, platform and accessibility (M18)

Contract: [m18-runtime-api.md](m18-runtime-api.md); guides [performance.md](../performance.md),
[mobile.md](../mobile.md) and [accessibility.md](../accessibility.md). None of these mechanisms
changes a Style Vector value; only a Quality switch rebuilds.

- **Profiling.** core's Simulation owns a `SimulationProfiler`: per-System timings into
  preallocated rings of 120 Frames, written by the scheduler with one branch per System when off and
  no allocation when on. The engine exposes it as `game.profiler` (`?profile=1|marks`, User Timing
  marks only with `marks`), the F3 line and `__toyart.perf()`; render feeds GPU time from WebGPU
  timestamp queries into it through `renderer.engineSeams`.
- **Frame loop.** The engine's Frame loop asks `game.frameRate` whether this animation frame does
  work: the Frame Rate Cap, lowered while paused, unfocused or idle in Edit Mode. It hands the
  target fps to render, whose frame budget is `1000 / targetFps`.
- **Adaptive quality.** Inside the render backend two pure controllers judge the worked-Frame
  intervals: Dynamic Resolution changes the pixel ratio first; Adaptive Quality steps the Quality
  Preset only when resolution is at its floor, and up once per Game with GPU headroom. The engine
  picks the start level from the Capability Report (`engine/src/quality/`) before the renderer
  exists and corrects it once the backend is known
  ([ADR 0119](../adr/0119-adaptive-quality-resolution-first-then-quality-steps.md)).
- **Device Loss Recovery.** A watcher on WebGPU `device.lost` and `webglcontextlost` marks the
  renderer `recovering`; the render Systems skip drawing while Ticks, input, UI and audio run on. A
  lazy recovery chunk creates a new backend of the same kind, re-runs the Quality warm-up and lets
  the normal sync path rebuild every render object from Components and the Assets' CPU data, so no
  Asset reloads ([ADR 0118](../adr/0118-device-loss-recovery-rebuilds-render-state-from-components.md)).
- **Touch runtime.** The lazy `@toyart/input/touch` lays out the Touch Layout of the current
  Perspective in the Overlay's `touch` layer and feeds the Touch Bindings into the same input
  runtime as every other device. The engine glue adds tap-to-interact (`renderer.pick` →
  `touchTapped`, read by the Gameplay Kit's Interactables) and Target Assist, whose Systems scale
  the `look` Axis and nudge the Character Intent of slot 0.
- **Accessibility knobs.** The settings appliers turn each accessibility field into a knob of the
  package that owns the effect ([ADR 0121](../adr/0121-accessibility-settings-drive-engine-knobs.md)):
  Style Layers for colour vision and reduced motion (`style`), `renderer.accessibility` for blur,
  camera lag, outlines, flash and bloom (`render`), the UI Theme for text scale, high contrast and
  Player Colours (`ui`), `input.toggleMode`, `physics.assists` and `time.assistScale`. Every
  full-screen flash goes through `renderer.flash()` and its Flash Limiter, and every post graph ends
  in a Luminance Guard ([ADR 0123](../adr/0123-full-screen-flashes-are-limited.md)).

### Visual fidelity (M21)

Contract: [m21-runtime-api.md](m21-runtime-api.md); guide
[procedural-art.md](../procedural-art.md). Everything that makes a toy scene look finished is
generated at load, varies by uniforms, textures and instance counts only, and is checked by a
frozen-time capture. Only a Quality switch or a Level load (inside the warm-up) builds a pipeline.

```mermaid
flowchart LR
  style_pkg["style<br/>Style Preset v3:<br/>Moods expanded per contributor"] --> vector["Style Vector<br/>(resolved light, haze, shafts,<br/>bake strengths)"]
  vector --> env["render: environment<br/>cube + PMREM on light change,<br/>SH probe every Frame"]
  vector --> post["render: post graph per Quality<br/>god rays, SMAA, contact shadows"]
  procgen_pkg["procgen (Generation Pool)<br/>meshes + Mesh Detail,<br/>Toy Figures"] --> engine_glue["engine glue<br/>toyFigureModels, warm-up phases"]
  procgen_pkg --> gen_draws["render: generated draws<br/>toyDetail, bake per family,<br/>Impostor cards"]
  engine_glue --> figures["render: SkinnedMesh +<br/>Face Decal"]
  bakes["render: Texture Bakes<br/>(fixed TSL graph per Bake Recipe)"] --> gen_draws
  cache[("IndexedDB<br/>Generation Cache")] <--> bakes
  cache <--> engine_glue
  vector --> grass["render: Grass Fields<br/>(vertex-stage blades)"]
```

- **Light.** `@toyart/style` expands each contributor's Lighting Mood before blending
  (`expandMood`), so Moods blend through the Style Vector like any value
  ([ADR 0125](../adr/0125-lighting-moods-expand-before-blending.md)). Render renders a sky-only
  cube of the resolved style and PMREMs it into one persistent target when the light inputs move
  (never per Frame), and evaluates an L2 spherical-harmonics probe on the CPU every Frame; both feed
  the toy lighting model's indirect term ([ADR 0124](../adr/0124-environment-light-from-the-resolved-style.md)).
  Haze reaches the sky through the sky node; shafts are a god-ray post stage on `high`/`ultra` and
  instanced Shaft Cards below.
- **Image quality.** `ultra` is a fourth, opt-in Quality; SMAA replaces the FXAA downgrade above
  `low` and no temporal anti-aliasing ships ([ADR 0129](../adr/0129-ultra-quality-and-smaa-without-taa.md)).
  `shadowMode(quality, rig, backend)` picks one fitted map or two cascades and PCF or PCSS; shaped
  blob shadows and contact-AO patches share one instanced draw.
- **Surface.** Every mesh Generator ends with `finishMesh`, which computes Mesh Detail (AO,
  curvature, wear) in the Generation Pool; render carries it in a `toyDetail` attribute. Texture
  Bakes are rendered at load by one fixed TSL graph per Bake Recipe into mipmapped RGBA8 textures;
  every toy material samples exactly one bake texture, so a bake never changes a graph. Bakes,
  Toy Figure meshes and face atlases are cached best effort in the IndexedDB Generation Cache
  (`@toyart/procgen`, DOM-only and lazy; [ADR 0126](../adr/0126-texture-bakes-and-the-generation-cache.md)).
- **Density.** Grass Field blades are built in the vertex stage from the instance index per 8 m
  tile with no per-instance buffers; Grass Benders go into a fixed uniform array. Recipes marked
  `impostor` bake hemi-octahedral atlases on the GPU and switch to dithered instanced cards far
  away ([ADR 0127](../adr/0127-grass-field-and-impostors.md)). The editor paints grass density
  through pure helpers in `@toyart/procgen`, so it still never loads a render module.
- **Characters.** The Visual Component `toyFigure` is defined in the engine because it ties three
  packages together: the engine glue generates the figure with `toyFigure@1` in the Generation
  Pool, retargets `@toyart/animation`'s one clip set onto it and paints its face atlas, and fills
  the Resource `toyFigureModels`; render draws it through the ordinary model path as a skinned model
  ([ADR 0128](../adr/0128-toy-figures-share-one-rig-and-clip-set.md)). The engine registers the
  built-in graph `anim.toy-figure` over the built-in mesh meta `mesh.toy-figure`.
- **Load.** The engine's Level prewarm runs the phases `baking` (generation, bakes, Impostor
  atlases) and `warmingUp` (`renderer.prewarm()`: shadow mode, environment, `compileAsync`, then
  three hidden Frames through the real shadow and post passes) behind the loading Screen;
  `renderer.stats.pipelines` is budgeted per Quality.
- **Time.** `renderer.time` is the one render clock every shader time input reads; freezing it
  (`?frozen=`) makes art-heavy captures deterministic on the pinned CI backend.
- **Layering.** All M21 runtime code lives in render's lazy backend chunk or behind `import()`
  (bake runner, grass renderer, Impostor baker, figure mesh, Generation Cache, Toy Figure glue and
  clip data); eager code adds Components, Quality rows, Style v3 types and the migration, facades
  and automation members.

## 5. Network replication

Since M09 a Room replicates placed Entities to its Players; since M10 only those within two Chunks
of each Player's Player Character. The flow of one Room, as the engine runs it with
`multiplayer.mode: "auto"`:

```mermaid
sequenceDiagram
  participant A as Client A (owns Player Character A)
  participant S as Server Room (20 Hz tick loop)
  participant B as Client B
  A->>S: Hello (Access Token or Resume Token)
  S->>A: Welcome (Player id, Resume Token, tick rate)
  A->>S: QuickJoin (Level key, replicated Component names)
  S->>A: RoomJoined (Room, Join Code, net id of Player Character A)
  S->>A: Snapshot (full)
  loop every Tick
    A->>A: Simulate Player Character A at once (Prediction)
    A->>S: OwnedUpdate (quantized transform, velocity, changed blobs)
    S->>S: Ownership and sanity checks (speed, teleport, altitude)
    S->>B: Snapshot (delta against B's last Snapshot)
    B->>B: Interpolate the Remote Copy of A 100 ms behind server time
  end
  opt a check failed
    S->>A: Correction (last accepted state)
    A->>A: Snap beyond 2 m, else smooth over 100 ms
  end
```

- **Client side.** The replication Plugin `net` adds `net.clock` (`input`, fills the `netTime`
  Resource once per Frame), `net.receive` (`preTick`, Label `netReceive`: applies queued Snapshots
  and Corrections), `net.interpolate` and `net.correct` (`preTick`), and `net.send` (`postTick`,
  Label `netSend`, last: one `OwnedUpdate` per server Tick). Messages are queued by the realtime
  client's callbacks and applied only inside Ticks. With no Room the Systems return at once and
  allocate nothing ([M09 contract §10](m09-runtime-api.md#10-client-replication-net-08-net-10-net-12-net-13)).
- **On the wire.** Positions travel as Chunk Key plus Chunk-local millimetres (`y` absolute),
  rotations as smallest-three in 32 bits, velocities in mm/s. `transform` is typed; every other
  replicated Component (`multiplayer.replicate`, default `characterState`) is an opaque blob of at
  most 4 KB that the server stores and forwards without decoding
  ([ADR 0071](../adr/0071-replication-quantized-transforms-and-opaque-components.md)).
- **Remote Copies.** A client shows another Owner's Entity as a Remote Copy marked `netRemote`:
  the reported Prefab, else a clone of the local Player Character, with input and controller
  Components stripped and a kinematic capsule in place of the Character Controller.
- **Codec.** Every message is defined once in `protocol/schema.ts`; codegen writes a typed
  MessagePack codec for TS and C# plus a JSON debug codec, and refuses a breaking change without a
  `protocolVersion` bump (TAE8201,
  [ADR 0068](../adr/0068-typed-messagepack-codec-and-a-protocol-lock.md)).

Since M10 a Game adds its own vocabulary, and Players hand Entities to each other:

```mermaid
sequenceDiagram
  participant A as Client A
  participant S as Server Room (Room thread)
  participant DB as SQLite (persistence writer)
  participant B as Client B
  B->>S: RequestOwnership (box)
  S->>B: OwnershipChanged (granted, last state)
  S->>A: Snapshot (box: Owner B)
  A->>S: GameAction CollectMarble (Game tag 10001, payload)
  S->>S: Rule Handler: checks, Edit Layer remove, inventory add
  S->>A: GameActionResult (ok, result) and InventoryChanged
  S->>B: EditOps (remove), GameEvent MarbleCollected
  A->>S: EntityMessage Bump (box)
  S->>B: EntityMessageDelivery (B owns the box)
  S-->>DB: every 10 s: dirty Entities, Edit ops, Player saves
```

- **Game protocol data flow.** A Game's `protocol/schema.ts` is compiled by the Game codegen into
  `client/src/generated/game_protocol.g.ts` (descriptors over `@toyart/net`'s payload codecs) and
  `Server/Generated/GameProtocol.g.cs` (explicit MessagePack readers and writers, registered with
  `AddGameProtocol`). On the wire a Game Action is `GameAction{requestId, actionTag, payload}`: the
  server decodes the envelope with the engine's limits first, then the payload with the Game's
  codec, so Game bytes never reach C# code undecoded.
- **Ownership.** Networked Entities belong to the Player holding them, else to a Delegate (lowest
  RTT), else the server. A new Owner receives the last accepted state; the others see the owner
  change in their next Snapshot.
- **Level flow.** `LevelChange` → every client loads and answers `LevelReady` → `LevelStart` with
  its spawn, after all are ready or 30 s.

## 6. Authority model

```mermaid
flowchart TB
  Server["Server<br/>final Authority, persistence, validation"]
  Server -- "owns" --> NPCs["NPCs, world objects,<br/>Critical Data, inventories"]
  Server -- "grants ownership" --> ClientA["Client A"]
  Server -- "grants ownership" --> ClientB["Client B"]
  ClientA -- "simulates" --> PA["Player A,<br/>objects A holds"]
  ClientB -- "simulates" --> PB["Player B,<br/>objects B holds"]
  ClientA -. "Game Actions" .-> Server
  ClientB -. "Game Actions" .-> Server
```

- Every replicated Entity has exactly one Owner; only the server performs Ownership Transfers
  (on request, by delegation, or from a Rule Handler).
- Entities no Player holds are simulated by a Delegate client, never by the server
  ([ADR 0074](../adr/0074-networked-level-entities-and-delegated-simulation.md)).
- Owned updates are sanity-checked, not re-simulated ([ADR 0008](../adr/0008-distributed-authority-multiplayer.md)).
- Cheat-sensitive state changes go through Game Actions and Rule Handlers.

## 7. Critical vs cosmetic generation

```mermaid
sequenceDiagram
  participant C as Client (world package)
  participant W as Web Worker (procgen)
  participant S as Server (Generation)
  participant DB as SQLite
  C->>S: Chunk (x, z) entered render ring
  S->>DB: Lookup (world, chunk, generator, version, seed)
  alt cache miss
    S->>S: Run Critical Generators (C#, deterministic)
    S->>DB: Store Critical Data
  end
  S->>S: Apply Edit Layer
  S->>C: Critical Data (heights, layout, spawns)
  C->>C: Build collision + gameplay Entities
  C->>W: Cosmetic job (seeded from Critical Data)
  W-->>C: Grass, decor, mesh variations
```

Clients never regenerate Critical Data. Cosmetic output may differ slightly between clients
([ADR 0017](../adr/0017-critical-server-cosmetic-client-generation.md)). A Level is one Chunk and follows the
same flow once.

**M12 (Level Recipes).** A Level names a Level Recipe in `settings.recipe`. When a Room loads the
Level, the server's `CriticalGenerationService` (`Workers` background tasks, priorities `Now` and
`Ahead`, in-flight sharing) resolves its critical steps, serves each from the `critical_data` cache
or runs the C# Critical Generator (integer and Q16.16 math, guarded by Golden Hashes,
[ADR 0082](../adr/0082-critical-generators-use-integer-math-and-golden-hashes.md)) and posts the
result to the Room as a command; the Room thread never waits. Members get `CriticalData` (tagged
millimetre payloads, [ADR 0083](../adr/0083-critical-data-is-tagged-millimetre-payloads-cached-per-chunk-step.md)) after
`RoomJoined`, or `CriticalUnavailable`. On the client `@toyart/net` decodes it into the
`criticalData` Resource (core types), and the engine's `engine.criticalContent` System builds
runtime Entities without `uid`: the Level Recipe Entity (its cosmetic steps run through the
Generation Pool with the Critical Data as `input.critical`), a heightfield collider, proxy
colliders, wall boxes and layout Kit Grids
([ADR 0085](../adr/0085-clients-dress-critical-data-with-runtime-entities.md)).
`engine.criticalHold` holds Player Characters until those colliders exist. The editor's Live
Preview sends `CriticalParams`; the Room regenerates after a 300 ms debounce and pushes a new
revision to every member ([ADR 0084](../adr/0084-level-critical-recipe-and-live-regeneration-through-the-room.md)). Guide:
[critical-generators.md](../critical-generators.md).

**M13 (Open Worlds, streaming).** A Level with `settings.openWorld` is an Open World hosted by one
shared Open World Room ([ADR 0086](../adr/0086-open-worlds-are-levels-hosted-as-one-shared-room.md)).
Clients pull Chunks by request within server-checked Streaming Rings
([ADR 0087](../adr/0087-clients-request-chunks-within-server-checked-rings.md)):

```mermaid
sequenceDiagram
  participant E as Client engine (engine.openWorldStreaming)
  participant N as RealtimeChunks (@toyart/net)
  participant R as Open World Room (Room thread)
  participant L as Background loads (SQLite, generation service)
  E->>E: ChunkStreamer.update(focus): desired states per ring
  E->>N: request(wants: full for simulate/render, low for low-detail)
  N->>R: ChunkRequest (≤ 32 wants, known revision and edit seq)
  R->>R: Checks: bounds, range from the server-known Chunk, queue
  alt slot not loaded
    R->>L: LoadChunk (edit ops, persistent Entities) + Critical Data (pinned versions)
    L-->>R: ChunkLoaded, ChunkCriticalReady (Room commands)
  end
  R->>N: CriticalData (unless current) + ChunkEdits (ops after the known seq), subscribe
  R->>N: ChunkSummary (17 × 17, edits applied) for low wants
  N->>E: criticalData, editLayers, chunkSummaries Resources
  E->>E: Units under a 2 ms FrameBudget: content, colliders (simulate only), drops
  Note over R: Idle slots flush and evict after 120 s
```

- **Client.** `@toyart/world` computes rings (`ChunkStreamer`, `RingCenter` with 16 m hysteresis)
  and the `FrameBudget`; `@toyart/net` sends requests and keeps the `criticalData` (with an LRU),
  `chunkSummaries` and `editLayers` stores, applying ops strictly in seq order; the engine's
  `engine.openWorldStreaming` System builds each Chunk's runtime Entities (`streamedChunk`) in
  units, `engine.openWorldHold` holds owned bodies at the border of a Chunk without colliders, and
  `engine.recenter` (first in `preTick`) snaps the Floating Origin to a 1024 m tile when the focus
  is 1 km away ([ADR 0088](../adr/0088-recenters-snap-to-a-1024-m-tile.md)); physics shifts in
  the same Tick, render in the next Frame, World Positions never change.
- **Edits.** `EditKitPiece` and `EditTerrain` are built-in Game Actions; the Room checks
  permission and the per-Account quota, turns brushes into per-Chunk `terrain` delta ops, sends
  them to the Chunk's subscribers in the same Tick, compacts every 256 ops and answers resyncs from
  the client's last seq ([ADR 0089](../adr/0089-terrain-and-kit-piece-ops-compaction-and-resync.md)).
- **Versions.** Open Worlds pin the Generator Versions of their first generation; upgrades are
  explicit and per Chunk ([ADR 0090](../adr/0090-open-worlds-pin-generator-versions.md)).
- **Bandwidth.** Snapshots get relevance tiers by Chunk distance and a 16 KB/s token bucket per
  member, nearest first; Chunk replies share it
  ([ADR 0091](../adr/0091-snapshot-send-budget-and-relevance-tiers.md)).

Guide: [open-worlds.md](../open-worlds.md).

## 8. Dev-time topology

One command starts everything. The server listens on one port and forwards every request no
endpoint handles to the Vite dev server through the Dev Proxy, so the browser sees a single origin
([ADR 0058](../adr/0058-hand-written-dev-proxy-that-starts-vite.md)).

```mermaid
flowchart LR
  Browser["Browser tabs<br/>http://localhost:5080"] --> Kestrel["DevHost<br/>deno task dev (tools/dev/dev.ts)"]
  Kestrel -- "/healthz, /readyz, /api/*,<br/>/ws (realtime, Rooms)" --> Handlers["ToyArtEngine.Server<br/>endpoints"]
  Kestrel -- "everything else: Dev Proxy,<br/>HTTP + HMR WebSocket" --> Vite["Vite dev server<br/>http://localhost:5173"]
  Kestrel -. "starts when 5173<br/>does not answer" .-> Vite
  Vite --> Src["client source +<br/>@toyart/* packages"]
  Handlers --> DB[("toyart-dev.db +<br/>toyart-dev-data/")]
  Handlers -- "Files Mode writes" --> Content["apps/sandbox/content/"]
  Content -. "toyart:content-changed" .-> Vite
```

- **Engine repo:** `server/hosts/ToyArtEngine.DevHost` serves `apps/sandbox` on port 5080 and
  proxies Vite on port 5173; `@toyart/*` resolve to `packages/` through the Deno workspace.
  `deno task dev` runs the DevHost (through `tools/dev/dev.ts` since M09), which starts Vite
  (`deno task dev:vite`) itself when nothing answers on 5173; `deno task dev:vite` alone still runs
  Vite without a server (and without `/ws`: the Game runs offline).
  `deno task dev --clients N` (1 to 8) waits for `/readyz` and opens N tabs at
  `http://localhost:5080/?level=platformerCourse#tab-guest`; each tab signs in as its own guest
  and quick joins the platformer course, so all of them share one Room (DEV-22). The demo
  (`deno task dev:demo`, port 5174) stays Vite-only. The DevHost imports the same
  `ToyArtEngine.Client` targets a Game uses, with Client Sync off and its client folder set to
  `apps/sandbox`, so the engine repo never packs to build or run (DIST-10,
  [ADR 0062](../adr/0062-games-build-and-publish-through-the-client-targets.md)).
- **Game repo:** `dotnet run --project Server` (or `deno task dev` in `client/`) starts the Game
  server on port 5000, which starts Vite in `client/` on 5173 and proxies it, exactly like the
  DevHost. `@toyart/*` resolve to `client/.toyart/engine/` through the Managed Imports of
  `client/deno.json`; Client Sync refreshes both on `dotnet build` when the Engine Stamp differs
  from the package version. Before that, the build checks that Deno is installed and new enough
  (TAE9701/TAE9702, DEV-21).
- Ports are configuration (`Urls`, `ToyArt:Dev:ViteUrl`). The Dev Proxy, the Vite child process,
  the ephemeral signing key and the implicit editor permission exist only in Development.
- Production: `deno task build` emits static files that the Release build embeds in the Native AOT
  server, which serves them directly (no proxy), immutable under `assets/`. One binary per platform
  (`win-x64`, `linux-x64`, `linux-arm64`) plus the `e_sqlite3` library beside it.
- **Docker (M17):** every Game has a multi-stage `Dockerfile` from the base template
  ([ADR 0114](../adr/0114-a-docker-image-per-game-from-the-base-template.md)): an SDK stage with
  Deno and clang publishes the Native AOT binary, and a chiseled `runtime-deps` stage runs it as
  the non-root user `app` on port 8080, with the database, uploads and Backups in the volume
  `/data`. CI builds the base template's image on every pull request (`template-docker`, at most
  100,000,000 bytes, data kept across a container replacement).
- **Deployment (M17):** behind a reverse proxy the server applies `X-Forwarded-For` and
  `X-Forwarded-Proto` only from loopback plus `ToyArt:Hosting:KnownProxies`/`KnownNetworks`;
  HTTPS without a proxy is Kestrel endpoint configuration with a PEM or PFX certificate. An address
  that binds all interfaces makes the server log its `LAN URL`s. Guides for a single binary, Docker,
  a LAN, Backups and operations are in [docs/deploy/](../deploy/README.md).
- **Admin surface (M17):** `/api/admin/*` needs the `admin` role or an Admin API Key, can be
  limited to an Admin Port on loopback, and covers status, Prometheus metrics, Rooms, kicks, Server
  Notices, Backups, Project Archive export and import, and the Audit Log, which records every admin
  action and content change ([ADR 0112](../adr/0112-admin-surface-roles-keys-a-local-port-and-an-audit-log.md),
  [0113](../adr/0113-backups-are-database-snapshots-plus-shared-blob-copies.md),
  [0115](../adr/0115-project-archives-move-content-between-servers.md)).
- **Budgets and the Soak (M18):** the Budget File `tools/perf/budgets.json` holds every PERF
  number, the bundle baselines and the benchmark Calibrated Ratios; `perf:check` (in `ci:static`)
  and `bench:check` (CI job `bench`, with `server/bench/` console benchmarks) fail on a regression of
  more than 10 % ([ADR 0117](../adr/0117-performance-budgets-in-one-file-checked-by-ci.md)).
  `deno task soak` (`tools/soak/`) starts a DevHost, or targets a running server with an Admin API
  Key, and joins protocol-level Soak Bots to one Open World Room; it samples the admin Room detail
  and status every 10 s. CI runs it for 2 minutes
  ([ADR 0122](../adr/0122-soak-bots-are-protocol-clients.md)).
- **Releases (M17):** pushing a tag `vX.Y.Z[-pre]` runs `.github/workflows/release.yml`: build,
  test and pack the five lockstep packages at that version, smoke-test a generated Game against
  them, publish to the Staging Feed (GitHub Packages), smoke-test again from the feed, then push
  stable versions to nuget.org and create the GitHub release with the `CHANGELOG.md` section
  ([ADR 0110](../adr/0110-tag-triggered-releases-with-a-staging-feed.md)). Breaking changes need an
  Upgrade Page in [docs/upgrading/](../upgrading/README.md). Client and server must run the same
  Engine Version: the handshake refuses another one with TAE8978
  ([ADR 0111](../adr/0111-the-handshake-requires-the-same-engine-version.md)).

## 9. Engine repository layout

```text
ToyArtEngine/
  deno.json                  Deno workspace + import map
  ToyArtEngine.slnx          .NET solution
  packages/<name>/           @toyart/<name>: deno.json, mod.ts, README.md, src/
  apps/sandbox/              Vite app for trying the engine; baselines/ holds the QA-04 Visual Baselines
  apps/demo/                 the demo game (public API only)
  apps/examples/             one small Example per Gameplay Kit feature, each with a headless test
  apps/*/toyart.project.ts   each app's Project Definition
  apps/*/content/            each app's Content Folder: source/ (+ sidecars), imported/, levels/,
                             prefabs/, anim/, schemas/ (generated), assets.manifest.json (generated)
  protocol/                  schema.ts (engine schema), dsl.ts (re-exports @toyart/protocol), codegen.ts
  schemas/                   generated JSON Schemas, engine-catalog.json, fixtures/ (test vectors)
  tools/                     JSON Schema and catalog generators, asset importer and toy generator
                             (tools/assets/), visual regression comparator (tools/visual/), Client Sync,
                             doctor and import-map codegen (tools/toolchain/), the generated-Game smoke
                             test (tools/template/), the AOT server smoke test (tools/server/)
  server/src/                ToyArtEngine.Server, .Protocol, .Client (engine source, import-map.json,
                             Client Sync and build targets), .Testing (RoomFixture for Game tests)
  server/hosts/              ToyArtEngine.DevHost (PublishAot)
  server/tests/              ToyArtEngine.Server.Tests (xUnit v3)
  templates/                 ToyArtEngine.Templates (dotnet new toyart-game and the Starter Templates
                             toyart-sidescroller, toyart-topdown, toyart-openworld)
  docs/                      vision, architecture, art-style, features, roadmap, adr
```

## 10. A Game project (from `dotnet new toyart-game`)

The layout is fixed by the [M07 runtime API contract](m07-runtime-api.md) §6.2. Files marked
_(later)_ arrive with the milestones named.

```text
MyGame/
  MyGame.slnx                the Server project and Server.Tests
  global.json                .NET SDK 11.0.100, rollForward latestFeature
  nuget.config               only with --engine-source <folder> (a local package feed)
  .gitignore                 bin/, obj/, client/.toyart/, client/dist/, client/node_modules/, databases
  AGENTS.md, CLAUDE.md       instructions for AI agents working on the Game (CLAUDE.md = "@AGENTS.md")
  README.md                  doctor, run, publish, layout, upgrading the engine
  protocol/                  schema.ts (the Game protocol, M10) and protocol.lock.json
  Server/
    MyGame.Server.csproj     references ToyArtEngine.Server + ToyArtEngine.Client (NuGet), PublishAot
    Program.cs               AddToyArtEngine().UseEmbeddedClient(...), MapToyArtEngine()
    appsettings.json         URL (http://localhost:5000), Project id, storage paths
    appsettings.Development.json  Content Folder ../client/content, Vite command for the Dev Proxy
    Properties/launchSettings.json  Development profile
    Generators/              (later, M12) Critical Generators (C#)
    Rules/                   Rule Handlers for Game Actions (C#, M10)
    Generated/GameProtocol.g.cs  generated from protocol/schema.ts (M10)
  Server.Tests/              xUnit v3 tests of the Rule Handlers with RoomFixture from
                             ToyArtEngine.Testing (M16, QA-16)
  client/
    deno.json                tasks (dev, dev:vite, build, check, doctor) + imports: the Managed
                             Imports ("@toyart/*" -> ./.toyart/engine/..., engine npm pins) and the
                             Game's own entries
    index.html, main.ts      createGame({ container: "#game", project })
    toyart.project.ts        defineProject: Content Folder, Plugins, start Level, String Tables
    vite.config.ts           plugins: toyartVite() from @toyart/engine/vite
    src/                     the starter Plugin (player, HUD, pause Screen) and its headless tests
    src/generated/           game_protocol.g.ts, generated from ../protocol/schema.ts (M10)
    content/                 the Project: Levels, strings/, imported/ + assets.manifest.json (committed)
    tools/doctor.ts          `deno task doctor` (runs before the first dotnet build)
    .toyart/engine/          Client Sync output (gitignored, replaced when the version changes)
    .toyart/engine.stamp     the Engine Stamp
    dist/                    `deno task build` output, embedded by a Release build (gitignored)
```

In Development the server's Project and Asset storage read and write `client/content/` directly, so
editor saves land in git (SRV-31). In Production the shipped content is the read-only base and edits
made through a shipped editor are stored in SQLite as newer revisions. Games do not run the asset
import tools yet (M08 contract §23): the template ships its content already imported, and textures
and meshes uploaded through the editor load through the server's uploads manifest.

`dotnet build` of `Server/` runs the `ToyArtEngine.Client` targets: the Deno prerequisite check, then
Client Sync (only when the Engine Stamp differs). `dotnet publish` also runs `deno task build` in
`client/` and embeds `client/dist/` in the Native AOT binary (DIST-09,
[ADR 0062](../adr/0062-games-build-and-publish-through-the-client-targets.md)). Upgrading the engine
means changing the engine package version in `Server/MyGame.Server.csproj` and building once.
The five NuGet packages (`ToyArtEngine.Server`, `.Protocol`, `.Client`, `.Templates` and, since
M16, `.Testing`) share one version ([ADR 0107](../adr/0107-game-test-kit-in-a-fifth-lockstep-package.md)).

```mermaid
flowchart LR
  NuGet["NuGet packages<br/>lockstep version"] --> ServerProj["Server/ csproj"]
  ServerProj -- "dotnet build:<br/>Deno check, Client Sync<br/>(Engine Stamp differs)" --> Synced["client/.toyart/engine/<br/>+ Managed Imports"]
  Synced --> ClientProj["client/ deno.json<br/>import map @toyart/*"]
  ServerProj -- "Development: starts + proxies Vite" --> ClientProj
  ClientProj -- "dotnet publish:<br/>deno task build" --> Dist["client/dist/ embedded<br/>in the AOT binary"]
```

## Open questions

- Exact default Streaming Ring radii and interpolation delay are starting values (see ADRs 0016 and 0020)
  and will be tuned with real content.
