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

`GET /api/critical-generators` (Project viewers) lists every registered Generator with its params;
`schemas/critical-generators.json` holds the same for the built-ins.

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
the same Generator, version, seed and input hash. On start the server deletes rows of Generator
versions that are no longer registered. Options under `ToyArt:Generation`: `Workers` (default half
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

## Errors

| Code    | When                                                              |
| ------- | ----------------------------------------------------------------- |
| TAE7312 | `settings.recipe` is malformed                                    |
| TAE7917 | `terrainDressing` without a terrain output                        |
| TAE7918 | the Level Recipe or a Gameplay Object's visual Recipe is unknown  |
| TAE7919 | an override names no step or param                                |
| TAE8119 | a Critical Data payload does not decode                           |
| TAE8120 | a preview timed out, was refused or the Room was left             |
| TAE8942 | two Critical Generators with one name                             |
| TAE8943 | a payload type or tag without a registered formatter              |
| TAE8944 | the Level Recipe is missing or invalid for the server             |
| TAE8945 | a payload failed validation or is too large                       |
| TAE8946 | a Critical Generator threw                                        |
| TAE8947 | a step took longer than `StepTimeout`                             |
| TAE8948 | a preview without Project editor rights                           |
| TAE8949 | a preview for another Level than the Room's                       |
| TAE9021 | no Critical Data (offline, `CriticalUnavailable` or none in time) |
| TAE9022 | the ground hold timed out                                         |
| TAE9023 | `game.critical.preview` offline                                   |
| TAE9612 | the editor could not load the critical catalog                    |

Each code's cause and fix are in [errors.md](errors.md).
