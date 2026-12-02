# M12 runtime API contract

- Status: accepted for implementation; **binding for M12** (milestone [M12 Critical Generators](../roadmap/m12-critical-generators.md)). Where it disagrees with the M01–M11 contracts, this document wins.
- Date: 2026-12-02
- Toolchain: unchanged from M11 (Deno 2.9.5, .NET SDK 11.0.100, MessagePack-CSharp 3.1.12). No new npm or NuGet package.

Several engineers implement M12 against this document **in parallel**. It fixes the Critical
Generator API in C#, the determinism rules and golden hashes, the Critical Data cache, generation
hosting, the built-in terrain, layout and placement Generators, the protocol messages that carry
Critical Data, the Level's critical Recipe, live regeneration, the client's decoding, dressing and
colliders, the editor's Generation section, error codes and test locations. The M01–M11 contracts
stay binding for everything this document does not change. Terms follow
[CONTEXT.md](../../CONTEXT.md); the terms M12 adds are listed in §19.4.

Approach in one paragraph: **the server generates, the client dresses.** A Level names one Recipe
in `settings.recipe`. Before a Room's first Tick on that Level, the server runs the Recipe's
`critical` steps for the Level's Chunk with C# Critical Generators (integer math only, golden
hashes per version on x64 and arm64), caches each step's output in SQLite and sends the result to
every member as one `CriticalData` message: tagged payloads with heights, layout cells and
gameplay objects in millimetres. Clients never run critical steps. They decode the payloads into
`@toyart/core` types, build runtime Entities with heightfield, wall and proxy colliders from them,
and let the M11 render path run the Recipe's `cosmetic` steps on top (terrain mesh, Kit Pieces,
trees, grass). The editor's Level settings edit the Recipe's overrides: critical ones are sent to
the Room, which regenerates after 300 ms of quiet and pushes the new revision to everyone;
cosmetic ones re-dress locally at once.

How to read the signatures: same rules as M01–M11 (code blocks are the public contract; MUST and
"fails with TAEnnnn" are binding and tested; **TUNED** numbers live in one named constant).

## Contents

0. Decisions at a glance
1. Invariants
2. Packages and file layout
3. Protocol (`protocol/schema.ts`, version 3) and the Game DSL
4. C# Critical Generator API (PROC-20, PROC-25)
5. The Level Recipe on the server (Level format v4, resolution, seeds)
6. Critical Data cache (PROC-26)
7. Generation hosting (SRV-16)
8. Built-in Critical Generators (PROC-21, PROC-22, PROC-24, PROC-30)
9. Golden hashes, the critical catalog and determinism checks (QA-05, PROC-25)
10. Rooms: delivery, spawns, live regeneration, server queries (PROC-28, PROC-29)
11. Client data: core types, decoding, the `criticalData` Resource
12. Dressing: procgen and render (PROC-10)
13. Engine: runtime Entities, colliders, holding, `game.critical` (PHY-21, PHY-23)
14. Editor: the Generation section (EDT-11)
15. Apps, template and CI
16. Errors
17. Logging and metrics
18. Tests and exit criteria
19. Streams, ADRs, doc updates, terms
20. Deferred

---

## 0. Decisions at a glance

