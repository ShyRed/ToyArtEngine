# Stream C notes (Rooms)

- Implementation note (C): the Room cannot tell whether a Level Recipe has critical steps, because
  reading Recipes is stream A's internal `ICriticalRecipeSource`. So the Room asks
  `ICriticalDataProvider` whenever `LevelInfo.Recipe` is set. A result with no outputs counts as
  "no critical steps": the Room keeps no state and sends nothing (§10.1).
- Implementation note (C): the step count is unknown before generation, so a Level load waits at
  most `Generation:StepTimeout` × 16 (`Room.MaxCriticalSteps`, the `CriticalData.outputs` limit).
  A timeout gives `CriticalUnavailable` with TAE8947. When no `ICriticalDataProvider` is
  registered, a Level with a Level Recipe gets `CriticalUnavailable` with TAE8944.
- Implementation note (C): a `settings.recipe` that breaks the format rules is reported as a Level
  problem (TAE8918, `LevelDocumentParser.Problems`) and `LevelInfo.Recipe` stays null, so the Level
  plays without Critical Data. The rules live in `World/LevelRecipeReader.cs`, which also reads a
  preview's `LevelRecipeSetting`. Override values are stored as canonical JSON text (JavaScript
  number text, `JSON.stringify` strings, `true`/`false`).
- Implementation note (C): `LevelInfo` gains `DocumentRevision` (init-only, "" for a code Level).
  To end a preview on a saved document without I/O on the Room thread, a Room with an active
  preview reads the Level document's revision off its thread every second
  (`Room.CriticalDocumentCheckIntervalMs`). The result comes back as a new command,
  `CriticalDocumentCheckedCommand(Level, Activation, DocumentRevision)`, in
  `RoomCommand.Critical.cs`, with one new `case` in `Room.Apply` (`Room.cs`). A changed revision
  ends the preview silently and nothing is regenerated.
- Implementation note (C): when the Level changes, requests still waiting for a regeneration are
  answered `CriticalParamsResult{ok: false, code: "TAE8949"}`, a running regeneration is cancelled,
  and its late result is ignored (the request serial moves on).
- Implementation note (C): a failed regeneration answers its requesters with the failure code and
  sends nothing to members: the previous Critical Data stays (§10.4).
- Implementation note (C): a member that was disconnected during a regeneration gets the current
  `CriticalData` in the first Tick after it is back (`RoomMember.CriticalDelivery`). Members still
  loading a new Level get it after their `LevelStart` (§10.2).
- Implementation note (C): `CriticalParams` sent from outside a Room is refused with TAE8948, the
  same code as a missing editor right. The permission check is the new DI singleton
  `Realtime/CriticalPreviewPermission.cs`. It reads the Account's roles and the Project member role
  for every request. `RealtimeHub` gets it as one new constructor parameter, and
  `RealtimeServices` registers it.
- Implementation note (C): `Realtime:MaxMessageBytes` limits only what clients send (M09 §9.2).
  Messages from the server have no frame limit, so the contract's "≤ 16 × 64 KB is below it" does
  not hold for the default of 65,536. The tests check two things instead:
  - the largest `CriticalData` a Room can build (16 × 65,536-byte payloads) validates and encodes;
  - a `CriticalParams` with 256 short overrides fits within `MaxMessageBytes`.

  A `CriticalParams` close to its schema maximum (256 overrides of 1 KB of JSON) is larger than
  the default limit. The connection closes it with 1009 (TAE8904), like any other client message
  that is too large. The editor (stream F) should keep previews small.
- Implementation note (C): a `spawnPoint` object's yaw becomes a rotation about +Y,
  `(0, sin(yaw/2), 0, cos(yaw/2))`. Objects are taken in step order, then id order.
- Implementation note (C): the server runs the new files below. Besides
  `Room.Critical*.cs` / `RoomMember.Critical.cs`, they are:
  - `Rooms/RoomCriticalWorld.cs`: the `ICriticalWorld` of one revision;
  - `Rooms/CriticalRoomsLog.cs`: log messages;
  - `World/LevelRecipeReader.cs`;
  - `Realtime/RealtimeConnection.Critical.cs`;
  - `Realtime/CriticalPreviewPermission.cs`.
- Implementation note (C): minimal edits outside the stream's files:
  - `RoomSettings` gains `CriticalLiveDebounceMs` and `CriticalStepTimeoutMs`, both from
    `ToyArt:Generation`.
  - `Room.LevelLoading.cs` `Start()` and `Room.LevelSwitch.cs` `StartLevelLoad` run the critical
    load next to the Game World load.
  - `Room.Spawns.cs` `PlaceCharacter` falls back to `TryPlaceAtCriticalSpawn`.
  - `Room.GameActions.cs` passes `CriticalWorld` to `GameActionContext`.
  - `RealtimeConnection.cs` gets the `CriticalParams` dispatch case.
- Implementation note (C): the tests are in `server/tests/ToyArtEngine.Server.Tests/Rooms/Critical/`.
  Their namespace is `ToyArtEngine.Server.Tests.RoomCritical`, because a
  `ToyArtEngine.Server.Tests.Rooms` namespace would hide `Rooms.Player`, which existing test kits
  use. They use their own fake `ICriticalDataProvider` (`CriticalRoomKit.cs`).
