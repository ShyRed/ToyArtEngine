# Critical Generators and Level Recipes

Gameplay that must match on every client (terrain you walk on, room layouts, where trees, rocks,
chests and spawn points stand) comes from **Critical Generators**: deterministic C# code on the Game
server. Their output, **Critical Data**, is sent to every client of a Room, which only decodes and
dresses it. Visual variation (grass, flowers, mesh details) stays with the **Cosmetic Generators**
in TypeScript ([ADR 0017](adr/0017-critical-server-cosmetic-client-generation.md)).

This guide covers writing a Critical Generator, the determinism rules and Golden Hashes, naming a
**Level Recipe** in a Level and editing it live. The binding contract is
[m12-runtime-api.md](architecture/m12-runtime-api.md); the decisions are ADRs
[0082](adr/0082-critical-generators-use-integer-math-and-golden-hashes.md),
[0083](adr/0083-critical-data-is-tagged-millimetre-payloads-cached-per-chunk-step.md),
[0084](adr/0084-level-critical-recipe-and-live-regeneration-through-the-room.md) and
[0085](adr/0085-clients-dress-critical-data-with-runtime-entities.md).

## How it fits together

1. A Level names a Level Recipe in `settings.recipe` (`{ name, seed, overrides }`, Level format 4).
2. When a Room opens the Level, the server resolves the Recipe's critical steps, serves each from
   the SQLite cache (`critical_data`) or runs its Generator on a background worker, and sends
   `CriticalData` (one message per Chunk and revision) to every member after `RoomJoined`. On a
   failure members get `CriticalUnavailable` with the TAE code.
3. The client decodes it into the `criticalData` Resource. The engine's `engine.criticalContent`
   System builds runtime Entities (no `uid`, never saved): the Level Recipe Entity whose cosmetic
   steps run with the Critical Data as input, a heightfield collider for the terrain, a collider per
   Gameplay Object **Proxy**, wall boxes and Kit Grids for a layout. Collision never comes from a
   dressed mesh.
4. Player Characters are held in place until those colliders exist (at most 10 s, then TAE9022).
   Offline (no Room) a Level with critical steps logs TAE9021 and dresses nothing that needs
   Critical Data.

## Built-in Critical Generators

| Generator      | Output (tag)          | What it makes                                                                                      |
| -------------- | --------------------- | -------------------------------------------------------------------------------------------------- |
| `terrain@1`    | `TerrainData` (200)   | 65 × 65 heights per 64 m Chunk plus materials (`grass`, `soil`, `sand`, `rock`), seamless noise    |
| `layout@1`     | `LayoutData` (201)    | rooms and corridors on a grid (cells `floor`, `corridor`, `wall`, `door`), floor and wall Kit Sets |
| `placements@1` | `PlacementData` (202) | Gameplay Objects (spawn points, trees, rocks, chests, resources) with Proxies and loot table ids   |
| `walkable@1`   | `WalkableData` (203)  | Walkable Data: a grid per Chunk (0.5 m cells) marking where NPCs may walk, for pathfinding (M16)   |

`GET /api/critical-generators` (Project viewers) lists every registered Generator with its params;
`schemas/critical-generators.json` holds the same for the built-ins.

### walkable@1

`walkable@1` turns the earlier steps of a Level Recipe into Walkable Data for NPC pathfinding
(PROC-23, ADR 0105). Add it as the last critical step:

```json
{
  "id": "walkable",
  "side": "critical",
  "generator": "walkable",
  "generatorVersion": 1,
  "params": { "cellSizeMm": 500, "maxSlopeDeg": 40, "agentRadiusMm": 300, "clearanceMm": 1800 }
}
```

- The grid covers the whole 64 m Chunk with `ceil(64000 / cellSizeMm)` cells per side (128 at
  500 mm), row-major from the Chunk's −x, −z corner. A cell is 1 (walkable) or 0; values 2–255 are
  reserved for costs.