| Question             | Decision                                                                                                                                                                      |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Generator API (C#)   | `ICriticalGenerator`: name, Generator Version, doc, `CriticalParamSpec` list, data tag, `Generate(CriticalGenerationContext) → CriticalPayload`; `AddCriticalGenerator<T>()`  |
| Determinism          | Integer and Q16.16 fixed-point math (`Fixed16`, `IntNoise`, `SeededRandom` integer calls); banned API scan; params converted to integers first (ADR 0082)                     |
| Golden hashes        | `server/tests/.../Generation/Golden/critical-golden.json`: SHA-256 of payload per generator + version + seed + Chunk + params; update mode never rewrites an existing version |
| CI                   | `dotnet` job matrix gains `ubuntu-24.04-arm`, so every xUnit test, the golden file included, runs on linux-x64, linux-arm64 and windows-x64                                   |
| Level Recipe         | Level format v4: `settings.recipe = { name, seed, overrides } \| null`; Recipe found by name through the Project content; critical steps on the server, cosmetic on clients   |
| Seeds                | world seed = `settings.recipe.seed`; step seed = `stepSeed(chunkSeed(worldSeed, chunk), stepId)`; border-aware noise uses `generatorSeed(worldSeed, generator)`               |
| Wire                 | Protocol v3: `CriticalData` (per Chunk, revision, ≤ 16 tagged outputs), `CriticalUnavailable`, `CriticalParams`, `CriticalParamsResult`; tags 200–299 engine, ≥ 10000 Game    |
| Quantization         | Millimetres (int32) for lengths and positions, millidegrees for yaw, heights as uint16 steps over `baseMm` (lossless); terrain 65 × 65 ≈ 12.7 KB (ADR 0083)                   |
| Cache                | Table `critical_data`, one row per (world, Chunk, Recipe, step); hit needs generator, version, seed and input hash; start-up deletes stale-version rows per Generator         |
| Hosting              | `CriticalGenerationService`: `Workers` background tasks (default `clamp(cores / 2, 1, 4)`), priorities `Now`/`Ahead`, in-flight sharing; Room thread never waits              |
| Built-in Generators  | `terrain@1` (65 × 65 heights + materials), `layout@1` (rooms and corridors on a grid), `placements@1` (spawn points, trees, rocks, resources, chests with proxies)            |
| Live regeneration    | Editor → `CriticalParams` → Room preview, 300 ms debounce (TUNED), regenerate, push revision to all; only Project editors; ends on save or Level change (ADR 0084)            |
| Client types         | `@toyart/core` `src/critical/` (`CriticalChunk`, `TerrainField`, `LayoutGrid`, `GameplayObject`, `ProxyShape`); net decodes into Resource `criticalData`                      |
| Dressing             | Runtime Entities from `engine.criticalContent`: heightfield collider, proxy colliders + visual `recipe`, wall boxes + runtime Kit Grids, one Level Recipe Entity (ADR 0085)   |
| Cosmetic on critical | New cosmetic Generator `terrainDressing@1` (mesh, skirts, splat); scatter steps get y from the heights and avoid proxies and walls automatically when critical input exists   |
| Holding              | Player Characters are held in place until the Level's Critical Data is applied and its colliders exist (≤ 10 s, then TAE9022 and release)                                     |
| Editor               | Level settings gain a Generation section: Recipe, seed, override rows for critical (server catalog) and cosmetic (Generator registry) params; critical edits go live          |
| Boundary             | TS never defines a Generator named like a Critical Generator; a test checks `packages/` against `schemas/critical-generators.json`                                            |

### 0.1 Checks the design rests on

- The physics `collider` Component already has a `heightfield` shape (`rows`, `columns`,
  `heights` row-major Z then X, `size`), centred on its Entity, and box, sphere and capsule shapes
  (M02); PHY-21 and PHY-23 need no new shape, only builders.
- The Level format reserves `settings.recipe` (TAE7304, M04) and M11 left it for M12; the M11
  `RecipeStep.side` already has `critical`, and `RecipeInput.critical` already exists for outputs
  supplied by the server (M11 §6.4).
- The server already reads Level documents through the Project content (M10 §5.2), derives Seeds
  with the same hierarchy as TS (`SeedHierarchy`, M11 §4) and owns a migration runner and
  repositories (M06, M10).
- Game protocol payloads already travel as tagged bytes with generated codecs on both sides
  (ADR 0072); Critical Data reuses the mechanism.
- GitHub provides native linux-arm64 runners (`ubuntu-24.04-arm`, already used by the `aot` job).
- 65 × 65 samples of uint16 heights plus one byte of material are 12,675 bytes; with the envelope a
  terrain Chunk stays under the 16 KB target without compression.

### 0.2 Considered and not adopted

Doubles in Generators (ADR 0082); one message type per output, params in the cache key (ADR 0083);
critical Recipes on Entities, server file watching (ADR 0084); colliders from dressed meshes, a
separate render path (ADR 0085); WebSocket compression (not needed at the sizes above; M13 may add
it with streaming); terrain and Kit Piece Edit Layer ops (M13); NPC navigation data (M13/M16).

---

## 1. Invariants

1. M01–M11 invariants hold. Every M01–M11 test, Input Recording, Visual Baseline and allocation gate
   passes unchanged; no Reference Level gains a `settings.recipe`.
2. **Clients never run a critical step** (ADR 0017). `packages/` contains no Critical Generator
   logic: TS only decodes Critical Data and dresses it (§9.3 test).
3. A Critical Generator is deterministic: the same (name, version, seed, Chunk, params, inputs)
   gives byte-identical payloads on win-x64, linux-x64 and linux-arm64, inline or on a worker
   (golden tests, §9).
4. Changed output for an existing (generator, version) fails CI (§9.1).
5. The Room thread never generates, never touches SQLite and never waits for generation; results
   arrive as Room commands (M10 invariant 5 holds).
6. Collision on generated Levels comes from Critical Data only; changing a cosmetic param never
   changes a collider (§13.3 test).
7. Runtime Entities built from Critical Data have no `uid`, are never saved, never appear in a
   Level document and are rebuilt per revision.
8. A Level without `settings.recipe` behaves exactly as in M11: no request, no message, no runtime
   Entity, no hold.
9. Offline (no Room) a Level with critical steps logs TAE9021 once and dresses nothing that needs
   Critical Data; nothing throws.

---

## 2. Packages and file layout

No new package. Layering is unchanged: the decoded types live in core, which every package imports.

| Path                                                                                    | Stream | Contents                                                                                               |
| --------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------ |
| `protocol/schema.ts`, `protocol/protocol.lock.json`, generated `*.g.ts`/`*.g.cs`        | Seed   | protocol v3 (§3); `deno task codegen` output                                                           |
| `packages/protocol/` (`mod.ts`, `src/**`)                                               | D      | `criticalData()` DSL and Game codegen of Critical Data codecs (§3.3)                                   |
| `packages/core/src/critical/`                                                           | Seed   | decoded types, `criticalDataKey` Resource key, pure accessors (§11.1)                                  |
| `packages/net/src/critical/`                                                            | D      | payload decoding, the `criticalData` store, `RealtimeClient` additions, fake-server support (§11.2)    |
| `packages/world/src/level/`                                                             | D      | Level format v4, migration, `LevelRecipeSetting`, JSON Schema (§5.1)                                   |
| `packages/procgen/src/critical/`                                                        | D      | `terrainDressing@1`, critical input in `runRecipe`, `criticalInput` Component (§12)                    |
| `packages/render/src/backend/generated/recipe_content.ts` (+ helper)                    | D      | `criticalInput` lookup into the job input (§12.4)                                                      |
| `packages/physics/src/critical/`                                                        | E      | pure shape builders: `heightfieldFromTerrain`, `proxyCollider`, `wallBoxes` (§13.2)                    |
| `packages/engine/src/critical/`                                                         | E      | `engine.criticalContent`, holding, lifting, `game.critical`, automation, offline warning (§13)         |
| `packages/engine/src/generation/kit_grid_colliders.ts`                                  | E      | skip Kit Grids that carry `criticalInput` (§13.3)                                                      |
| `packages/editor/src/generation/`                                                       | F      | Generation section, catalog fetch, live preview seam (§14)                                             |
| `server/src/ToyArtEngine.Server/Generation/Critical/` (public API)                      | Seed   | public types of §4 and §7.1                                                                            |
| `server/src/ToyArtEngine.Server/Generation/Critical/Internal/`                          | A      | registry, params reader, Recipe reader, service, workers, cache store, catalog, endpoint (§4–§7, §9.2) |
| `server/src/ToyArtEngine.Server/Generation/Critical/Math/`                              | A      | `Fixed16`, `IntNoise`, `IntGeometry` (§4.5)                                                            |
| `server/src/ToyArtEngine.Server/Generation/Critical/BuiltIn/`                           | B      | `TerrainGenerator`, `LayoutGenerator`, `PlacementsGenerator` and helpers (§8)                          |
| `server/src/ToyArtEngine.Server/Storage/CriticalDataRepository.cs`, `Migrations/0003_*` | A      | cache table and repository (§6)                                                                        |
| `server/src/ToyArtEngine.Server/World/` (`LevelDocumentParser.cs`, `LevelInfo.cs`)      | C      | `settings.recipe` on the server (§5)                                                                   |
| `server/src/ToyArtEngine.Server/Rooms/Room.Critical*.cs`, `RoomMember.Critical.cs`      | C      | delivery, live params, spawns, `ICriticalWorld` (§10)                                                  |
| `server/src/ToyArtEngine.Server/Realtime/` (dispatch case for `CriticalParams`)         | C      | connection-side authorization and posting (§10.4)                                                      |
| `server/tests/ToyArtEngine.Server.Tests/Generation/Critical/`                           | A, B   | framework and cache tests (A); Generator, golden, perf, determinism tests (B)                          |
| `server/tests/ToyArtEngine.Server.Tests/Rooms/Critical/`                                | C      | Room delivery, live params, spawns, authorization                                                      |
| `schemas/critical-generators.json`                                                      | B      | the critical catalog (§9.2), written by the C# catalog test in update mode                             |
| `apps/sandbox/` (Level, Recipe, e2e), `.github/workflows/ci.yml`                        | E      | `level.critical-yard`, `yard.sample` Recipe, `critical.e2e.ts`, shard `critical`, arm64 matrix (§15)   |
| `templates/content/toyart-game/`, `tools/template/`                                     | E      | template Level `level.yard`, Recipe, smoke check (§15.2)                                               |
| `tools/toolchain/critical_boundary_test.ts`                                             | E      | the boundary test (§9.3)                                                                               |
| `docs/` (guides, READMEs, CONTEXT, features)                                            | E      | doc updates of §19.3, except `docs/errors.md` (Seed)                                                   |

The Seed stage writes, before any stream starts: protocol v3 and its generated code (§3.1–§3.2),
the core types (§11.1), every public C# type of §4, §7.1 and §10.5 with `NotImplementedException`
bodies where logic is needed, the Room command records of §10 (`RoomCommand.Critical.cs`), the
`partial void` hooks in `Room.cs`, `ToyArtOptions.Generation` with validation (§7.2), the
`criticalInput` Component definition (§12.3), and every error code of §16 with its catalog entry
and `docs/errors.md` text. Files over ~300 lines are split (DEV-06). Every public symbol has a doc
comment (XML docs in C#).

---

## 3. Protocol (`protocol/schema.ts`, version 3) and the Game DSL

### 3.1 Engine schema additions

`protocolVersion` becomes **3**. Existing messages and structs are unchanged.

```ts
// ---- New enums ------------------------------------------------------------
export const ProxyKind = enumType("ProxyKind", "Collision and interaction shape of a gameplay object.", [
  "none", "box", "sphere", "capsule",
]);

// ---- New structs ----------------------------------------------------------
export const CriticalOutput = struct("CriticalOutput", "One critical step's output in a Chunk.", {
  stepId: t.string(32), generator: t.string(64), generatorVersion: t.int32({ min: 1 }),
  seed: "uint32", dataTag: t.int32({ min: 1 }), payload: t.bytes(65536),
});
export const CriticalOverride = struct("CriticalOverride", "One Level Recipe override: key and JSON value.", {
  key: t.string(96), json: t.string(1024),
});
export const LevelRecipeSetting = struct("LevelRecipeSetting", "A Level's settings.recipe.", {
  name: t.string(128), seed: "uint32", overrides: t.array(CriticalOverride, 256),
});
export const ProxyShape = struct("ProxyShape", "A proxy in millimetres: box full sizes; sphere radius in x; capsule radius in x, full height in y.", {
  kind: ProxyKind, xMm: t.int32({ min: 0, max: 64000 }), yMm: t.int32({ min: 0, max: 64000 }),
  zMm: t.int32({ min: 0, max: 64000 }),
});
export const GameplayObject = struct("GameplayObject", "A critical gameplay object (PROC-30).", {
  id: "uint32",                                  // index in the step's output, stable for that output
  type: t.string(32),                            // "spawnPoint", "tree", "rock", "chest", "resource.ore", ...
  recipe: t.string(128),                         // cosmetic visual Recipe ("" = none), echoed from params
  xMm: t.int32({ min: 0, max: 64000 }), yMm: "int32", zMm: t.int32({ min: 0, max: 64000 }), // Chunk-local x, z; absolute y
  yawMdeg: t.int32({ min: 0, max: 359999 }),
  variantSeed: "uint32",
  proxy: ProxyShape,
  loot: t.string(64),                            // loot table id ("" = none)
});
export const LayoutRoom = struct("LayoutRoom", "One room of a layout, in cells.", {
  id: t.int32({ min: 0 }), x: t.int32({ min: 0 }), z: t.int32({ min: 0 }),
  width: t.int32({ min: 1 }), depth: t.int32({ min: 1 }), kind: t.string(32),
});

// ---- New messages ---------------------------------------------------------
message(31, "CriticalData", "The Critical Data of one Chunk (all critical steps of the Level Recipe).", "toClient", {
  worldId: t.string(128), level: t.string(128), chunkX: "int32", chunkZ: "int32",
  revision: t.uint32({ min: 1 }), recipe: t.string(128), outputs: t.array(CriticalOutput, 16),
}),
message(32, "CriticalUnavailable", "Critical Data for a Chunk could not be produced.", "toClient", {
  worldId: t.string(128), level: t.string(128), chunkX: "int32", chunkZ: "int32",
  revision: "uint32", code: t.string(16), message: t.string(512),
}),
message(33, "CriticalParams", "Preview a Level Recipe setting in this Room (editor).", "toServer", {
  requestId: t.uint32({ min: 1 }), level: t.string(128), recipe: t.optional(LevelRecipeSetting),
}),
message(34, "CriticalParamsResult", "The answer to CriticalParams once regenerated or refused.", "toClient", {
  requestId: t.uint32({ min: 1 }), ok: "bool", code: t.string(16), revision: "uint32",
}),

// ---- Built-in Critical Data payloads (engine tags 200–299) -----------------
criticalData(200, "TerrainData", "Heights and materials of one Chunk (PROC-21).", {
  samples: t.int32({ min: 2, max: 129 }),        // per side; 65 for 64 m at 1 m spacing
  baseMm: "int32", stepMm: t.int32({ min: 1, max: 1000 }),
  heights: t.bytes(33282),                       // samples² uint16 little-endian; y = (baseMm + h · stepMm) / 1000
  materials: t.bytes(16641),                     // samples² bytes; index into materialNames
  materialNames: t.array(t.string(32), 16),
}),
criticalData(201, "LayoutData", "A grid layout of rooms and corridors (PROC-22).", {
  cellMm: t.int32({ min: 250, max: 16000 }), columns: t.int32({ min: 1, max: 256 }),
  rows: t.int32({ min: 1, max: 256 }), originXMm: "int32", originZMm: "int32", // Chunk-local min corner
  floorMm: "int32", wallHeightMm: t.int32({ min: 0, max: 64000 }),
  cells: t.bytes(65536),                         // columns · rows, row-major (z rows, x columns); LayoutCell values
  rooms: t.array(LayoutRoom, 256),
  floorKit: t.string(128), wallKit: t.string(128), // cosmetic Kit Sets, echoed from params
}),
criticalData(202, "PlacementData", "Spawn points, resources, loot and gameplay objects (PROC-24, PROC-30).", {
  objects: t.array(GameplayObject, 1024),
}),
```

- Layout cell values (`LayoutCell`, a const table on both sides, not a protocol enum because cells
  travel as bytes): `0 empty` (outside the layout), `1 floor` (room), `2 corridor`, `3 wall`,
  `4 door`. Walls and empty cells block; floor, corridor and door are walkable.
- `CriticalData.revision` starts at 1 per (Room, Level, Chunk) and increases with every
  regeneration; clients drop a message whose revision is not greater than the one applied.
- `CriticalParams.recipe` absent ends the Room's preview (back to the document's setting).
- `CriticalOverride.json` is the JSON text of one value (number, string or boolean), parsed with the
  server's canonical JSON reader.
- Engine codegen writes descriptors for the built-in Critical Data payloads into `protocol.g.ts`
  and `Protocol.g.cs` next to the Game Action descriptors (M10 §4.3, §4.4).

### 3.2 Tag ranges

Engine Critical Data tags are 200–299 (inside the engine range 1–9999); codegen refuses an engine
`criticalData` tag outside it (TAE8202) and a Game `criticalData` tag below 10000 (TAE8202, as for
Game Actions). Tags share one space with Game Actions, events and Entity messages per schema.

### 3.3 Game DSL (`@toyart/protocol`)

```ts
/** A Critical Data payload type produced by a Game's own Critical Generator (C#) and decoded by
 *  its clients. Tag ≥ 10000 in a Game schema, 200–299 in the engine schema. */
export function criticalData(
  tag: number,
  name: string,
  doc: string,
  fields: FieldMap,
): CriticalDataDef;
```

Game codegen writes, for each definition: the TS type, a decoder and a `CriticalDataDescriptor`
(`{ tag, name, decode(bytes) }`) in `game_protocol.g.ts`, and the C# record with its formatter in
`GameProtocol.g.cs` plus a registration that `AddGameProtocol` performs (so `CriticalPayload.From`
finds the formatter, §4.3). The protocol lock and fixtures (QA-06) cover the new definitions.

---

## 4. C# Critical Generator API (PROC-20, PROC-25)

Namespace `ToyArtEngine.Server.Generation.Critical`, public, XML docs on every member.

### 4.1 Generator

```csharp
/// <summary>A deterministic server-side Generator whose output decides gameplay (ADR 0017, 0082).</summary>
public interface ICriticalGenerator
{
    /// <summary>camelCase name; the Recipe step's <c>generator</c>. Unique per server (TAE8942).</summary>
    string Name { get; }
    /// <summary>Generator Version ≥ 1; bump it whenever output for the same inputs changes.</summary>
    int Version { get; }
    /// <summary>One sentence for the catalog and the editor.</summary>
    string Doc { get; }
    /// <summary>The Critical Data payload tag this Generator returns.</summary>
    int DataTag { get; }
    /// <summary>Parameter schema, in display order.</summary>
    IReadOnlyList<CriticalParamSpec> Params { get; }
    /// <summary>
    /// Produces the output for one Chunk. MUST be pure: no I/O, no clock, no shared mutable state,
    /// only the APIs allowed by ADR 0082. Throw <see cref="CriticalGenerationException"/> for bad
    /// input; any other exception is reported as TAE8946.
    /// </summary>
    CriticalPayload Generate(CriticalGenerationContext context);
}

/// <summary>Registration (call after AddToyArtEngine; the built-ins are registered by it).</summary>
public static class CriticalGeneratorServiceCollectionExtensions
{
    public static IServiceCollection AddCriticalGenerator<
        [DynamicallyAccessedMembers(DynamicallyAccessedMemberTypes.PublicConstructors)] T>(
        this IServiceCollection services) where T : class, ICriticalGenerator;
}
```

Generators are singletons. Two Generators with the same name fail at start with TAE8942.

### 4.2 Parameters

```csharp
public enum CriticalParamKind { Integer, Number, Boolean, String, Enum, Json }

/// <summary>One parameter. Number params carry an optional unit ("m", "deg", "%").</summary>
public sealed record CriticalParamSpec(
    string Name, CriticalParamKind Kind, string Doc, JsonValueText Default,
    double? Min = null, double? Max = null, string? Unit = null,
    IReadOnlyList<string>? Values = null);   // Enum values

/// <summary>Resolved, validated params of one step (defaults filled, ranges sampled).</summary>
public sealed class CriticalParams
{
    public int Integer(string name);
    /// <summary>A Number param converted to an integer: Math.Round(value · scale, MidpointRounding.ToEven).
    /// Use scale 1000 for metres → millimetres, 1000 for permille.</summary>
    public long Scaled(string name, int scale);
    public bool Boolean(string name);
    public string String(string name);         // also Enum
    public JsonElement Json(string name);      // a parsed, read-only element
    /// <summary>Canonical JSON of every value, sorted by name (part of the input hash).</summary>
    public string Canonical { get; }
}
```

`JsonValueText` is a small public record holding canonical JSON text of a default (`"4"`,
`"\"felt\""`, `"true"`). Resolution and validation are §5.3. Number params are never read as
`double` inside `Generate` except through `Scaled`.

### 4.3 Context and payload

```csharp
public sealed class CriticalGenerationContext
{
    public ChunkKey Chunk { get; }
    /// <summary>The Level Recipe seed (world seed): border-aware noise derives from it.</summary>
    public uint WorldSeed { get; }
    /// <summary>stepSeed(chunkSeed(WorldSeed, Chunk), StepId) (§5.4).</summary>
    public uint Seed { get; }
    public string StepId { get; }
    public CriticalParams Params { get; }
    /// <summary>Outputs of earlier critical steps of the same Recipe and Chunk, by step id.</summary>
    public IReadOnlyDictionary<string, CriticalPayload> Earlier { get; }
    /// <summary>Cancelled when the request is superseded (live editing) or the server stops.</summary>
    public CancellationToken Cancellation { get; }
}

/// <summary>A tagged, encoded Critical Data payload; Data is the decoded object it was made from.</summary>
public sealed class CriticalPayload
{
    public int DataTag { get; }
    public ReadOnlyMemory<byte> Bytes { get; }
    public object Data { get; }
    /// <summary>Lower-case hex SHA-256 of Bytes (the golden and input hash).</summary>
    public string Hash { get; }
    /// <summary>Encodes data with the formatter that engine or Game codegen registered for its tag (TAE8943 if none).</summary>
    public static CriticalPayload From<T>(T data) where T : class;
    /// <summary>The typed data; TAE8943 when the tag is not T's.</summary>
    public T As<T>() where T : class;
}

public sealed class CriticalGenerationException(string code, string message) : Exception(message)
{
    public string Code { get; } = code;   // TAE8945 by convention; Generators may use their own
}
```

The engine's built-in payload records (`TerrainData`, `LayoutData`, `PlacementData`, generated
into `ToyArtEngine.Protocol`) are registered by `AddToyArtEngine`.

