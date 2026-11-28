# Architecture overview

How ToyArtEngine fits together. Terms are defined in [CONTEXT.md](../../CONTEXT.md); the reasons behind
each choice are in [docs/adr/](../adr/README.md). This page describes the target architecture. The
binding API contract for the runtime that M01 builds (ECS, scheduler, loop, events, style, input,
animation, render, `createGame`, automation, errors) is [m01-runtime-api.md](m01-runtime-api.md); M02
(physics, Character Controllers, camera rigs, input feel, Level requests, replay) adds
[m02-runtime-api.md](m02-runtime-api.md), and M03 (Style Vector, blends, toy materials, outlines, post
pipeline, Quality Presets, Paper Cutouts, particles, feel, visual regression) adds
[m03-runtime-api.md](m03-runtime-api.md); the later contract wins where they disagree.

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
  render["render<br/>three.js WebGPU, cameras, toy material,<br/>outlines, post FX, cutouts, particles"]
  physics["physics<br/>Rapier, colliders,<br/>character controller, axis locks"]
  input["input<br/>actions, axes, contexts,<br/>rebinding, glyphs"]
  audio["audio<br/>mixer, spatial, music, MIDI synth"]
  animation["animation<br/>tweens, feel (squash, lean, idle),<br/>skeletal playback"]
  assets["assets<br/>registry, loaders, hot reload"]
  style["style<br/>Style Presets, Style Vector,<br/>blends, layers, zones"]
  procgen["procgen<br/>Generator contract, cosmetic meshes,<br/>SFX synth, music sequencer"]
  world["world<br/>levels, chunks, streaming,<br/>floating origin, prefabs, serialization"]
  net["net<br/>WebSocket client, replication,<br/>prediction, generated protocol"]
  ui["ui<br/>Overlay, slots, bindings,<br/>optional Preact binding"]
  editor["editor<br/>Preact + signals<br/>lazily loaded"]
  engine["engine<br/>createGame, public API re-exports"]

  render --> core
  physics --> core
  input --> core
  audio --> core
  animation --> core
  assets --> core
  ui --> core
  render --> style
  render --> procgen
  audio --> style
  animation --> style
  style --> core
  procgen --> core
  procgen -. "M11" .-> assets
  world --> render
  world --> physics
  world --> assets
  world --> procgen
  net --> world
  editor --> world
  editor --> net
  editor --> ui
  editor --> input
  editor --> style
  engine --> style
  engine --> world
  engine --> net
  engine --> ui
  engine --> input
  engine --> physics
  engine --> render
  engine --> animation
  engine --> procgen
  engine -. "dynamic import on F1" .-> editor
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
- Since M03 `procgen` imports only `core` (worker-safe; the Generator contract PROC-01), and `render`
  may import `procgen` (Paper Cutout outlines, felt tuft scatter); `procgen --> assets` is a future edge
  (M11) ([ADR 0038](../adr/0038-generators-and-procedural-detail.md)). `animation` reads style but
  never render; render reads `feelPose` by Component name.
- `net/src/generated/protocol.g.ts` is generated by `protocol/codegen.ts`; never edit it by hand.
- Game code imports only from `@toyart/engine` (and optionally `@toyart/ui/preact`).

## 3. Server modules

`ToyArtEngine.Server` is one ASP.NET Core library organized by feature folder. A Game's `Server/` project
adds its own Critical Generators and Rule Handlers through registration calls.

```mermaid
flowchart TB
  subgraph Lib["ToyArtEngine.Server"]
    Hosting["Hosting<br/>Kestrel, static files,<br/>dev proxy to Vite, config"]
    Auth["Auth and Accounts<br/>guest, username/password,<br/>tokens, IAuthProvider"]
    Realtime["Realtime<br/>WebSocket connections,<br/>20 Hz tick loop"]
    Rooms["Rooms<br/>Level instances, player limits"]
    Worlds["Game Worlds<br/>chunks, ownership,<br/>interest management"]
    Gen["Generation<br/>Critical Generator registry,<br/>Critical Data cache"]
    Rules["Rules<br/>Game Action dispatch<br/>to Rule Handlers"]
    AssetsApi["Projects and Assets<br/>HTTP API, editor saves"]
    Storage["Storage<br/>SQLite repositories,<br/>SQL migrations"]
  end
  Protocol["ToyArtEngine.Protocol<br/>generated message types"]

  Hosting --> Auth
  Hosting --> Realtime
  Hosting --> AssetsApi
  Realtime --> Rooms
  Realtime --> Worlds
  Rooms --> Worlds
  Worlds --> Gen
  Worlds --> Rules
  Worlds --> Storage
  Gen --> Storage
  Auth --> Storage
  AssetsApi --> Storage
  Realtime --> Protocol
```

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
  Style --> Anim["animation<br/>tweens, feel to Feel Pose"]
  Anim --> Render["render<br/>sync Object3Ds, draw"]
  Sync --> NetOut["net: send updates<br/>for owned Entities"]
  Sync --> UI["ui bindings<br/>update Overlay DOM"]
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
| ui           | postRender        | —                |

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

