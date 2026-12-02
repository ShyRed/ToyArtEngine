# Seed stage notes

- Implementation note (Seed): the built-in Critical Data payload structs (`TerrainData`,
  `LayoutData`, `PlacementData`) are schema structs. `criticalData()` declares a payload struct
  named like the item, and the model adds it to `structs` (it need not be exported on its own). So
  the C# classes are generated into `ToyArtEngine.Protocol` (`Protocol.g.cs`) and the TS interfaces
  and codecs into `protocol.g.ts`, like any struct. The model also lists the items in
  `ProtocolModel.criticalData`, the lock in `criticalData`, and the schema hash includes them only
  when present (Game schemas without any keep their hash).
- Implementation note (Seed): descriptors are named `<Name>Descriptor` on both sides
  (`TerrainDataDescriptor` in `protocol.g.ts` and on `EngineActions` in C#) because the payload type
  already owns the plain name. TS: `CriticalDataDescriptor<T>` (`kind`, `tag`, `name`, `payload`,
  `decode(bytes)`) and `defineCriticalData` in `@toyart/net`. C#: `CriticalDataDescriptor<T>` next
  to the other descriptors in `Gameplay/GameProtocolDescriptors.cs`; `IGameProtocol.Tags` lists
  them with kind `criticalData`. Game codegen already emits the descriptors for a Game schema's
  `criticalData()` items; stream D adds the `AddGameProtocol` registration and output snapshots.
- Implementation note (Seed): `CriticalPayload.From`/`Decode`/`As` use the public static
  `CriticalDataFormats` registry (by type and by tag). The built-in payloads register in its static
  constructor (from `EngineActions`), so `AddToyArtEngine` needs no call. A Game registers its
  types with `CriticalDataFormats.Register(GameProtocol.XDescriptor)`; stream D wires that into
  `AddGameProtocol`. `CriticalPayload.Decode(tag, bytes)` is an addition for the cache.
- Implementation note (Seed): the name `CriticalParams` exists twice: the generated protocol message
  `ToyArtEngine.Protocol.CriticalParams` and the public
  `ToyArtEngine.Server.Generation.Critical.CriticalParams`. Files that import both namespaces use an
  alias (`using CriticalParams = ToyArtEngine.Server.Generation.Critical.CriticalParams;`).
  `RoomCommand.Critical.cs` names the message fully qualified.
- Implementation note (Seed): the math helpers live in the folder `Generation/Critical/Math/` but in
  the namespace `ToyArtEngine.Server.Generation.Critical`: a `...Critical.Math` namespace would
  shadow `System.Math` in every Critical file. `Fixed16.FromInt`, `+`, `-`, `*`, `/`, `Zero`, `One`,
  `OneRaw` and `IntGeometry.DistanceSquared` are implemented; every other math body, and
  `CriticalGoldenSet`, throws `NotImplementedException` for stream A.
- Implementation note (Seed): `CriticalGoldenSet.Update(generators, path)` is an instance method
  that returns the refusals (`IReadOnlyList<string>`), so a test can fail with them.
- Implementation note (Seed): `CriticalParams` has an internal constructor
  `(IReadOnlyDictionary<string, JsonElement> values, string canonical)` for the resolver. Its
  readers throw `KeyNotFoundException` for an undeclared name and `InvalidOperationException` for
  the wrong kind (Generator bugs, reported as TAE8946). `CriticalGenerationContext` has a public
  constructor. `JsonValueText.Of(long | bool | string)` helpers were added.
- Implementation note (Seed): there is no `IGameActionContext` interface in M10; the Rule Handler
  context is the class `GameActionContext`. It gains `ICriticalWorld Critical { get; }` and a second
  constructor `(room, player, serverTick, serverTimeMs, critical, aborted)` (CA1068 keeps the token
  last); the old constructor uses `EmptyCriticalWorld.Instance` (public, revision 0). Stream C
  passes the Room's `ICriticalWorld` where `Room.GameActions.cs` builds the context.
- Implementation note (Seed): CA1720 is suppressed with a justification on
  `CriticalParamKind.Integer`/`String` and `CriticalParams.Integer`/`String` (contract names), as M10
  did for its own contract names.
- Implementation note (Seed): core has no typed `ResourceKey<T>`; Resources are typed by name
  through the `ResourceTypes` map. `criticalDataKey` is the literal `"criticalData"`, and core
  augments `ResourceTypes` with `criticalData: CriticalDataStore`, so `world.resource(criticalDataKey)`
  is typed. Stream D's net Plugin registers the Resource. Core also exports `CRITICAL_CHUNK_SIZE_M`
  (64) and the room type `LayoutRoomData`.
- Implementation note (Seed): `terrainHeightAt` clamps positions outside `[0, 64]` (and NaN) to the
  edge samples; `layoutCellAt` returns `LAYOUT_CELL.empty` outside the grid, and a point on a shared
  cell edge belongs to the cell with the larger index.
- Implementation note (Seed): TAE7304 is retired (template removed, docs heading kept "(retired)",
  listed in `RETIRED` of `errors_catalog_test.ts`), and `resolveLevel` no longer throws for a
  recipe. Until stream D lands Level format v4, the v3 format check still refuses a non-null
  `settings.recipe`, now as TAE7312 ("needs Level format v4"); stream D replaces that check with the
  §5.1 validation. The world factory is `worldErrors.invalidLevelRecipe({ level, problems })`.
- Implementation note (Seed): TS factories added: `procgenErrors.terrainInputMissing({ step,
  source })`, `unknownLevelRecipe({ recipe, candidates })`, `unknownLevelRecipeOverride({ recipe,
  key, reason })`; `realtimeErrors.criticalDataInvalid({ level, stepId, reason })`,
  `criticalPreviewFailed({ level, reason })`; `engineErrors.criticalDataUnavailable({ level, reason
  })`, `groundHoldTimedOut({ level, timeoutMs })`, `previewNeedsRoom({})`;
  `editorErrors.criticalCatalogUnavailable({ reason })`. C# (in
  `Diagnostics/ServerErrors.Generation.cs`, with HTTP statuses): `ServerErrors.DuplicateCriticalGenerator`,
  `CriticalDataTypeNotRegistered`, `InvalidLevelRecipe`, `InvalidCriticalData`,
  `CriticalGeneratorFailed`, `CriticalGenerationTimeout`, `CriticalPreviewForbidden`,
  `CriticalPreviewWrongLevel`. `CriticalGenerationException.From(ToyArtException)` (internal) wraps
  one with its code.