### 4.4 Determinism rules (PROC-25, ADR 0082)

A Critical Generator MUST NOT use: `Math`/`MathF` `Sin`, `Cos`, `Tan`, `Asin`, `Acos`, `Atan`,
`Atan2`, `Exp`, `Log*`, `Pow`, `Cbrt`, `FusedMultiplyAdd`; `float`/`Single`/`Half`; `System.Random`;
`DateTime`, `DateTimeOffset`, `Stopwatch`, `Environment`; `CultureInfo.CurrentCulture` or
culture-default `ToString`/`Parse`; `Guid.NewGuid`; `Parallel`, `Task.Run`; iteration over
`Dictionary`/`HashSet` whose order decides output. Allowed: integer arithmetic, `Fixed16`,
`IntNoise`, `IntGeometry`, `SeededRandom.NextUInt32`/`Int`, `SeedHierarchy`, `Math.Sqrt` on
integers through `IntGeometry.Isqrt` only, `Math.Abs/Min/Max/Clamp` on integers.

### 4.5 Math helpers (`Generation/Critical/Math/`, public)

```csharp
/// <summary>Q16.16 fixed point: raw int, 1.0 = 65536.</summary>
public readonly record struct Fixed16(int Raw)
{
    public static Fixed16 FromInt(int value);
    public static Fixed16 FromMilli(long milli);             // 1000 milli = 1.0
    public static Fixed16 operator +(Fixed16 a, Fixed16 b);
    public static Fixed16 operator -(Fixed16 a, Fixed16 b);
    public static Fixed16 operator *(Fixed16 a, Fixed16 b);   // (long)a.Raw * b.Raw >> 16
    public static Fixed16 operator /(Fixed16 a, Fixed16 b);   // ((long)a.Raw << 16) / b.Raw, b ≠ 0
    public static Fixed16 Lerp(Fixed16 a, Fixed16 b, Fixed16 t);
    public static Fixed16 SmoothStep(Fixed16 t);              // t·t·(3 − 2t), t in [0, 1]
    public int ToMilli();                                     // rounds half away from zero
}

/// <summary>Integer value noise on a world-space lattice (seamless across Chunks).</summary>
public static class IntNoise
{
    /// <summary>Lattice value in [0, 65536) from MurmurHash3 of (seed, x, z).</summary>
    public static int Lattice(uint seed, long x, long z);
    /// <summary>Smoothstep-interpolated value noise at world millimetres (xMm, zMm) with a
    /// cell size in mm; result Q16.16 in [0, 1).</summary>
    public static Fixed16 Value(uint seed, long xMm, long zMm, int cellMm);
    /// <summary>Sum of octaves (cell halves, amplitude × persistence permille), normalized to [0, 1).</summary>
    public static Fixed16 Fractal(uint seed, long xMm, long zMm, int cellMm, int octaves, int persistencePermille);
}

public static class IntGeometry
{
    public static long Isqrt(long value);                     // floor(sqrt), value ≥ 0
    public static long DistanceSquared(long ax, long az, long bx, long bz);
    /// <summary>Bilinear sample of a heights grid (mm) at Chunk-local millimetres.</summary>
    public static int SampleHeightMm(ReadOnlySpan<int> heightsMm, int samples, int chunkSizeMm, long xMm, long zMm);
    public static int YawFromDirection(long dx, long dz);     // millidegrees via an octant table, no atan
}
```

---

## 5. The Level Recipe on the server (Level format v4, resolution, seeds)

### 5.1 Level format v4 (`@toyart/world`)

`formatVersion: 4`. Migration v3 → v4 is the identity (a `settings.recipe: null` stays). TAE7304
is retired (kept in the catalog with "(retired)", like TAE9007).

```ts
export interface LevelRecipeSetting {
  /** A Recipe name (`<kind>.<name>`, M11 §6.1). */
  readonly name: string;
  /** World seed, uint32. */
  readonly seed: number;
  /** M11 override keys: "<stepId>.<param>" (step Recipes) with number, string or boolean values. */
  readonly overrides: Readonly<Record<string, number | string | boolean>>;
}
// LevelSettings gains: readonly recipe?: LevelRecipeSetting | null;
```

Format validation (TAE7312, all problems at once): `name` matches the Recipe name pattern, `seed`
is an integer 0..4294967295, override keys match `^[a-z][A-Za-z0-9]*\.[a-z][A-Za-z0-9]*$`, values
are finite numbers, strings ≤ 256 characters or booleans, at most 256 overrides. Whether the
Recipe exists and the keys name real params is checked where Recipes are known (§12.5, §5.3). The
JSON Schemas and every Project's `content/schemas/level.schema.json` regenerate. `resolveLevel`
no longer throws for a recipe. The engine's `?level=` and the editor treat a v3 document through
the migration as before.

### 5.2 Finding the Recipe (server, internal)