## 5. Network replication

```mermaid
sequenceDiagram
  participant A as Client A (owns Player A)
  participant S as Server (20 Hz tick)
  participant B as Client B
  A->>A: Predict Player A movement locally
  A->>S: Owned entity update (transform, velocity)
  S->>S: Sanity-check (speed, bounds, rate)
  alt accepted
    S->>B: Snapshot (entities in nearby Chunks)
    B->>B: Interpolate Player A (~100 ms behind)
  else rejected
    S->>A: Correction (authoritative state)
    A->>A: Reconcile
  end
  B->>S: Game Action "craft item"
  S->>S: Rule Handler validates and executes
  S->>B: Result + state changes
```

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

- Every replicated Entity has exactly one Owner; only the server performs Ownership Transfers.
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

## 8. Dev-time topology

One command starts everything. The server listens on one port and reverse-proxies everything that is not
an API or WebSocket route to the Vite dev server, so the browser sees a single origin.

```mermaid
flowchart LR
  Browser["Browser<br/>http://localhost:5000"] --> Kestrel["Server / DevHost<br/>dotnet run"]
  Kestrel -- "/api/*, /ws" --> Handlers["ToyArtEngine.Server<br/>endpoints"]
  Kestrel -- "everything else<br/>proxy, incl. HMR" --> Vite["Vite dev server<br/>run through Deno"]
  Vite --> Src["client source +<br/>@toyart/* packages"]
  Handlers --> DB[("dev SQLite file")]
```

- **Engine repo:** `server/hosts/ToyArtEngine.DevHost` serves `apps/sandbox`; `@toyart/*` resolve to
  `packages/` through the Deno workspace.
- **Game repo:** `Server/` serves `client/`; `@toyart/*` resolve to `client/.toyart/engine/` (Client Sync).
- `deno task dev` and `dotnet run` are equivalent entry points; either starts the other process.
  Port numbers are set in configuration; `5000` above is illustrative.
- Production: `deno task build` emits static files; the Native AOT server serves them directly
  (no proxy). One binary per platform (`win-x64`, `linux-x64`, `linux-arm64`) plus a Dockerfile.

## 9. Engine repository layout

```text
ToyArtEngine/
  deno.json                  Deno workspace + import map
  ToyArtEngine.slnx          .NET solution
  packages/<name>/           @toyart/<name>: deno.json, mod.ts, README.md, src/
  apps/sandbox/              Vite app for trying the engine; baselines/ holds the QA-04 Visual Baselines
  apps/demo/                 the demo game (public API only)
  protocol/                  schema.ts (DSL), codegen.ts
  tools/                     style schema codegen, visual regression comparator (tools/visual/), lint and doc checks
  server/src/                ToyArtEngine.Server, .Protocol, .Client (packaging only)
  server/hosts/              ToyArtEngine.DevHost (PublishAot)
  server/tests/              ToyArtEngine.Server.Tests (xUnit v3)
  templates/                 ToyArtEngine.Templates (dotnet new toyart-game)
  docs/                      vision, architecture, art-style, features, roadmap, adr
```

## 10. A Game project (from `dotnet new toyart-game`)

```text
MyGame/
  MyGame.slnx
  Server/
    MyGame.Server.csproj     references ToyArtEngine.Server + ToyArtEngine.Client (NuGet)
    Program.cs               builds the host, registers generators and rule handlers
    Generators/              Critical Generators (C#)
    Rules/                   Rule Handlers for Game Actions (C#)
    appsettings.json         ports, player limits, database path
  client/
    deno.json                tasks + import map: "@toyart/*" -> ./.toyart/engine/*
    index.html
    vite.config.ts
    src/main.ts              createGame({ ... })
    src/behaviors/           custom Components and Systems (TS)
    .toyart/engine/          Client Sync output (gitignored, rewritten on dotnet build)
  content/                   the Project: imported meshes, textures, audio; Levels, Prefabs, Recipes (JSON)
```

In Development the server's Project and Asset storage read and write `content/` directly, so editor saves
land in git (SRV-31). In Production the shipped `content/` is the read-only base and edits made through a
shipped editor are stored in SQLite as newer revisions.

```mermaid
flowchart LR
  NuGet["NuGet packages<br/>lockstep version"] --> ServerProj["Server/ csproj"]
  ServerProj -- "dotnet restore/build<br/>Client Sync" --> Synced["client/.toyart/engine/"]
  Synced --> ClientProj["client/ deno.json<br/>import map @toyart/*"]
  ServerProj -- "serves + proxies" --> ClientProj
```

## Open questions

- Exact default Streaming Ring radii and interpolation delay are starting values (see ADRs 0016 and 0020)
  and will be tuned with real content.
