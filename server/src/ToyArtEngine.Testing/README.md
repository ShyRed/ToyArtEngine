# ToyArtEngine.Testing

The C# half of the ToyArtEngine Game test kit (QA-16, ADR 0107). `RoomFixture` runs a Game's Room
in-process: the engine and the Game's own registrations composed as its server composes them,
content read from the Game's Content Folder, a manual clock and fake clients. There is no
networking, so ownership, delegation, Game Actions, events, Spawners and Flags run exactly as in a
host, and a test decides when every Tick happens. The package has no test-framework dependency; use
it with xUnit, NUnit, MSTest or anything else.

```csharp
await using var fixture = await RoomFixture.StartAsync(
    new RoomFixtureOptions { ContentRoot = GameContent.Root, Level = "level.yard" },
    engine => engine
        .AddGameProtocol(GameProtocol.Instance)
        .AddGameActionHandler<CollectMarbleRequest, CollectMarbleResult, CollectMarbleHandler>(GameProtocol.CollectMarble));

var ada = fixture.Join("Ada");                 // placed at the Level's spawn point
var outcome = await fixture.CallAsync(ada, GameProtocol.CollectMarble, new CollectMarbleRequest { StableId = "m-1" });
var collected = ada.Events(GameProtocol.MarbleCollected);

fixture.Advance(TimeSpan.FromSeconds(2));       // 40 Ticks at 20 Hz
fixture.Disconnect(ada);                        // what Ada simulated is handed over in this Tick
var chunk = await fixture.GenerateAsync(new ChunkKey(0, 0)); // the Level Recipe's Critical Generators
```

`ContentRoot` must be absolute: a relative path resolves against the test binary folder under
`dotnet test`. The templates' `GameContent.Root` (`Server.Tests/GameContent.cs`) reads the absolute
path that the build writes into the `ToyGame.ContentRoot` `AssemblyMetadata`.

- `Join` ticks until the Room answers, reports the Player's RTT and places its Player Character
  with a first owned update. The first `Join` opens the Room; `Room` throws before that.
- `CallAsync` ticks until the result arrives and returns the outcome the client received (errors
  as `GameError`, never as exceptions).
- `ChangeLevel(level)` changes the Room's Level as a Rule Handler would; the fake clients answer
  `LevelChange` with `LevelReady`, so it ticks until every connected Player received `LevelStart`
  (`IRoomHooks.OnLevelStartedAsync` runs) and places each Character at its new spawn point.
- `player.MoveTo` sends owned updates the server checks like real ones. It walks in a straight
  line in steps within one Tick's speed allowance (about 3.6 m at 20 Hz), one Tick per step, so a
  long move lets Tick time pass. On a Player with `NetworkConditions` it sends each step only once
  the Room applied the one before, so jitter and loss never bunch steps. When the Room corrects a step (a move beyond
  `Validation:MaxAltitude`, for one) it throws `InvalidOperationException` instead of leaving the
  Character behind without a word.
- An Open World Room loads a Chunk off-thread once a Player Character stands near it: tick (or
  `Advance`) until the Chunk's networked Entities exist before using them.
- `Persistence = true` persists Game Worlds and Player saves in a fresh SQLite database that lives
  as long as the fixture; the default persists nothing.
- `Configure` changes any engine option after the fixture's defaults.
- `Join(name, network: new NetworkConditions(LatencyMs: 80, JitterMs: 20, LossPercent: 5))` gives
  the Player's link a seeded delay line both ways on the fixture clock (a lost message stalls the
  ones behind it for 200 ms; nothing is dropped or reordered). `player.Received<T>()` lists what
  arrived so far and `player.ReceivedTick<T>(where)` the server Tick at which the first match
  arrived; the Player's own moves, RTT reports and Game Actions reach the Room after the delay too.
  Without `network` every message arrives at once, as before.

The guide is `docs/game-testing.md`; the contracts are §19.2 of `docs/architecture/m16-runtime-api.md`
and §6.3 of `docs/architecture/m24-runtime-api.md`.