- Implementation note (Seed): Room seams. Commands (`Rooms/RoomCommand.Critical.cs`):
  `CriticalParamsCommand(Player, IRoomClient Client, Protocol.CriticalParams Message)`,
  `CriticalResultCommand(long Serial, string Level, CriticalChunkResult? Result,
  CriticalGenerationException? Error)`, and `CriticalLoadResult(CriticalChunkResult? Result, string?
  ErrorCode, string? ErrorMessage)`, carried by the new optional last parameter
  `LevelLoadedCommand.Critical`. Hooks (`Room.cs`): `ApplyCriticalParams`, `ApplyCriticalResult`,
  `TickCritical` (after `TickPersistence`), `OnLevelLoadedCritical(LevelLoadedCommand, nowMs)`
  (in `ApplyLevelLoaded`, right before each `SwitchWorld`), `OnMemberJoinedCritical` (after
  `OnMemberJoinedPersistence`, in the Tick of `RoomJoined`), `OnMemberLevelStartedCritical` (after a
  member's `LevelStart`) and `OnMemberLeavingCritical`. The loaders (`Room.Start`, the Level switch)
  are unchanged: stream C runs `GetAsync` there before posting `LevelLoadedCommand`.
  `LevelInfo.Recipe` (`LevelRecipe?`, init-only, null for now) and `World/LevelRecipe.cs`
  (`internal sealed record LevelRecipe(string Name, uint Seed, IReadOnlyDictionary<string, string>
  Overrides)`).
- Implementation note (Seed): `GenerationOptions` is in the namespace `ToyArtEngine.Server` like the
  other option classes; validation is `Configuration/GenerationOptionsValidation.cs` (TAE8503 paths
  `Generation:Workers`, `LiveDebounce`, `StepTimeout`, `MaxPayloadBytes`). `MaxPayloadBytes` is
  validated as 1..65536. `Cache` has no rule. Nothing is registered in DI yet: no provider, no
  hosted service, no built-in Generator (streams A and B).
