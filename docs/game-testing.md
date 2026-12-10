# Testing a Game

The Game test kit (QA-16, ADR 0107) has two halves:

- **Test World** (`createTestWorld` in `@toyart/engine/testing`) runs a Game's client side
  headless in `deno test`.
- **Room Fixture** (`RoomFixture` in the NuGet package `ToyArtEngine.Testing`) runs the Game's
  server side in-process in any .NET test runner.

Neither needs a browser, a GPU or a network, and both step time by hand, so every run is the same.
Since M24 both halves also test network logic headless (QA-25): a **Test Room**
(`createTestRoom`) puts several Test Worlds in one Room of a fake realtime server, and a Room
Fixture Player can get a seeded delay line. The contracts are §19 of
[architecture/m16-runtime-api.md](architecture/m16-runtime-api.md) and §3.6 and §6 of
[architecture/m24-runtime-api.md](architecture/m24-runtime-api.md).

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
- `await settle(options?)` steps until the engine has no pending work (see [Settle](#settle)).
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

### Settle

When the test only needs "everything the engine started has finished", `settle()` does the loop
for you:

```ts
test.press("interact");
const report = await test.settle(); // Asset loads, generation, Toy Figures, ... are done
```

Every asynchronous piece of engine work sits in a Work Queue of the Game's Work Queue Registry
(`test.game.work`; [performance.md](performance.md#settle-and-pending-work)). A headless Game has
no running loop, so `settle()` steps one Tick for each quiet Frame and lets the event loop run in
between, until no queue has pending work for `quietFrames` (default 2) Ticks in a row. It resolves
with the Settle Report (`settled`, `waitedMs`, `rounds`, `waitedFor`, `pending`).

| Option        | Default     | Meaning                                                |
| ------------- | ----------- | ------------------------------------------------------ |
| `maxTicks`    | 600         | the most Ticks it steps                                |
| `timeoutMs`   | 60 000      | wall-clock limit                                       |
| `queues`      | every queue | only these queues (an unknown name fails with TAE1205) |
| `quietFrames` | 2           | quiet Ticks in a row before it resolves                |

When it does not settle within `maxTicks` or the timeout, it fails with **TAE9051** and names the
queues that were still pending. Settling steps Ticks, so the simulation moves on while it waits:
settle before the part a test measures, not in the middle of it.

`settle()` steps a Tick only for a quiet Frame. While a queue is pending it awaits that queue's
`whenIdle()` and steps nothing, so a queue that moves forward only on Ticks (counted down by a
System) waits for the timeout and fails with "0 Ticks stepped". Step such work with `test.step()`
before `settle()`, or finish it outside the Tick.

A Plugin with its own asynchronous work (a request to its own service, a worker job) can make
`settle()` wait for it: create a queue with `createCountedQueue(name)` from `@toyart/engine`, call
`started()` and `finished()` around the work, and register it in the `workQueues` Resource (or
`game.work.register(queue)`).

## Test Room

A Test Room tests the client side of networking without a browser, a server process or the wall
clock: interpolation of Remote Copies, prediction of the own Player Character, resume after a
drop, Ownership Transfer (of Level Entities spawned on the fake server, see
[Networked Level Entities](#networked-level-entities)).

```ts
import { assert } from "@std/assert";
import { createTestRoom } from "@toyart/engine/testing";

Deno.test("A's own Player Character moves at once under 120 ms and 5 % loss", async () => {
  const room = await createTestRoom({
    world: { project: gameProject, level: "level.meadow-1" },
    network: { latencyMs: 120, lossPercent: 5 },
  });
  try {
    const [a] = room.clients;
    await room.step(30); // clocks synced, both standing
    const own = a.player();
    const before = a.world.get(own)!.transform.position.x;
    a.axis("move", 1, 0);
    await room.step(1); // one server Tick: three client Ticks at 60 Hz
    assert(a.world.get(own)!.transform.position.x > before); // predicted, not waiting for the server
  } finally {
    await room.dispose();
  }
});
```

`createTestRoom(options)` starts `clients` headless Games (1 to 8, default 2) with the Test World
options in `world`, signs each in as its own guest on a fake Game server and quick joins the Room
of its Level, and resolves once every client is in that one Room. One fake clock drives the fake
realtime server, every fake socket and every client's realtime clock, so nothing on the network
path reads `performance.now()` or `Date.now()` and every run is the same.

| Option       | Default | Meaning                                                        |
| ------------ | ------- | -------------------------------------------------------------- |
| `clients`    | 2       | headless client Games, 1–8                                     |
| `world`      | `{}`    | `createTestWorld` options for every client                     |
| `network`    | none    | one `NetworkConditions` for all, or a list with one per client |
| `tickRateHz` | 20      | the server Tick rate                                           |

| Member                           | Does                                                                                                         |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `clients`                        | the clients' Test Worlds, in join order                                                                      |
| `server`                         | the fake realtime server (`FakeRealtimeServer` of `@toyart/net/testing`)                                     |
| `await step(ticks = 1)`          | runs server Ticks: in each, every client steps its own Ticks at their times, then the server sends Snapshots |
| `setNetwork(client, conditions)` | changes one client's latency, jitter and loss from the next message on; the seed's sequence continues        |
| `dropConnection(client)`         | closes that client's socket as a lost connection; it resumes (M09 resume) on the next steps                  |
| `await dispose()`                | stops every client                                                                                           |

A wrong `clients`, `tickRateHz`, `step(ticks)` or client index throws `RangeError`.

### Networked Level Entities

The fake realtime server does not read the Level: it hosts only the Players' Characters. The
real server binds a Level's networked Entities when the Room opens (M10); in a Test Room a test
spawns the server's copy of each one it needs with the same Stable ID, then steps so the clients
bind it. Without that step `requestOwnership` on a Level Entity is never granted.

```ts
import { netTransformAt } from "@toyart/net/testing";

const crate = "my-crate"; // the Stable ID of a networked Entity in the clients' Level
room.server.rooms[0].spawn({
  stableId: crate,
  networked: { delegated: false, transferable: true },
  transform: netTransformAt({ x: 2, y: 0.5, z: 3 }),
});
await room.step(5); // every client binds it; the server owns it
const [a] = room.clients;
const granted = a.game.room.requestOwnership(a.entity(crate));
await room.step(5);
assert(await granted);
```

### Network conditions

`NetworkConditions` set one client's link, applied both ways:

| Field         | Default | Meaning                                                    |
| ------------- | ------- | ---------------------------------------------------------- |
| `latencyMs`   | 0       | one way                                                    |
| `jitterMs`    | 0       | a uniform extra of 0 to `jitterMs` per message             |
| `lossPercent` | 0       | percent of messages that stall for one retransmit (200 ms) |
| `seed`        | 0x7e7   | the seed of the jitter and loss draws                      |

A WebSocket delivers in order, and so does the simulation: a lost message is not dropped, it
arrives 200 ms late and every later message waits behind it (head-of-line). Messages are never
reordered. The same seed gives the same delays on every run; give each client its own seed when
their links should differ.

### The fakes: `@toyart/net/testing`

The fakes behind a Test Room are the sub-export `@toyart/net/testing`, for tests that drive a
realtime client directly: `createFakeRealtimeClock` (`now`, `wallClock`, `timers`,
`await advance(ms)`), `createFakeRealtimeServer` (handshake, Rooms, `tick()` for Snapshots,
ownership, Game Actions, Edit ops, Critical Data, Open World Chunks; `drop(playerId)` closes one
Player's socket for a resume), `createFakeRealtimeRig` (the three together), `createFakeServer`
(the HTTP API: guest sign-in, sessions, settings, Project documents) and `netTransformAt` (an
Entity's transform on the fake server). Like `@toyart/engine/testing`, it is for tests only:
`check:bundle` fails a production build that contains a Test World, a fake server or the fake
clock (each carries a marker string).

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

| Member                                                  | Does                                                                                   |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `Join(name, rttMs, network)`                            | joins a Player and places their Character at the spawn point; the first opens the Room |
| `player.Received<T>()`, `player.ReceivedTick<T>(where)` | what reached that Player through its link, and at which server Tick                    |
| `Tick(n)`, `Advance(time)`                              | steps the server; `NowMs` and `ServerTick` follow                                      |
| `CallAsync(player, action, request)`                    | calls a Game Action and ticks until the answer; errors come back as `GameError`        |
| `player.MoveTo(position)`                               | walks the Character there in accepted steps (one Tick each)                            |
| `player.Events(gameEvent)`                              | the Game events that Player received                                                   |
| `player.Owns(netId)`, `player.Owned`                    | what that Player simulates                                                             |
| `Disconnect(player)`                                    | leaves; what they simulated is handed over in that Tick                                |
| `ChangeLevel(level)`                                    | changes the Level and ticks until every Player started it; Level-start hooks run       |
| `GenerateAsync(chunk, recipe)`                          | runs the Level Recipe's Critical Generators in-process                                 |
| `Room`                                                  | the `IGameRoom`, for `Flags`, `Transformations`, `Entities` and more                   |

Three things behave as on a real host:

- `player.MoveTo` passes the server's movement check: it walks in a straight line in steps within
  one Tick's speed allowance (about 3.6 m at 20 Hz), one Tick per step, and throws
  InvalidOperationException when the Room corrects a step.
- An Open World Room loads a Chunk off-thread only once a Player Character stands near it. Tick
  until the Chunk's networked Entities exist (the Open World starter's `Meadow.cs` waits for its
  bell) before you use them.
- The fake clients answer every `LevelChange` with `LevelReady`, so `ChangeLevel` (or a Rule
  Handler that changes Level) reaches `LevelStart` and `IRoomHooks.OnLevelStartedAsync`.

### Network conditions in a Room Fixture

`Join(name, network: new NetworkConditions(...))` gives that Player's fake client a seeded delay
line both ways on the fixture clock (`NowMs`), with the same model as the TS Test Room:

```csharp
var ada = fixture.Join("Ada");
var ben = fixture.Join("Ben");
var slow = fixture.Join("Slow", network: new NetworkConditions(LatencyMs: 100));

var actionTick = fixture.ServerTick;
await fixture.CallAsync(ada, GameProtocol.PlacePiece, new PlacePieceRequest { /* ... */ });
fixture.Tick(4);

static bool IsEdit(EditOps message) => !message.Full && message.Ops.Length > 0;
Assert.InRange(ben.ReceivedTick<EditOps>(IsEdit)!.Value, actionTick, actionTick + 2);
Assert.Equal(ben.ReceivedTick<EditOps>(IsEdit) + 2, slow.ReceivedTick<EditOps>(IsEdit)); // 100 ms later
```

- `NetworkConditions(LatencyMs, JitterMs, LossPercent, Seed)`, all optional: a message is
  delivered at `now + latency + jitter × r`, plus `NetworkConditions.LossRetransmitMs` (200 ms)
  when it is lost, and never before an earlier one. Nothing is dropped or reordered. `Seed`
  defaults to 0x7e7, the TS default.
- `player.Received<T>()` lists the messages of type `T` delivered so far, in order;
  `player.ReceivedTick<T>(where)` is the server Tick at which the first match arrived (the first
  Tick at or after its delivery time; `null` before then). A Player without conditions receives
  everything in the Tick that sent it.
- The Player's own traffic goes through the line too: `MoveTo` and the first placement in `Join`,
  RTT reports, `CallAsync` (which waits for the delivered answer) and the `LevelReady` answer.
  `Join` ticks until the Room has its update; `MoveTo` sends each step only once the Room applied
  the one before, so jitter and loss never bunch steps into one Tick.
- `player.Events(gameEvent)` and the other members keep reading what the Room sent, without the
  delay, as before.

Judge timing on the server Tick this way rather than on the wall clock: a check such as "the
other Player sees the edit within 2 server Ticks" is then the same on every machine.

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
