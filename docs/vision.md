# Vision

ToyArtEngine is a web game engine for games with a handcrafted **toy art** look: soft lighting, chunky
rounded shapes, felt/wood/paper/plastic materials, bouncy animation and playful sound. Games run in the
browser (three.js on WebGPU with a WebGL2 fallback) and are always backed by a C# server that owns world
state, persistence, accounts and asset storage.

Terms in **bold** are defined in [CONTEXT.md](../CONTEXT.md). Decisions are recorded in [docs/adr/](adr/).

## Who it is for

| User                         | What they need from ToyArtEngine                                                                                                                                                  |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Game Developers** (humans) | Make a charming 3D or 2.5D game quickly: code-first TS gameplay, an in-game editor, procedural content, multiplayer without writing netcode.                                      |
| **AI agents**                | Read, extend and debug games and the engine itself without guessing: explicit names, plain data, small files, one obvious way to do things, docs with concrete numbers and paths. |
| **Engine Developers**        | Work on a small, readable codebase with fast feedback (`deno task dev`, `deno test`, `dotnet test`).                                                                              |
| **Players**                  | Desktop browsers first (Chromium, Firefox, Safari), mobile browsers second. Keyboard+mouse, gamepad, touch.                                                                       |

## Goals

1. **Toy art out of the box.** One style system with two shipped **Style Presets** ("Diorama" for
   top-down toy worlds, "Storybook" for side-scrolling platformers) that games can mix and tweak.
2. **3D and 2.5D on one engine.** Full 3D, top-down/three-quarter adventures and side-scrolling
   platformers share the same ECS, physics (Rapier with axis locks) and renderer.
3. **Levels and Open Worlds on one code path.** A **Level** is a single **Chunk** with no streaming; an
   **Open World** streams many Chunks by distance. Both use the same **Floating Origin** code (Levels just
   never recenter).
4. **Procedural everything, imports welcome.** Procedural meshes, **Kit Pieces**, textures, SFX and music,
   plus import of glTF/GLB, PNG/JPG/WebP/KTX2, OGG/MP3/WAV and MIDI.
5. **Multiplayer is the default, not a retrofit.** **Distributed Authority**: the server owns state and
   validates; clients simulate what they own. **Rooms** (default 8 players) and shared Open Worlds
   (default 64 players), both configurable.
6. **Edit inside the running game.** Press F1 to enter **Edit Mode**, change the Game World, undo/redo, save
   to the server, press F1 again to keep playing.
7. **An API that humans and AI agents can both hold in their heads.** `createGame({...})`,
   `world.spawn({ transform, mesh, rigidBody })`, systems as plain functions.

## Non-goals (v1)

- Pixel-art sprite pipelines, FBX/OBJ import, or a realistic/PBR-first look.
- Native (non-browser) client builds or console targets.
- A fully server-authoritative simulation (may come later if a game needs it).
- Sharding/clustering a Game World across processes (seams are kept clean, but v1 is single-process).
- Static export without a server (a later roadmap item).
- Publishing engine packages to npm or JSR. Distribution is NuGet only.
- A visual scripting language. Behaviors are TS code registered by name.

## Guiding principles

1. **Readability over cleverness.** Clear names, short files, doc comments on public APIs, no magic.
   If a reader (human or agent) has to guess, the code or doc is wrong.
2. **Data first.** **Components** are plain serializable objects; **Systems** are functions. three.js
   objects are derived render state. The editor, saves, networking and AI all touch the same data.
3. **One code path.** Levels and Open Worlds, single-player and multiplayer, dev and production all run
   the same engine and server code. Special cases are configuration, not forks.
4. **Critical on the server, cosmetic on the client.** Anything that affects gameplay (terrain collision,
   layouts, spawns, loot) is generated deterministically in C# on the server. Anything purely visual or
   audible (grass, decor, particles, music variation) is generated in TS on the client.
5. **HTML/CSS for all UI.** Game UI and editor UI are DOM overlays, never drawn into the canvas.
6. **Schema-first boundaries.** The wire protocol is defined once (`protocol/schema.ts`) and generated
   for both TS and C#.
7. **Small, boring dependencies.** Prefer a thin in-house layer over a large framework when the layer is
   short and the framework would dominate the API (ECS, SQLite repositories, UI layer).
8. **Game feel is a feature.** Coyote time, jump buffering, squash and stretch, toy-like SFX are
   first-class, tunable knobs, not afterthoughts.
