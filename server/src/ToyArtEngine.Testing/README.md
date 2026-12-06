# ToyArtEngine.Testing

The C# half of the ToyArtEngine Game test kit (QA-16, ADR 0107). `RoomFixture` runs a Game's Room
in-process: the engine and the Game's own registrations composed as its server composes them,
content read from the Game's Content Folder, a manual clock and fake clients. There is no
networking, so ownership, delegation, Game Actions, events, Spawners and Flags run exactly as in a
host, and a test decides when every Tick happens. The package has no test-framework dependency; use
it with xUnit, NUnit, MSTest or anything else.

```csharp
await using var fixture = await RoomFixture.StartAsync(
    new RoomFixtureOptions { ContentRoot = "../client/content", Level = "level.yard" },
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

- `Join` ticks until the Room answers, reports the Player's RTT and places its Player Character
  with a first owned update. The first `Join` opens the Room; `Room` throws before that.
- `CallAsync` ticks until the result arrives and returns the outcome the client received (errors
  as `GameError`, never as exceptions).
- `Persistence = true` persists Game Worlds and Player saves in a fresh SQLite database that lives
  as long as the fixture; the default persists nothing.
- `Configure` changes any engine option after the fixture's defaults.

The guide is `docs/game-testing.md`; the contract is §19.2 of `docs/architecture/m16-runtime-api.md`.
