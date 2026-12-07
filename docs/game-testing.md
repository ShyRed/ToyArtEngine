# Testing a Game

The Game test kit (QA-16, ADR 0107) has two halves:

- **Test World** (`createTestWorld` in `@toyart/engine/testing`) runs a Game's client side
  headless in `deno test`.
- **Room Fixture** (`RoomFixture` in the NuGet package `ToyArtEngine.Testing`) runs the Game's
  server side in-process in any .NET test runner.

Neither needs a browser, a GPU or a network, and both step time by hand, so every run is the same.
The contract is §19 of [architecture/m16-runtime-api.md](architecture/m16-runtime-api.md).

## Test World

```ts
import { assertEquals } from "@std/assert";
import { teleport } from "@toyart/engine";
import { createTestWorld } from "@toyart/engine/testing";
import { gameProject } from "../toyart.project.ts";

Deno.test("touching the coin counts it", async () => {
  const test = await createTestWorld({ project: gameProject, level: "level.meadow-1" });
  try {
    teleport(test.world, test.player(), { x: 4, y: 0.5, z: 0 });
    test.stepSeconds(0.5);
    assertEquals(test.world.resource("kitItems").count("coin"), 1);
    assertEquals(test.events("itemCollected").length, 1);
  } finally {
    await test.dispose();
  }
});
```

`createTestWorld(options)` starts a headless Game (`createGame({ headless: true })`) and resolves
when the Level is ready. It loads the Project's Plugins, Level Scripts, input and Content Folder.
System errors throw instead of being logged.

| Option         | Default            | Meaning                                                               |
| -------------- | ------------------ | --------------------------------------------------------------------- |
| `project`      | none               | the Project Definition: Plugins, Level Scripts, input, Content Folder |
| `plugins`      | none               | extra Plugins                                                         |
| `level`        | the start Level    | a Level Asset ID, a code Level (`defineLevel`) or a key of `levels`   |
| `levels`       | none               | code Levels by name                                                   |
| `seed`         | 1                  | the Game seed                                                         |
| `localPlayers` | 1                  | Local Players joined at start (slots 0 to n − 1)                      |
| `contentRoot`  | the Content Folder | another content folder, resolved against `project.projectUrl`         |

Driving it:

- `step(ticks = 1)` and `stepSeconds(seconds)` advance simulated time (`floor(seconds × tick
  rate)` Ticks).
- `press(action, { slot, ticks })` holds an Action for `ticks` Ticks (default 1) of the next
  steps, with one `pressed` edge. `hold`/`release` keep it held. `axis(name, x, y, slot)` sets an
  Axis until changed. Device input does not exist in a Test World; injecting into a slot that has
  not joined throws TAE9042.
- `player(slot = 0)` is the slot's Player Character, `entity(stableId)` an Entity by Stable ID.
  Both throw TAE9042 when nothing matches. Code Levels have no Stable IDs unless an entry has a
  `uid` Component, so look those Entities up with `world.findByName(name)` or give them a `uid`.
- `events(name)` returns copies of every event of that type since the start (or since
  `clearEvents()`).
- `game` and `world` are the headless Game and its World, for anything else.
- `dispose()` stops the Game. Call it in `finally`.

### Two behaviours to know

1. **Events are captured from the start.** The Test World opens a reader for every registered
   event when it starts, so `events("died")` also returns what happened during the first Tick, before
   the test asked. Use `clearEvents()` to start counting at a point of your choosing.
2. **`step(n)` runs one Frame per Tick.** It calls `game.step(1)` n times, so Frame Systems
   (`preRender` prompts, fades, Hit-Stop timers) run between Ticks as in a browser at the Tick
   rate. `game.step(n)` alone would run n Ticks in one Frame.

### Waiting for loads

Asset loads (a Dialogue document, a Prefab a Spawner preloads) finish on the event loop, not
inside a Tick. A test that waits for one lets the event loop run between Ticks:

```ts
async function stepUntil(test: TestWorld, done: () => boolean, maxTicks: number): Promise<boolean> {
  for (let tick = 0; tick < maxTicks; tick++) {
    if (done()) return true;
    test.step();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return done();
}
```

Each `setTimeout` turn costs a few milliseconds. Long simulations with nothing to load can loop on
`test.step()` alone.

## Room Fixture