- A cell is walkable when every earlier output allows it: the `layout` cell under its centre is
  walkable, no slope to a neighbouring cell on the `terrain` exceeds `maxSlopeDeg`, and no
  blocking Proxy of `placements` (grown by `agentRadiusMm`) reaches into the `clearanceMm` band
  above the ground. It finds those outputs by their data type, whatever their step ids are; with
  none, every cell is walkable.
- Integer math only, guarded by Golden Hashes like the other built-ins.
- On the server, `ICriticalWorld.TryGetWalkable(x, z, out walkable)` answers for a position. On
  the client, `game.critical.walkable(chunk)` returns the decoded grid and the Gameplay Kit adds it
  to the `navMap` Resource, where `findPath` and NPCs with `steer: "pathTo"` use it (see
  [gameplay-kit.md](gameplay-kit.md#walkable-data-and-pathfinding)).
- In an Open World the grid is generated once per Chunk; later terrain edits do not change it.

## A Level Recipe

A Level Recipe is a step Recipe in the Project's `content/recipes/` whose critical steps name
Critical Generators. Steps run in order; later steps read earlier ones by step id:

```json
{
  "type": "recipe",
  "formatVersion": 1,
  "id": "recipe.yard-sample",
  "name": "yard.sample",
  "steps": [
    {
      "id": "maze",
      "side": "critical",
      "generator": "layout",
      "generatorVersion": 1,
      "params": { "columns": 16, "rows": 16, "roomCount": 5, "wallKit": "kit.hedge" },
      "...": "..."
    },
    {
      "id": "terrain",
      "side": "critical",
      "generator": "terrain",
      "generatorVersion": 1,
      "params": { "amplitude": 3, "featureSize": 40, "flatten": "maze" },
      "...": "..."
    },
    {
      "id": "objects",
      "side": "critical",
      "generator": "placements",
      "generatorVersion": 1,
      "params": { "ground": "terrain", "layout": "maze", "spawns": 4, "objects": ["..."] }
    },
    { "id": "ground", "side": "cosmetic", "generator": "terrainDressing", "generatorVersion": 1 },
    {
      "id": "grass",
      "side": "cosmetic",
      "generator": "decorScatter",
      "generatorVersion": 1,
      "params": { "onLayout": "avoid" },
      "place": ["grass.tuft", "flower.daisy"]
    }
  ]
}
```

The sandbox's `apps/sandbox/content/recipes/yard.sample.recipe.json` (Level `level.critical-yard`)
and the template's `yard.dungeon` (Level `level.yard`) are complete examples. The Level names it:

```json
"settings": { "recipe": { "name": "yard.sample", "seed": 7, "overrides": { "terrain.amplitude": 5 } } }
```

- `seed` is the world seed (uint32); each step's seed derives from it, the Chunk and the step id.
- `overrides` keys are `"<stepId>.<param>"`. Overrides of cosmetic steps are checked against the
  Generator's params on the client (TAE7919 warns and ignores a bad key); overrides of critical
  steps are checked by the server (TAE8944). An unknown Recipe name is TAE7918.
- A Level without `settings.recipe` behaves exactly as before: no request, no hold.
- Number params of critical steps may be `[min, max]` ranges; the server samples them from the
  step seed.

Run a Level with critical steps through the Game server (`deno task dev`, or `dotnet run` in a
Game). `game.critical` reads the result: `current()`, `heightAt(x, z)`, `spawnPoints()`,
`whenReady()` and `stats()`; automation has the same under `__toyart.critical`, plus
`colliders()`.

## Writing a Critical Generator

Implement `ICriticalGenerator` (namespace `ToyArtEngine.Server.Generation.Critical`) and register
it after `AddToyArtEngine`:

```csharp
public sealed class OreVeinsGenerator : ICriticalGenerator
{
    public string Name => "oreVeins";
    public int Version => 1;
    public string Doc => "Ore resource nodes along seeded veins.";
    public int DataTag => GameProtocol.OreVeinsDataDescriptor.Tag;
    public IReadOnlyList<CriticalParamSpec> Params { get; } =
    [
        new("veins", CriticalParamKind.Integer, "Number of veins.", JsonValueText.Of(3), Min: 1, Max: 12),
        new("width", CriticalParamKind.Number, "Vein width.", JsonValueText.Of(2), Min: 0.5, Max: 8, Unit: "m"),
    ];

    public CriticalPayload Generate(CriticalGenerationContext context)
    {
        var random = new SeededRandom(context.Seed);
        long widthMm = context.Params.Scaled("width", 1000);
        // ... integer math only ...
        return CriticalPayload.From(new OreVeinsData { /* ... */ });
    }
}

builder.Services.AddToyArtEngine(/* ... */);
builder.Services.AddCriticalGenerator<OreVeinsGenerator>();
```

A Game declares its payload in `protocol/schema.ts` with `criticalData(tag, name, doc, fields)`
(tags 10000 and up, see [game-protocol.md](game-protocol.md)); codegen emits the C# record, the
TypeScript decoder and the descriptor both sides register. On the client a Game payload arrives as
an output of kind `game` with its decoded data.

## Determinism rules

A Critical Generator must give byte-identical output for the same name, version, seed, Chunk,
params and earlier outputs on win-x64, linux-x64 and linux-arm64, inline or on a worker
([ADR 0082](adr/0082-critical-generators-use-integer-math-and-golden-hashes.md)):

- Integer arithmetic only, plus `Fixed16` (Q16.16), `IntNoise`, `IntGeometry`,
  `SeededRandom.NextUInt32`/`Int` and `SeedHierarchy`. Read Number params through
  `Params.Scaled(name, scale)`, never as `double`.
- Never: `Math`/`MathF` trigonometry, `Exp`, `Log`, `Pow`, `float`/`Half`, `System.Random`, clocks,
  `Environment`, the current culture, `Guid.NewGuid`, `Parallel`/`Task.Run`, or output that depends on
  `Dictionary`/`HashSet` iteration order.
- Positions are millimetres, yaw millidegrees, heights millimetres.
- Noise that must be seamless across Chunks derives from `context.WorldSeed` and world-space
  coordinates, never from the Chunk seed.

`DeterminismRulesTests` scans the built-in Generators for banned APIs, and
`tools/toolchain/critical_boundary_test.ts` checks that `packages/` contains no Critical Generator
logic: clients never run a critical step.

## Golden Hashes

Every built-in Generator version has recorded SHA-256 hashes of its output for several seeds,
Chunks and params (`server/tests/ToyArtEngine.Server.Tests/Generation/Golden/critical-golden.json`).
`CriticalGoldenTests` runs in every `dotnet test` on all three CI platforms. Changed output for an
existing version fails CI with "bump its Generator Version". After a bump, run the tests with
`TOYART_UPDATE_GOLDEN=1`: new versions get entries, removed versions lose theirs, existing hashes
are never rewritten. A Game can use `CriticalGoldenSet` (`Load`, `Verify`, `Update`) in its own
tests the same way.

## Cache and hosting

Results are cached per (Game World, Chunk, Recipe, step) in the `critical_data` table; a hit needs
the same Generator, version, seed and input hash. On start the server deletes rows whose
(Generator, version) pair is no longer registered. Options under `ToyArt:Generation`: `Workers` (default half
the cores, 1..4), `Cache`, `LiveDebounce` (300 ms), `StepTimeout` (10 s, TAE8947) and
`MaxPayloadBytes` (65536, TAE8945). Rule Handlers read the Room's Critical Data through
`context.Critical` (`TryGetHeight`, `Objects`, `TryGetLayoutCell`); code that generates ahead of
Players injects `ICriticalDataProvider`.

## Live editing

In the editor's Level settings, the **Generation** section picks the Level Recipe, its seed and
override rows ([editor.md](editor.md#generation)). Every change of the Recipe, the seed or a
critical override is a **Live Preview**: the editor calls `game.critical.preview(setting)`, the
Room regenerates 300 ms after the last change and sends the new revision to every member, usually
within a second. Only Project editors may preview (TAE8948). Cosmetic overrides apply at once on
the editing client only. Saving the Level ends the preview: the Room uses the saved setting from
then on.

## Open Worlds: pins and upgrades

In an Open World ([open-worlds.md](open-worlds.md)) the Level Recipe runs per Chunk, for every
Chunk a Player needs, through the same service, cache and Golden-Hashed Generators. Chunks are
generated on demand with priority `Now` for the simulate ring and `Ahead` otherwise.

- **Versions side by side.** The registry keys Generators by (name, version): register
  `terrain@1` and `terrain@2` together (a second registration of the same pair fails with
  TAE8942). The catalog (`schemas/critical-generators.json`, `GET /api/critical-generators`) lists
  every registered version; `Latest(name)` is what a Recipe step without a pin gets.
- **Generator pins** (ADR 0090). The first generation in an Open World Game World records the
  version of every critical step in `world_generator_pins`. Every later Chunk uses its own
  `chunk_generator_pins` row, else the world pin, else the Recipe's version (a step added to the
  Recipe later is pinned when first used). So bumping a Generator Version, or a Recipe naming the
  new version, never changes an existing Open World: old and new Chunks keep meeting without seams.
  A pinned version that is not registered any more fails the Chunk with TAE8955; never unregister a
  version a live world uses. Rooms on plain Levels do not pin.
- **Upgrades are explicit.** `POST /api/worlds/{worldId}/upgrade` (Project editors), the editor's
  World Map "Upgrade" button or `IOpenWorlds.UpgradeAsync(worldId, chunks)` moves the chosen
  Chunks (or every generated Chunk) to the Recipe's current versions: it writes their Chunk pins,
  regenerates them, increments their revision and pushes the new `CriticalData` to subscribers.
  Clients reapply the Chunk's Edit Layer, so terrain sculpting survives as deltas on the new
  heights. Failures are collected per Chunk (TAE8960).
- **Content pins.** A Room captures its Level and resolved Recipe revisions when it starts; Recipe
  edits reach a running Open World only through Live Preview or an upgrade, and new Rooms read the
  latest content.
- Upgrade a Chunk's neighbours with it: an upgraded Chunk next to a pinned one may show a seam
  when the new version's noise differs.

## Errors

| Code    | When                                                              |
| ------- | ----------------------------------------------------------------- |
| TAE7312 | `settings.recipe` is malformed                                    |
| TAE7917 | `terrainDressing` without a terrain output                        |
| TAE7918 | the Level Recipe or a Gameplay Object's visual Recipe is unknown  |
| TAE7919 | an override names no step or param                                |
| TAE8119 | a Critical Data payload does not decode                           |
| TAE8120 | a preview timed out, was refused or the Room was left             |
| TAE8942 | two Critical Generators with one name and version                 |
| TAE8943 | a payload type or tag without a registered formatter              |
| TAE8944 | the Level Recipe is missing or invalid for the server             |
| TAE8945 | a payload failed validation or is too large                       |
| TAE8946 | a Critical Generator threw                                        |
| TAE8947 | a step took longer than `StepTimeout`                             |
| TAE8948 | a preview without Project editor rights                           |
| TAE8949 | a preview for another Level than the Room's                       |
| TAE8955 | an Open World Chunk's pinned Generator Version is not registered  |
| TAE8960 | an Open World Chunk upgrade failed                                |
| TAE9021 | no Critical Data (offline, `CriticalUnavailable` or none in time) |
| TAE9022 | the ground hold timed out                                         |
| TAE9023 | `game.critical.preview` offline                                   |
| TAE9612 | the editor could not load the critical catalog                    |

Each code's cause and fix are in [errors.md](errors.md).