`LevelInfo` gains `LevelRecipe? Recipe` (`record LevelRecipe(string Name, uint Seed,
IReadOnlyDictionary<string, string> Overrides)`, override values as canonical JSON text) parsed by
`LevelDocumentParser` from `settings.recipe`. `ICriticalRecipeSource.TryGet(string name, out
CriticalRecipe recipe)` reads the Project Recipe with Asset ID `recipe.` + name with every `.`
replaced by `-` through `ProjectContentReader` (M10 §5.2), parses it with the canonical JSON
reader, checks `type`, `formatVersion` 1 and that its `name` equals the requested name, and caches
it per Asset ID and document revision. Not found or invalid: TAE8944 (the Room sends
`CriticalUnavailable`, §10.2). Only Project Recipes can be Level Recipes (the engine's shipped
Generator Presets have no critical steps).

```csharp
internal sealed record CriticalRecipe(string Name, IReadOnlyList<CriticalStep> CriticalSteps, int CosmeticSteps);
internal sealed record CriticalStep(string Id, string Generator, int GeneratorVersion, JsonElement Params);
```

### 5.3 Resolution (`CriticalParamResolver`, internal)

For each critical step, in Recipe order:

1. The Generator must be registered (TAE8944 with did-you-mean) and its `Version` must equal the
   step's `generatorVersion` (TAE8944: "the Recipe was written for version N; the server has M").
2. Values: spec defaults ← step params ← Level overrides whose key starts with `<stepId>.` ← live
   preview overrides (§10.4). Unknown param names: TAE8944.
3. A Number or Integer value given as a `[min, max]` pair is sampled with
   `new SeededRandom(SeedHierarchy.ParamSeed(stepSeed, name))`: Integer `Int(min, max)` inclusive,
   Number `min + (max − min) · NextUInt32() / 2^32`, then rounded to 1e-6 (`Math.Round(v · 1e6,
   ToEven) / 1e6`). Same rule as TS (M11 §6.3); the TS side never samples critical params.
4. Validation against the spec: kind, `Min`/`Max`, enum values, String ≤ 256 characters, Json ≤
   16 KB. All problems at once in TAE8944.

### 5.4 Seeds

- World seed: `settings.recipe.seed` (with the live preview's seed when one is active).
- Chunk seed: `SeedHierarchy.ChunkSeed(worldSeed, chunk.X, chunk.Z)`.
- Step seed (`context.Seed`): `SeedHierarchy.StepSeed(chunkSeed, step.Id)`.
- Border-aware Generators (terrain) derive their noise seed from `context.WorldSeed` with
  `SeedHierarchy.GeneratorSeed(worldSeed, generatorName)`, never from the Chunk seed, so heights on
  a shared Chunk edge are equal.
- Object variant seeds: `SeedHierarchy.ObjectSeed(stepSeed, objectIndex)`.

The Level's Chunk is `LevelInfo.Chunk` (the Level document's Chunk Key). Critical Data covers the
Chunk's square `[64·X, 64·X + 64] × [64·Z, 64·Z + 64]` m in World space.

---

## 6. Critical Data cache (PROC-26)

### 6.1 Migration `0003_critical_cache.sql`

```sql
CREATE TABLE critical_data (
  world_id          TEXT    NOT NULL,
  chunk_x           INTEGER NOT NULL,
  chunk_z           INTEGER NOT NULL,
  recipe            TEXT    NOT NULL,
  step_id           TEXT    NOT NULL,
  generator         TEXT    NOT NULL,
  generator_version INTEGER NOT NULL,
  seed              INTEGER NOT NULL,              -- uint32 step seed
  input_hash        TEXT    NOT NULL,              -- §6.2
  data_tag          INTEGER NOT NULL,
  payload           BLOB    NOT NULL,
  payload_hash      TEXT    NOT NULL,
  created_at        TEXT    NOT NULL,
  PRIMARY KEY (world_id, chunk_x, chunk_z, recipe, step_id)
);
CREATE INDEX critical_data_generator ON critical_data (generator, generator_version);
```

With its `MigrationHashes` entry and `Fixtures/Database/after-0003.sql` (M06 §8.4 rules).

### 6.2 Keys and hits

- Input hash: lower-case hex SHA-256 of the UTF-8 text
  `generator \n version \n seed \n params.Canonical \n` followed by `stepId=payloadHash \n` for
  every earlier output, sorted by step id.
- A row is a **hit** when `generator`, `generator_version`, `seed` and `input_hash` all equal the
  request's; anything else is a miss: generate, then upsert the row.
- At start (`CriticalCacheJanitor`, before the first request): for every registered Generator,
  `DELETE FROM critical_data WHERE generator = $name AND generator_version <> $version`. Rows of
  other Generators, including unregistered ones, are not touched (**exit criterion 3**).
- Game World ids are the M10 ones (`Persistence:Scope` `Level`: the Level key). With
  `Persistence:Scope` `None` the cache still works under the world id `""`.
- `Generation:Cache` `false` (§7.2) skips reads and writes.

### 6.3 Repository (`CriticalDataRepository`, internal)

`TryGetAsync(key, ct)`, `UpsertAsync(row, ct)`, `DeleteStaleVersionsAsync(generator, version, ct)`
(returns rows deleted), `CountAsync(generator?, ct)` (tests). It runs on the generation workers'
own connections, never on the Room thread.

---

## 7. Generation hosting (SRV-16)

### 7.1 Public service

```csharp
/// <summary>Runs Level Recipes' critical steps for Chunks, cached, on background workers.</summary>
public interface ICriticalDataProvider
{
    /// <summary>All critical outputs of a Recipe for one Chunk, in step order. Never blocks the caller's
    /// thread on generation; completes on a worker. Faults with CriticalGenerationException (TAE8944–TAE8947).</summary>
    Task<CriticalChunkResult> GetAsync(CriticalChunkRequest request, CancellationToken cancellation = default);
}

public enum CriticalPriority { Now, Ahead }

public sealed record CriticalChunkRequest(
    string WorldId, ChunkKey Chunk, string Recipe, uint WorldSeed,
    IReadOnlyDictionary<string, string> Overrides,   // key → canonical JSON value
    CriticalPriority Priority = CriticalPriority.Now);

public sealed record CriticalChunkResult(ChunkKey Chunk, string Recipe,
    IReadOnlyList<CriticalStepResult> Outputs, int CacheHits, TimeSpan Elapsed);
public sealed record CriticalStepResult(string StepId, string Generator, int GeneratorVersion,
    uint Seed, CriticalPayload Payload, bool FromCache);
```

Rule Handlers and Games may inject `ICriticalDataProvider` (to generate "ahead of Players").

### 7.2 Options (`ToyArt:Generation`)

| Option            | Default                           | Meaning                                                                |
| ----------------- | --------------------------------- | ---------------------------------------------------------------------- |
| `Workers`         | `clamp(ProcessorCount / 2, 1, 4)` | background generation tasks (1..16; TAE8510-style validation at start) |
| `Cache`           | `true`                            | read and write `critical_data`                                         |
| `LiveDebounce`    | 300 ms                            | quiet time before a live preview regenerates (TUNED, 0..5000 ms)       |
| `StepTimeout`     | 10 s                              | longest one step may run before TAE8947 (1..120 s)                     |
| `MaxPayloadBytes` | 65536                             | larger payloads fail with TAE8945 (matches `CriticalOutput.payload`)   |

Validation of the options follows M06 §5 (invalid values stop start-up with the existing options
error code and a message naming the option).

### 7.3 Behaviour (`CriticalGenerationService`, internal, hosted)

- A bounded channel per priority (capacity 256 each); workers always take `Now` before `Ahead`.
- **In-flight sharing**: requests whose (world, Chunk, Recipe, seed, overrides) are equal share one
  task; a caller's cancellation only detaches that caller.
- Per step: resolve params (§5.3), compute the input hash, cache lookup, else `Generate` on the
  worker with a linked `StepTimeout` token, validate (§8.4), check `MaxPayloadBytes`, upsert.
  Later steps see earlier outputs in `context.Earlier`.
- A Generator exception becomes TAE8946 (logged with the step, generator, version, seed, Chunk and
  the exception); the whole Chunk request fails (no partial Critical Data is sent).
- Shutdown: the service stops taking requests, cancels running ones and completes within the
  M10 shutdown budget.

---

## 8. Built-in Critical Generators (PROC-21, PROC-22, PROC-24, PROC-30)

All in `Generation/Critical/BuiltIn/`, registered by `AddToyArtEngine`, integer-only (§4.4).
Chunk size `ChunkKey.ChunkSizeM` (64 m = 64000 mm).

### 8.1 `terrain@1` → `TerrainData` (tag 200)

| Param          | Kind    | Default | Range       | Meaning                                                                  |
| -------------- | ------- | ------- | ----------- | ------------------------------------------------------------------------ |
| `samples`      | Integer | 65      | 2..129      | samples per side (spacing 64 m / (samples − 1))                          |
| `baseHeight`   | Number  | 0       | −100..100 m | height of noise value 0                                                  |
| `amplitude`    | Number  | 4       | 0..48 m     | height of noise value 1 above `baseHeight`                               |
| `featureSize`  | Number  | 32      | 4..512 m    | lattice cell size of the first octave                                    |
| `octaves`      | Integer | 3       | 1..6        | fractal octaves                                                          |
| `roughness`    | Number  | 0.5     | 0.1..0.9    | amplitude factor per octave (permille internally)                        |
| `sandBelow`    | Number  | −1000   | −100..100 m | samples below this height get `sand` (−1000: none in range)              |
| `rockSlope`    | Number  | 60      | 0..1000 %   | samples whose max neighbour rise per run exceeds this get `rock`         |
| `flatten`      | String  | `""`    | step id     | an earlier `layout` step: samples under its walkable cells get its floor |
| `flattenBlend` | Number  | 2       | 0..16 m     | distance over which heights blend back from the flattened area           |