```csharp
await using var fixture = await RoomFixture.StartAsync(
    new RoomFixtureOptions { ContentRoot = GameContent.Root, Level = "level.garden" },
    engine => engine
        .AddGameProtocol(GameProtocol.Instance)
        .AddGameActionHandler<OpenGateRequest, OpenGateResult, OpenGateHandler>(GameProtocol.OpenGate));

var ada = fixture.Join("Ada");
var outcome = await fixture.CallAsync(ada, GameProtocol.OpenGate, new OpenGateRequest());
Assert.False(outcome.Ok); // the gate needs the key item
Assert.NotNull(outcome.Error);
```

`ContentRoot` must be an absolute path. A relative one resolves against the process working
directory, which under `dotnet test` is the test binary folder (`Server.Tests/bin/<config>/<tfm>/`),
so `"../client/content"` finds no Level and every fixture fails at start. The templates' test
project writes the absolute path of `client/content/` into its assembly at build time
(`AssemblyMetadata` `ToyGame.ContentRoot` in `Server.Tests/ToyGame.Server.Tests.csproj`), and
`GameContent.Root` (`Server.Tests/GameContent.cs`) reads it.

`RoomFixture.StartAsync(options, addGame)` composes the engine and the Game's own registrations as
the Game server does (the same calls as `Program.cs`), reads content from the Game's Content Folder
and runs the Room on a manual clock with fake clients. There is no networking, so ownership,
delegation, Game Actions, events, Spawners and Flags behave as on a host.

| Member                               | Does                                                                                   |
| ------------------------------------ | -------------------------------------------------------------------------------------- |
| `Join(name, rttMs)`                  | joins a Player and places their Character at the spawn point; the first opens the Room |
| `Tick(n)`, `Advance(time)`           | steps the server; `NowMs` and `ServerTick` follow                                      |
| `CallAsync(player, action, request)` | calls a Game Action and ticks until the answer; errors come back as `GameError`        |
| `player.MoveTo(position)`            | moves the Character as an accepted owned update                                        |
| `player.Events(gameEvent)`           | the Game events that Player received                                                   |
| `player.Owns(netId)`, `player.Owned` | what that Player simulates                                                             |
| `Disconnect(player)`                 | leaves; what they simulated is handed over in that Tick                                |
| `ChangeLevel(level)`                 | changes the Level and ticks until every Player started it; Level-start hooks run       |
| `GenerateAsync(chunk, recipe)`       | runs the Level Recipe's Critical Generators in-process                                 |
| `Room`                               | the `IGameRoom`, for `Flags`, `Transformations`, `Entities` and more                   |

Three things behave as on a real host:

- `player.MoveTo` passes the server's movement check. A move further than one Tick allows (about
  3.6 m at 20 Hz) is corrected and the Character stays where it was, so walk in steps: the
  top-down and Open World starters move 2 m per `MoveTo` with `Advance(TimeSpan.FromMilliseconds(500))`
  between steps.
- An Open World Room loads a Chunk off-thread only once a Player Character stands near it. Tick
  until the Chunk's networked Entities exist (the Open World starter's `Meadow.cs` waits for its
  bell) before you use them.
- The fake clients answer every `LevelChange` with `LevelReady`, so `ChangeLevel` (or a Rule
  Handler that changes Level) reaches `LevelStart` and `IRoomHooks.OnLevelStartedAsync`.

`Persistence = true` keeps Game Worlds and Player Saves in a temporary SQLite database that lives
as long as the fixture; by default nothing persists. `Configure` changes engine options. The
package has no test-framework dependency. Details are in
[server/src/ToyArtEngine.Testing/README.md](../server/src/ToyArtEngine.Testing/README.md).

## Tests in the templates

Every template, the base `toyart-game` and the three Starter Templates, comes with tests on both
sides:

- `client/src/*_test.ts`: headless tests, run with `deno task test` in `client/`. The Starter
  Templates use `createTestWorld` for their own rules.
- `Server.Tests/`: an xUnit v3 project that references the Server project and
  `ToyArtEngine.Testing`, with `RoomFixture` tests of the Game's Rule Handlers. Run it with
  `dotnet test`. The solution lists it. The test packages (`xunit.v3`, `Microsoft.NET.Test.Sdk`,
  `xunit.runner.visualstudio`) are pinned in their `PackageReference`s in
  `Server.Tests/ToyGame.Server.Tests.csproj`, at the versions the engine tests itself with; the
  Game's `Directory.Packages.props` only turns central package management off. To update one,
  change its `Version` in that project file.

`deno task template:smoke` builds and tests a generated Game of each template in CI.

## The engine's own examples

Every Example in `apps/examples/` has a headless test next to it that uses `createTestWorld` (see
[gameplay-kit.md](gameplay-kit.md#examples)). They are short and show one rule each, so they make
good starting points for a Game's own tests.