Output: `samples` × `samples` heights in mm (row-major, z rows then x columns, sample (0, 0) at the
Chunk's min corner), stored as uint16 steps: `baseMm = min`, `stepMm = max(1, ceil((max − min) /
65535))`. Materials: `materialNames = ["grass", "soil", "sand", "rock"]`, `grass` by default,
`soil` where noise of a second, seeded lattice exceeds 0.7, then `sand` and `rock` by the rules
above (rock wins). Noise seed `GeneratorSeed(worldSeed, "terrain")`, world-space lattice (§5.4).
**Budget: one 65 × 65 Chunk ≤ 20 ms** on the CI runner (exit criterion 2; §18).

### 8.2 `layout@1` → `LayoutData` (tag 201)

| Param           | Kind    | Default       | Range       | Meaning                                                                |
| --------------- | ------- | ------------- | ----------- | ---------------------------------------------------------------------- |
| `columns`       | Integer | 24            | 4..128      | grid width in cells                                                    |
| `rows`          | Integer | 24            | 4..128      | grid depth in cells                                                    |
| `cellSize`      | Number  | 2             | 0.5..8 m    | cell edge; `columns · cellSize` and `rows · cellSize` ≤ 64 m (TAE8944) |
| `roomCount`     | Integer | 6             | 1..32       | rooms to place (fewer when they do not fit)                            |
| `roomMin`       | Integer | 3             | 2..32       | smallest room side in cells                                            |
| `roomMax`       | Integer | 7             | 2..32       | largest room side in cells (≥ `roomMin`)                               |
| `loops`         | Integer | 1             | 0..8        | extra corridors beyond the spanning tree                               |
| `corridorWidth` | Integer | 1             | 1..3        | corridor width in cells                                                |
| `floorHeight`   | Number  | 0             | −100..100 m | floor y                                                                |
| `wallHeight`    | Number  | 2.5           | 0.5..16 m   | wall top above the floor                                               |
| `floorKit`      | String  | `"kit.path"`  |             | cosmetic Kit Set for floors (echoed only)                              |
| `wallKit`       | String  | `"kit.hedge"` |             | cosmetic Kit Set for walls (echoed only)                               |

Algorithm (all integer): the layout is centred in the Chunk (`originXMm = (64000 − columns ·
cellMm) / 2`, likewise z). Up to `roomCount · 8` attempts place rooms of seeded size at seeded
positions, rejecting overlaps closer than one cell; rooms are kept in placement order with ids
0..n−1 and kind `"room"` (the first `"start"`, the farthest from it by grid distance `"end"`).
Corridors: a minimum spanning tree over room centres by Manhattan distance (Prim from room 0, ties
to the lower id), then `loops` more edges by ascending length; each edge is an L-shaped corridor
(horizontal first when the seed bit says so) of `corridorWidth`. Walls: every `empty` cell 8-adjacent
to a floor or corridor cell. Doors: corridor cells 4-adjacent to a room cell where the corridor
enters (at most one door per corridor end).

### 8.3 `placements@1` → `PlacementData` (tag 202)

| Param     | Kind    | Default | Meaning                                                                                                                      |
| --------- | ------- | ------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `ground`  | String  | `""`    | an earlier `terrain` step: objects stand on its heights                                                                      |
| `layout`  | String  | `""`    | an earlier `layout` step: `where` rules and walls apply                                                                      |
| `spawns`  | Integer | 4       | spawn points (0..16), type `spawnPoint`, proxy `none`, `where` = `rooms` with a layout (room `start` first), else `anywhere` |
| `objects` | Json    | `[]`    | list of object kinds (below), at most 16 kinds and 1024 objects in total                                                     |
| `margin`  | Number  | 1       | distance kept from the Chunk edge (m)                                                                                        |

Object kind: `{ "type": "tree", "recipe": "tree.round-oak", "count": [8, 14] | 10, "proxy": {
"kind": "capsule", "radius": 0.35, "height": 3 } | { "kind": "box", "size": [x, y, z] } | {
"kind": "sphere", "radius": r } | { "kind": "none" }, "spacing": 2.5, "where": "anywhere" |
"rooms" | "corridors" | "outside", "loot": "" }`. Invalid kinds: TAE8944 listing every problem.

Algorithm: kinds in list order; for each, the count (sampled like a range param with the kind's
index as the param name), then candidate points from the step's `SeededRandom` on a 10 mm grid with
up to `count · 30` attempts; a candidate is accepted when it is inside the margin, matches `where`
(cells of the layout; `outside` = not on any layout cell), keeps `spacing` (centre to centre) from
every accepted object of any kind and the proxy's footprint radius from walls, and (with `ground`)
its y is the bilinear height in mm (`IntGeometry.SampleHeightMm`), else the layout's floor, else 0.
Yaw: seeded, in 15° steps (15000 mdeg). `variantSeed = ObjectSeed(stepSeed, objectId)`. Ids are
0..n−1 in acceptance order; spawn points first.

### 8.4 Validation before caching (PROC-24 "validated on the server")

`CriticalOutputValidator` checks every payload of a built-in tag before it is cached or sent:
terrain sizes match `samples²`, heights decode within int32; layout cells length `columns · rows`
and values ≤ 4, rooms inside the grid; placement objects inside `[0, 64000]` mm, proxy sizes ≤ 64 m,
spawn points with proxy `none`, no proxy overlapping a wall cell, unique ids. A failure is TAE8945
(a Generator bug, logged with the step) and fails the request. Game Generators' payloads are only
size-checked.

---

## 9. Golden hashes, the critical catalog and determinism checks (QA-05, PROC-25)

### 9.1 Golden hashes

`public sealed class CriticalGoldenSet` (`Generation/Critical/`, public so Games can reuse it in
their own tests): `Load(path)`, `Verify(IEnumerable<ICriticalGenerator>) → IReadOnlyList<string>
problems`, `Update(generators, path)`. File
`server/tests/ToyArtEngine.Server.Tests/Generation/Golden/critical-golden.json`:

```json
{
  "description": "...",
  "entries": [
    {
      "generator": "terrain",
      "version": 1,
      "worldSeed": 42,
      "chunk": { "x": 0, "z": 0 },
      "stepId": "terrain",
      "params": { "amplitude": 6 },
      "earlier": [],
      "hash": "<sha256 hex>",
      "bytes": 12740
    }
  ]
}
```

- `earlier` lists entries (by index) whose outputs feed this one (`placements` on `terrain` and
  `layout`), so chained Generators are covered.
- At least 6 entries per built-in Generator and version: seeds 0, 1, 42, 4294967295, Chunks (0, 0),
  (−1, 3) and (33554431, −33554431), default and non-default params.
- `Verify` fails for: a hash mismatch (message: "output of `<generator>@<version>` changed: bump
  its Generator Version and run with TOYART_UPDATE_GOLDEN=1"), a registered built-in version with
  no entries, entries of a version that is no longer registered.
- `Update` (only when `TOYART_UPDATE_GOLDEN=1`) adds entries for versions without entries and
  removes entries of unregistered versions; it **refuses** to change an existing entry's hash and
  fails the test instead (**exit criterion 1**).
- The test `CriticalGoldenTests` runs in every `dotnet test`, so on windows-x64, linux-x64 and
  linux-arm64 (§15.3).

### 9.2 Critical catalog

`GET /api/critical-generators` (Project viewer policy, M06 §9.6) returns `{ "generators": [ {
"name", "version", "doc", "dataTag", "output": "terrain" | "layout" | "placements" | "game",
"params": [ { "name", "kind": "integer" | "number" | "boolean" | "string" | "enum" | "json",
"doc", "default", "min", "max", "unit", "values" } ] } ] }`, sorted by name; absent optional
fields are omitted. `schemas/critical-generators.json` holds the same document for the built-in
Generators; `CriticalCatalogTests` fails when it differs from the registry and rewrites it in
update mode (`TOYART_UPDATE_GOLDEN=1`). `deno task codegen:check` does not touch it.

### 9.3 Boundary and determinism scans

- `DeterminismRulesTests` (C#) scans `server/src/ToyArtEngine.Server/Generation/Critical/BuiltIn/**`
  and `.../Math/**` for the banned APIs of §4.4 (word-boundary regexes, comments stripped) and fails
  with file and line.
- `tools/toolchain/critical_boundary_test.ts` (in `deno task test`): reads
  `schemas/critical-generators.json`; fails when any non-test `.ts` file under `packages/` calls
  `defineGenerator` with a `name` of a Critical Generator, when `SHIPPED_GENERATORS` contains such
  a name, or when a file under `packages/` mentions `IntNoise`, `Fixed16`, `layoutRooms` or
  `placeObjects` (**exit criterion 6**).

---

## 10. Rooms: delivery, spawns, live regeneration, server queries (PROC-28, PROC-29)

### 10.1 Loading

When a Room opens and on a Level change (M10 §5.3, §11.1), after `LevelInfo` loads and before the
first Tick for that Level: when `LevelInfo.Recipe` is set and its Recipe has critical steps, the
Room's loader calls `ICriticalDataProvider.GetAsync` (priority `Now`) for the Level's Chunk and
waits for it, off the Room thread, up to `StepTimeout × steps`. Success: the Room starts with
`CriticalState { Revision = 1, Result }`. Failure: the Room starts without Critical Data and
remembers the error (code and message) for §10.2. A Recipe without critical steps sends nothing.

### 10.2 Delivery

- After `RoomJoined` (and after `LevelStart` on a Level change), in the same Tick, the member gets
  `CriticalData` (current revision) or `CriticalUnavailable` (remembered error).
- After a regeneration (§10.4) every member gets the new `CriticalData` in the Tick its result
  command is applied.
- `CriticalData.outputs` are the step results in Recipe order; `worldId` and `level` are the
  Room's. Messages larger than the M09 frame limit cannot occur (≤ 16 × 64 KB is below it; checked
  by a test against `Realtime:MaxMessageBytes`).

### 10.3 Spawns (NET-27 extension)

M10 §5.4 step 2 extends: when the `LevelInfo` has no spawn point of the Level's spawn point name,
the Room uses the Critical Data's `spawnPoint` objects (round robin per Room, in id order), at
`(64·X + xMm/1000, yMm/1000 + 0.05, 64·Z + zMm/1000)` with the object's yaw. Player saves (step 1)
still win.

### 10.4 Live regeneration (`CriticalParams`)

- Connection task: the sender must be in a Room and allowed to write Project documents (the
  `ProjectEditor` policy rules of M06 §9.6, evaluated for the connection's Account: admin, global
  editor, Project member `editor`, or Development editors); otherwise `CriticalParamsResult{ok:
  false, code: "TAE8948"}`. `level` must equal the Room's Level (else TAE8949). Override count and
  sizes are checked (SEC-03 limits, TAE8944 on bad JSON). Then a `CriticalParamsCommand` is posted.
- Room: stores the preview (replacing any earlier one) and the requester's `requestId`, and
  (re)starts the debounce: `LiveDebounce` after the **last** `CriticalParams`, the Room posts a
  `GetAsync` (priority `Now`) with the preview's seed and overrides (the preview's overrides
  replace the document's). An older running request is cancelled (its result is ignored by
  revision check).
- Result: on success `Revision + 1`, `CriticalData` to every member, then `CriticalParamsResult{ok:
  true, revision}` to every requester whose `requestId` was folded into this regeneration. On
  failure `CriticalParamsResult{ok: false, code}` to them; the previous Critical Data stays.
- The preview ends (back to the document's setting, regenerated the same way) when `recipe` is
  absent in a `CriticalParams`, and silently when the Level document's revision changes (its next
  load uses the saved setting) or the Room changes Level.
- Budget: the editing client sees `CriticalParamsResult` and every client the new `CriticalData`
  within 1 s of the last change for the built-in Generators (**exit criterion 5**; 300 ms debounce
  - ≤ 100 ms generation + delivery).

### 10.5 Server queries (`ICriticalWorld`, public)

```csharp
/// <summary>The Room's current Critical Data (Rule Handlers: IGameActionContext.Critical).</summary>
public interface ICriticalWorld
{
    /// <summary>Revision of the applied Critical Data; 0 when none.</summary>
    uint Revision { get; }
    /// <summary>Terrain height in metres at a World x, z inside the Level's Chunk; false without terrain.</summary>
    bool TryGetHeight(double x, double z, out double y);
    /// <summary>Gameplay objects of every placement step, in step then id order.</summary>
    IReadOnlyList<GameplayObject> Objects { get; }
    /// <summary>The layout cell at a World x, z; false without a layout or outside it.</summary>
    bool TryGetLayoutCell(double x, double z, out byte cell);
}
```

`IGameActionContext` (M10 §8.2) gains `ICriticalWorld Critical { get; }`. It is read on the Room
thread only and never blocks.

---

## 11. Client data: core types, decoding, the `criticalData` Resource

### 11.1 Core types (`packages/core/src/critical/`, exported from `@toyart/core`)

```ts
/** Layout cell values (§3.1). */
export const LAYOUT_CELL: {
  readonly empty: 0;
  readonly floor: 1;
  readonly corridor: 2;
  readonly wall: 3;
  readonly door: 4;
};
export interface TerrainField {
  readonly samples: number;
  /** Heights in metres, samples² floats, row-major (z rows, x columns), Chunk-local. */
  readonly heights: Float32Array;
  readonly materials: Uint8Array;
  readonly materialNames: readonly string[];
}
export interface LayoutGrid {
  readonly cellSize: number;
  readonly columns: number;
  readonly rows: number;
  /** Chunk-local min corner, metres. */
  readonly origin: { readonly x: number; readonly z: number };
  readonly floorY: number;
  readonly wallHeight: number;
  readonly cells: Uint8Array;
  readonly rooms: readonly {
    readonly id: number;
    readonly x: number;
    readonly z: number;
    readonly width: number;
    readonly depth: number;
    readonly kind: string;
  }[];
  readonly floorKit: string;
  readonly wallKit: string;
}
export type ProxyShapeData =
  | { readonly kind: "none" }
  | { readonly kind: "box"; readonly size: Vec3 }
  | { readonly kind: "sphere"; readonly radius: number }
  | { readonly kind: "capsule"; readonly radius: number; readonly height: number };
export interface GameplayObject {
  readonly id: number;
  readonly type: string;
  readonly recipe: string;
  /** Chunk-local x, z and absolute y, metres. */
  readonly position: Vec3;
  readonly yaw: number; // radians
  readonly variantSeed: Seed;
  readonly proxy: ProxyShapeData;
  readonly loot: string;
}
export type CriticalOutputData =
  | { readonly kind: "terrain"; readonly data: TerrainField }
  | { readonly kind: "layout"; readonly data: LayoutGrid }
  | { readonly kind: "placements"; readonly data: { readonly objects: readonly GameplayObject[] } }
  | { readonly kind: "game"; readonly tag: number; readonly name: string; readonly data: unknown };
export interface CriticalStepOutput {
  readonly stepId: string;
  readonly generator: string;
  readonly generatorVersion: number;
  readonly seed: Seed;
  readonly output: CriticalOutputData;
}
export interface CriticalChunk {
  readonly worldId: string;
  readonly level: string;
  readonly chunk: { readonly x: number; readonly z: number };
  readonly revision: number;
  readonly recipe: string;
  readonly outputs: readonly CriticalStepOutput[];
}
/** Resource "criticalData" (written by net, read by procgen, render and engine). */
export interface CriticalDataStore {
  get(chunk: { readonly x: number; readonly z: number }): CriticalChunk | undefined;
  /** The latest failure for a Chunk, cleared by the next CriticalData. */
  failure(
    chunk: { readonly x: number; readonly z: number },
  ): { readonly code: string; readonly message: string } | undefined;
  /** Bumps on every applied CriticalData, CriticalUnavailable or clear. */
  readonly revision: number;
  /** Chunk-local bilinear height (metres) of the first terrain output; undefined without one. */
  heightAt(
    chunk: { readonly x: number; readonly z: number },
    localX: number,
    localZ: number,
  ): number | undefined;
}
export const criticalDataKey: ResourceKey<CriticalDataStore>;
/** Pure helpers used by procgen, physics and engine. */
export function terrainHeightAt(terrain: TerrainField, localX: number, localZ: number): number;
export function layoutCellAt(layout: LayoutGrid, localX: number, localZ: number): number;
export function findOutput<K extends CriticalOutputData["kind"]>(
  chunk: CriticalChunk,
  kind: K,
): Extract<CriticalOutputData, { kind: K }> | undefined;
```

`ResourceKey` follows the core Resource conventions (the Seed stage uses the existing pattern for
typed Resource keys).

### 11.2 Net (`packages/net/src/critical/`)

- `RealtimeClient` handles `CriticalData` and `CriticalUnavailable` (dropping stale revisions and
  messages for another Level or World), decodes the built-in payloads with the generated codecs
  into §11.1 types (heights `(baseMm + h · stepMm) / 1000`, positions `/ 1000`, yaw `mdeg · π /
  180000`) and Game payloads with the descriptors registered through the Game protocol
  (`registerGameProtocol`, M10 §12.1; unknown tag: TAE8119 once per tag, output kept as `game`
  with `data: undefined`).
- Decoding failures (sizes not matching `samples²` etc.) are TAE8119; the Chunk is not applied.
- The net Plugin registers the `criticalData` Resource (an implementation of `CriticalDataStore`),
  cleared on Room leave and Level change; it is present offline (empty).
- `RealtimeClient` gains `sendCriticalParams(level, setting | null): Promise<{ ok, code, revision }>`
  (resolves on `CriticalParamsResult`; rejects with TAE8120 after 10 s or when the Room is left).
- `packages/net/src/testing/` (fake realtime server) gains `sendCriticalData(chunk, outputs)` and
  encoders for the built-in payloads, so TS tests never need C#.
- A protocol fixture pair for `CriticalData` with all three built-in payloads is part of the M09
  QA-06 fixtures; a C# round-trip test decodes the same bytes.

---

## 12. Dressing: procgen and render (PROC-10)

### 12.1 `terrainDressing@1` (cosmetic Generator, `output: "mesh"`, in `SHIPPED_GENERATORS`)

| Param       | Kind              | Default                                                                        | Meaning                                                                |
| ----------- | ----------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| `source`    | string            | `""`                                                                           | critical step id of a terrain output (`""`: the first terrain output)  |
| `materials` | record of strings | `{ grass: "felt-grass", soil: "soil", sand: "warm-paper", rock: "warm-gray" }` | Palette Slot per material name; unknown names use `felt-grass`         |
| `skirt`     | number, m         | 1.5                                                                            | depth of the edge skirts below the lowest edge sample                  |
| `bevel`     | number, 0..1      | 0.35                                                                           | blend width between materials as a fraction of a cell (splat softness) |
| `step`      | integer 1..4      | 1                                                                              | sample stride (2 = a quarter of the triangles, for low Quality)        |

Builds from `input.critical[source]` a grid mesh centred on the Chunk centre (the Level Recipe
Entity's origin, §13.1): vertices at the samples, smooth normals from central differences, one
Palette Slot per vertex from its material, splat by splitting the cells whose corners differ into
the two Palette Slots along the `bevel` line (vertex colors only, no texture), and skirts on all
four edges (vertical quads down to `min edge height − skirt`, `soil` slot). Material Family
`felt` (M11). Without terrain input it fails with TAE7917.

### 12.2 Critical input in `runRecipe` (M11 §6.4 additions)

- `RecipeInput.critical` is typed `Readonly<Record<string, CriticalOutputData>>` (by step id).
- A critical step whose id is in `input.critical` is skipped (its output is the input); one that is
  missing still fails with TAE7909 (M11).
- When `input.critical` holds a terrain output, every point a scatter step outputs gets
  `y = terrainHeightAt(...)` at its x, z (the Recipe Entity is centred on the Chunk, so local x, z
  - 32 m are Chunk-local). Points outside the terrain are dropped.
- When it holds placements, each object with a proxy adds an avoid circle (proxy footprint radius
  - 0.25 m, TUNED `CRITICAL_AVOID_MARGIN`); when it holds a layout, every wall cell adds an avoid
    rect and, with `avoidLayout` (below), every walkable cell too.
- New `decorScatter@1` param `onLayout`: `"any"` (default), `"avoid"` (no points on walkable
  layout cells), `"only"` (points only on walkable cells). Adding a param with a default keeps the
  Generator Version (M11 rule: params with defaults are additive).

### 12.3 `criticalInput` Component (`packages/procgen/src/critical/critical_input_component.ts`)

Runtime only (`authored: false`, `persist: false`), version 1:
`{ chunkX: integer, chunkZ: integer, revision: integer }`. Marks an Entity whose `recipe` runs
with that Chunk's Critical Data as `input.critical`, and a runtime Kit Grid built from a layout.

### 12.4 Render (`recipe_content.ts`)

For an Entity with `recipe` and `criticalInput`: the job input's `critical` is the Chunk's outputs
from the `criticalData` Resource (by step id); no Chunk data yet → the Entity is skipped (no job);
a change of `criticalInput.revision` regenerates like a Component change (M11 §11.1). The job
sends the typed arrays as transferables (copies, so the store keeps its own). Instancing and Static
Batches are unchanged.

### 12.5 Level Recipe checks (client)

When a Level with `settings.recipe` loads, the engine resolves the Recipe in `recipes`: unknown
name TAE7918 (logged, nothing dressed); an override key whose step or param does not exist in the
Recipe (cosmetic steps: Generator schema; critical steps: unchecked client-side) TAE7919 (warn,
override ignored).

---

## 13. Engine: runtime Entities, colliders, holding, `game.critical` (PHY-21, PHY-23)

### 13.1 `engine.criticalContent` (System, `postRender` before `engine.kitColliders`, runs in Edit Mode and Play)

Each Frame it compares `criticalData.revision` and the current Level's recipe setting with what it
built (allocation-free when nothing changed, a `test:alloc` gate). For the Level's Chunk with
Critical Data of revision r it (re)builds, as runtime Entities named `critical <kind>` (no `uid`,
removed on Level switch and before each rebuild):

| Entity                                       | Components                                                                                                                                                                                                  |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Level Recipe Entity                          | `transform` at the Chunk centre (y 0); `recipe { recipe: setting.name, seed: setting.seed, overrides: cosmetic overrides only, size: { x: 64, y: 64 }, avoid: "none" }`; `criticalInput`                    |
| Terrain collider                             | `transform` at the Chunk centre; `rigidBody { type: "fixed" }`; `collider` from `heightfieldFromTerrain` (§13.2)                                                                                            |
| Object (per object with a proxy or a recipe) | `transform` (Chunk origin + position, yaw); with a recipe: `recipe { recipe, seed: variantSeed(setting.seed, recipe, variantSeed % 4) }`; with a proxy: `rigidBody fixed` + `collider` from `proxyCollider` |
| Wall colliders                               | `rigidBody fixed` + box `collider`s from `wallBoxes` (wall cells merged into row runs, full cell footprint, height `wallHeight`, base `floorY`)                                                             |
| Layout Kit Grids                             | one `kitGrid` for `floorKit` (floor, corridor, door cells) and one for `wallKit` (wall cells) on the `xz` plane at the layout origin and `floorY`, plus `criticalInput`                                     |

- Spawn points (type `spawnPoint`) get no Entity; the engine exposes them (§13.5).
- Visual Recipes that are unknown log TAE7918 once per name and are skipped (collider kept).
- Edit Mode: the Entities are hidden from the hierarchy and not selectable, as Kit Grid collider
  Entities are (M11 §12.5); render's editor pick of generated content is unchanged.

### 13.2 Physics builders (`packages/physics/src/critical/`, pure, exported from `@toyart/physics`)

```ts
/** collider data with a heightfield of the terrain: rows = columns = samples, size { 64, 1, 64 }. */
export function heightfieldFromTerrain(
  terrain: TerrainField,
  options?: { stride?: number },
): ColliderData;
/** box: full size; sphere: radius; capsule: radius and full height (cylinder + caps). none: null. */
export function proxyCollider(proxy: ProxyShapeData): ColliderData | null;
/** Wall cells merged greedily along x per row; boxes in Chunk-local metres (centre, size). */
export function wallBoxes(
  layout: LayoutGrid,
): readonly { readonly center: Vec3; readonly size: Vec3 }[];
```

Heightfield orientation matches §11.1 (rows z, columns x, centred on the Entity): a test drops a
ray at every 7th sample and hits `terrainHeightAt` within 1 mm.

### 13.3 Kit Grid colliders

`engine.kitColliders` skips every `kitGrid` Entity that has `criticalInput` (layout walls collide
through `wallBoxes` only). Invariant 6 test: changing `wallKit`, a cosmetic override or a visual
Recipe leaves the physics collider list (`__toyart.physics.colliders()` or the engine test seam)
unchanged.

### 13.4 Holding and lifting

- From Level start until the Level's Critical Data (revision ≥ 1) is applied and its collider
  Entities have bodies (the Tick after they were built), every Entity with `characterController`
  that the client owns or simulates is **held**: its position is kept at its spawn (or current)
  position and its velocity zeroed each Tick. Holding ends at once on `CriticalUnavailable`
  (TAE9021 warning) and after `CRITICAL_HOLD_TIMEOUT_MS` (10 s, TUNED) with TAE9022.
- After a regeneration, each held-or-owned character whose feet are below the new terrain height
  at its x, z (more than 0.05 m) is moved up to the surface + 0.05 m with the physics teleport
  (M02), so nobody ends up inside the ground.
- Levels without critical steps never hold.

### 13.5 `game.critical` (`GameCriticalFacade`)

```ts
export interface GameCriticalFacade {
  /** The Level's Critical Data, or undefined (offline, not yet arrived, no Level Recipe). */
  current(): CriticalChunk | undefined;
  /** World-space terrain height; undefined without terrain at x, z. */
  heightAt(x: number, z: number): number | undefined;
  /** Spawn points (World space), in id order. */
  spawnPoints(): readonly { readonly position: Vec3; readonly yaw: number }[];
  /** Resolves when the Level's Critical Data is applied and its colliders exist (or it is unavailable). */
  whenReady(): Promise<void>;
  /** Preview a Level Recipe setting in the Room (editor). Rejects offline with TAE9023. */
  preview(
    setting: LevelRecipeSetting | null,
  ): Promise<{ readonly ok: boolean; readonly code: string; readonly revision: number }>;
  stats(): {
    readonly revision: number;
    readonly objects: number;
    readonly colliders: number;
    readonly held: number;
    readonly lastApplyMs: number;
  };
}
```

Automation (`window.__toyart`, dev and automation builds): `critical.current()` (as JSON-safe
summary: revision, recipe, output kinds, object count, a height sample grid of 9 × 9),
`critical.heightAt(x, z)`, `critical.stats()`, `critical.whenReady()`, `critical.preview(setting)`,
`critical.colliders()` (the runtime colliders as `{ kind, center, size }`, sorted).

### 13.6 Offline

A Level with a Recipe that has critical steps and no Room (or a Room that never sends Critical
Data within the hold timeout) logs TAE9021 once per Level load: "Level `x` uses Critical
Generators; run it through the Game server (`deno task dev`)". The Level Recipe Entity is only
created with Critical Data, so nothing of the Level Recipe is dressed offline, cosmetic steps
included.

---

## 14. Editor: the Generation section (EDT-11)

`packages/editor/src/generation/`, a section of the Level settings panel (M08 §13.2):

- **Recipe**: a select of the Recipes in `recipes` that have steps (step Recipes), plus "None";
  a **seed** number field with a reroll button. Each change is one `setLevelSettingsCommand`
  (undoable, saved with the Level as usual).
- **Override rows** per step, grouped by step id:
  - cosmetic steps: the M11 override rows (`override_rows.ts`) from the Generator registry schema;
  - critical steps: rows built from the critical catalog (`GET /api/critical-generators`, fetched
    once per session through the editor host's authenticated HTTP; kinds integer and number as
    sliders with min and max, boolean, enum, string; `json` params are not shown); without a
    server the section shows TAE9612 and the critical rows are read-only.
    A row shows the effective value (override, else step param, else default) and a reset button.
- **Live preview**: every change of the Recipe, the seed or a critical override also calls the
  editor host seam `host.criticalPreview(setting)` (wired by the engine to
  `game.critical.preview`), throttled to one call per 100 ms while a slider is dragged (the server
  debounces 300 ms). Cosmetic overrides only update the working Level settings, which the engine
  applies to the Level Recipe Entity's `recipe.overrides` at once (local, instant).
- On Save the preview is not ended explicitly: the saved document's new revision ends it on the
  server (§10.4). On Revert or Undo back to the document's setting the editor sends
  `criticalPreview(null)`.
- The Problems panel lists TAE7918/TAE7919 for the Level's Recipe.

The working Level settings reach the engine through the existing path that applies Level settings
changes in Edit Mode (the same that applies `settings.style`); the engine's `criticalContent`
reads the working setting.

---

## 15. Apps, template and CI

### 15.1 Sandbox

- Recipe `apps/sandbox/content/recipes/yard.sample.recipe.json` (Asset ID `recipe.yard-sample`):
  steps `terrain` (critical `terrain@1`, amplitude 3, featureSize 40), `maze` (critical `layout@1`,
  16 × 16 cells of 2 m, roomCount 5, flatten target), `objects` (critical `placements@1`, ground
  `terrain`, layout `maze`, trees `tree.round-oak` capsule r 0.35 h 3 × [6, 10] outside, rocks
  `rock.pebble` sphere r 0.5 × [6, 10] outside, chests box 0.8 × 0.6 × 0.5 × 3 in rooms, spawns 4),
  `ground` (cosmetic `terrainDressing@1`), `grass` (cosmetic `decorScatter@1` with felt tufts and
  flowers, `onLayout: "avoid"`). The `terrain` step flattens under `maze`, so `maze` comes first.
  Generator Preset names used must exist (M11 shipped presets; the integrator picks the closest
  shipped names).
- Level `apps/sandbox/content/levels/critical-yard.level.json` (Asset ID `level.critical-yard`,
  Chunk (0, 0)), `settings.recipe = { name: "yard.sample", seed: 7, overrides: {} }`, a Player
  Character Prefab, no authored spawn point (spawns come from Critical Data), camera rig
  `thirdPerson`.
- `apps/sandbox/e2e/critical.e2e.ts` (DevHost; shard `critical`): §18.1 rows 4–5 and the Demo.

### 15.2 Template (dogfooding)

- `templates/content/toyart-game/client/content/recipes/yard.dungeon.recipe.json` (terrain +
  layout + placements + dressing, like the sandbox's) and `client/content/levels/yard.level.json`
  (Asset ID `level.yard`). The playroom stays the start Level.
- `tools/template/template_smoke.ts` `--mode run` additionally opens `/?level=level.yard`, waits
  for `__toyart.critical.whenReady()`, walks the Player Character forward for 2 s with automation
  input and checks: revision ≥ 1, at least one tree or rock collider, the character's y within
  0.3 m of `critical.heightAt` (**exit criterion 4**). The check is a `template_smoke_checks.ts`
  function with a unit test.

### 15.3 CI (`.github/workflows/ci.yml`)

- `dotnet` matrix: `os: [ubuntu-latest, ubuntu-24.04-arm, windows-latest]` (format and pack stay
  on `ubuntu-latest` only: the conditions use `matrix.os == 'ubuntu-latest'` instead of
  `runner.os == 'Linux'`).
- New e2e shard `critical` (`TOYART_E2E_ONLY=critical`), added to `e2e_shards_test.ts`'s list.
- Every job stays ≤ 10 minutes.

---

## 16. Errors

Seed stage writes these into the catalogs and `docs/errors.md` (title, cause, fix):

| Code    | Side    | Title                                | When                                                                                    |
| ------- | ------- | ------------------------------------ | --------------------------------------------------------------------------------------- |
| TAE7304 | world   | Level Recipe not supported (retired) | retired in M12: `settings.recipe` is supported                                          |
| TAE7312 | world   | Invalid Level Recipe setting         | §5.1 format problems                                                                    |
| TAE7917 | procgen | Terrain input missing                | `terrainDressing` without a terrain output                                              |
| TAE7918 | procgen | Unknown Level Recipe                 | `settings.recipe.name` or an object's visual Recipe is not registered                   |
| TAE7919 | procgen | Unknown Level Recipe override        | an override key names no step or param                                                  |
| TAE8119 | net     | Critical Data not decodable          | a payload's sizes or tag do not decode                                                  |
| TAE8120 | net     | Critical preview failed              | `sendCriticalParams` timed out, was refused or the Room was left                        |
| TAE8942 | server  | Duplicate Critical Generator         | two registrations with one name                                                         |
| TAE8943 | server  | Critical Data type not registered    | `CriticalPayload.From/As` for a type or tag without a formatter                         |
| TAE8944 | server  | Invalid Level Recipe                 | Recipe missing, invalid, version mismatch, unknown Generator, bad params (all problems) |
| TAE8945 | server  | Invalid Critical Data                | validation (§8.4) or payload size failed                                                |
| TAE8946 | server  | Critical Generator failed            | a Generator threw                                                                       |
| TAE8947 | server  | Critical generation timed out        | `StepTimeout` exceeded                                                                  |
| TAE8948 | server  | Not allowed to preview               | `CriticalParams` without Project editor rights                                          |
| TAE8949 | server  | Preview for another Level            | `CriticalParams.level` is not the Room's Level                                          |
| TAE9021 | engine  | Critical Data unavailable            | offline, `CriticalUnavailable`, or no data in time                                      |
| TAE9022 | engine  | Ground hold timed out                | §13.4 timeout                                                                           |
| TAE9023 | engine  | Preview needs a Room                 | `game.critical.preview` offline                                                         |
| TAE9612 | editor  | Critical catalog unavailable         | the catalog fetch failed or no server                                                   |

`errors_catalog_test.ts` keeps catalogs and the doc in sync (M05).

---

## 17. Logging and metrics

- Server log category `ToyArtEngine.Generation`: generation start/finish per Chunk at Debug (step,
  generator, version, cache hit, ms), failures at Error with the TAE code, janitor deletions at
  Information (rows per Generator).
- Metrics (M06 meter `ToyArtEngine`): `toyart.critical.generations` (counter, tags generator, cache
  `hit`/`miss`), `toyart.critical.generation.duration` (histogram ms, tag generator),
  `toyart.critical.queue.length` (observable gauge).
- Client: `game.critical.stats()`; the F2 Network panel shows the Critical Data revision and size
  of the last message.

---

## 18. Tests and exit criteria

### 18.1 Exit criteria → tests

| # | Exit criterion                                                                                       | Test                                                                                                                                                                                                                                                                                    |
| - | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 | Golden hashes per Generator + version + seed on linux-x64 and linux-arm64; change without bump fails | `CriticalGoldenTests` (verify; update refuses a changed hash of an existing version: `CriticalGoldenSetTests`), run by the `dotnet` matrix incl. `ubuntu-24.04-arm`                                                                                                                     |
| 2 | One 65 × 65 terrain Chunk ≤ 20 ms on the CI runner                                                   | `TerrainPerformanceTests`: Release, 3 warm-ups, median of 9 `Generate` calls ≤ 20 ms (Trait `Category=Performance`; runs in every `dotnet test`)                                                                                                                                        |
| 3 | Second request served from cache; a version bump invalidates only its rows                           | `CriticalCacheTests`: two fake Generators counting calls; second `GetAsync` hits; re-register one with version + 1, run the janitor: only its rows gone, other still hits                                                                                                               |
| 4 | Template Level from a layout Recipe playable: walk on terrain, collide with proxies, never cosmetic  | template smoke check (§15.2); sandbox `critical.e2e.ts` "walks and collides"; `critical_content_test.ts` invariant-6 test (§13.3)                                                                                                                                                       |
| 5 | Terrain param in the editor updates all clients ≤ 1 s; cosmetic param instant on the editor only     | `critical.e2e.ts`: two pages in one Room; page A changes `terrain.amplitude` through the Generation section, page B sees the new revision and changed heights within 1 s; a cosmetic override on A regenerates A's grass (generation stats) while B's revision and stats stay unchanged |
| 6 | No Critical Generator logic in `packages/`                                                           | `tools/toolchain/critical_boundary_test.ts` (§9.3)                                                                                                                                                                                                                                      |

### 18.2 Other tests (non-exhaustive, each stream adds its own)

- C#: `Fixed16Tests`, `IntNoiseTests` (continuity across Chunk edges: equal edge heights of
  neighbouring Chunks for 50 seeds), `CriticalParamResolverTests`, `CriticalRecipeSourceTests`,
  `LayoutGeneratorTests` (connectivity: every room reachable via walkable cells; walls enclose),
  `PlacementsGeneratorTests` (spacing, where, on ground, proxies clear of walls), size test
  (terrain payload ≤ 16384 bytes), `CriticalGenerationServiceTests` (in-flight sharing, priorities,
  timeout, failure), `RoomCriticalTests` (join gets CriticalData after RoomJoined; failure gives
  CriticalUnavailable; spawns from objects; preview authorization; debounce folds 5 changes into 1
  regeneration; preview ends on document revision), `DeterminismRulesTests`,
  `CriticalCatalogTests`, `CriticalEndpointTests`, migration test after 0003.
- TS: Level v4 format and migration fixture; `criticalData()` DSL + Game codegen (TS and C#
  output snapshots); net decoding against the fixture bytes; `CriticalDataStore`; `terrainDressing`
  (vertex count, skirts, slots, MeshData validation and hash); `runRecipe` with critical input (y
  on terrain, avoid proxies and walls, `onLayout`); physics builders (ray test); engine
  `critical_content_test.ts` (entities per revision, cleanup on Level switch, hold and lift,
  offline TAE9021); `critical_content_alloc_test.ts` (steady Frames allocate nothing, in
  `test:alloc`); editor Generation section (rows from a catalog fixture, commands, preview
  throttle).

---

## 19. Streams, ADRs, doc updates, terms

### 19.1 Streams

| Stream | Scope                                                                                                                                                                                                  |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Seed   | §2 "Seed stage" list: protocol v3 + codegen, core types, public C# API stubs, Room command records and hooks, options, Component definition, error codes and docs                                      |
| A      | Server framework: registry and DI, params and resolver, Recipe source, math helpers, cache (migration, repository, janitor), service and workers, catalog endpoint, golden set API, metrics            |
| B      | Built-in Generators, validator, golden fixture file, performance and determinism tests, `schemas/critical-generators.json`                                                                             |
| C      | Rooms: `LevelInfo.Recipe`, loading, delivery, spawns, live params (connection authorization, debounce, results), `ICriticalWorld`, Room tests                                                          |
| D      | Client data and dressing: protocol DSL `criticalData()` + Game codegen, net decoding/store/fake server, Level format v4, procgen (`terrainDressing`, `runRecipe` input, `onLayout`), render lookup     |
| E      | Engine and apps: physics builders, `engine.criticalContent`, hold/lift, `game.critical`, automation, kit collider skip, sandbox Level/Recipe/e2e, template Level/Recipe/smoke, CI, boundary test, docs |
| F      | Editor: Generation section, catalog fetch, live preview seam                                                                                                                                           |

Order: Seed, then A ∥ B ∥ C ∥ D ∥ E ∥ F on disjoint files, then integration. B and C code against
the Seed's public C# types; E and F against the core types, the `criticalData` Resource key and the
`game.critical` facade types. Deviations go to `docs/architecture/m12-notes/<stream>.md` and are
folded into "Implementation notes" here at integration.

### 19.2 ADRs

| ADR  | Title                                                                                      |
| ---- | ------------------------------------------------------------------------------------------ |
| 0082 | Critical Generators use integer math and are guarded by golden hashes                      |
| 0083 | Critical Data travels as tagged millimetre payloads and is cached per Chunk and step       |
| 0084 | A Level names one critical Recipe; live edits regenerate through the Room                  |
| 0085 | Clients dress Critical Data with runtime Entities; collision comes from Critical Data only |

### 19.3 Doc updates

New guide `docs/critical-generators.md` (writing a Critical Generator in C#, determinism rules,
golden tests, a Level Recipe, live editing); `server/src/ToyArtEngine.Server/README.md`
(Generation), `packages/procgen/README.md` (`terrainDressing`, critical input), `packages/net/README.md`,
`packages/physics/README.md` (builders), `docs/editor.md` (Generation section),
`docs/game-protocol.md` (`criticalData()`), `docs/multiplayer.md` (Critical Data delivery),
`docs/art-style/asset-authoring.md` (Level Recipes), `docs/features.md` statuses of the 15 IDs,
`docs/architecture/overview.md` (generation hosting, data flow), `CONTEXT.md`, the milestone page,
`AGENTS.md`, the root `README.md` Status (a brief summary, not a changelog),
`templates/content/toyart-game/README.md` and `AGENTS.md` (the `yard` Level).

### 19.4 Terms (CONTEXT.md)

- **Level Recipe**: the Recipe a Level names in `settings.recipe`; its critical steps run on the
  server for the Level's Chunk, its cosmetic steps on every client.
- **Critical Data** (existing term, sharpened): the encoded output of a Level Recipe's critical
  steps for one Chunk, sent in `CriticalData`.
- **Gameplay Object**: a Critical Data object with a type, transform, variant seed, proxy and loot
  table id (PROC-30).
- **Proxy**: the box, sphere or capsule of a Gameplay Object that decides collision, pickup range
  and server checks.
- **Golden Hash**: the recorded SHA-256 of a Critical Generator's output for one version, seed,
  Chunk and params.
- **Live Preview** (of a Level Recipe): Critical parameters a Room uses instead of the saved ones
  until the Level is saved or changed.

---

## 20. Deferred

- Streaming several Chunks, rings and pre-generation ahead of Players beyond the Level's Chunk
  (M13; `CriticalPriority.Ahead` exists for it).
- Edit Layer ops on Critical Data (dug terrain, removed trees: `terrain`/`kitPiece` ops, M13).
- Navigation data from layouts and terrain (M13/M16).
- Server-side movement checks against terrain (Player below ground) beyond `ICriticalWorld`
  queries; loot table contents (GPK, M16).
- Compression of `CriticalData` (permessage-deflate) and LODs of dressed terrain (M13/M18).
- A golden-test project in generated Games (Games may call `CriticalGoldenSet` from their own
  tests).
