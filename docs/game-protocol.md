# Game protocols, Game Actions and Rule Handlers

A Game talks to its own Game server in its own words: **Game Actions** (a client asks, a C# **Rule
Handler** decides), **Game events** (the server tells clients), **Entity messages** (one client
tells whoever owns an Entity), **data tables** (item lists and other typed rows both sides read) and
**server-visible Components** (Components the C# code may read). A Game declares all of them in one
file, `protocol/schema.ts`; `deno task codegen` writes the TypeScript for the client and the C# for
the server, so neither side writes encoding code by hand. Terms follow
[CONTEXT.md](../CONTEXT.md); the binding API is the
[M10 runtime API contract](architecture/m10-runtime-api.md) (§4, §8, §9), the reasons are ADRs
[0072](adr/0072-game-protocols-travel-as-tagged-payloads.md) (tagged payloads) and
[0073](adr/0073-rule-handlers-run-on-the-room-thread.md) (Rule Handlers on the Room thread). Rooms,
ownership and Saves are in [multiplayer.md](multiplayer.md).

## How it fits together

```mermaid
sequenceDiagram
  participant C as Client (game.actions)
  participant R as Server Room (Room thread)
  participant H as Rule Handler (C#)
  C->>R: GameAction (requestId, tag 10001, payload)
  R->>R: decode envelope and payload, rate, cooldown, pending limit
  R->>H: HandleAsync(context, CollectMarbleRequest)
  H->>R: change inventory, Edit Layers, send events
  H-->>R: Success(result) or Failure(GameError)
  R->>C: GameActionResult (ok, payload or error code + key + params)
  R-->>C: GameEvent MarbleCollected (to every member)
```

- Game traffic rides inside five engine messages (`GameAction`, `GameActionResult`, `GameEvent`,
  `EntityMessage`, `EntityMessageDelivery`) as a **Game tag** plus payload bytes. The server checks
  the envelope with the usual limits (64 KB, depth 12) before any Game code sees a payload, and the
  payload is decoded with the same limits by generated code.
- Engine tags are 1–9999; a Game's tags are 10000 and up. The engine's own built-in actions
  (`ChangeLevel`, `SaveNow`, `InventoryMove`, `InventoryDiscard`) use engine tags 100–199.
- The Game protocol has its own `protocolVersion` and lock, independent of the engine protocol.

## The schema: `protocol/schema.ts`

The schema lives at the Game's root, next to `Server/` and `client/`, and uses the same DSL as the
engine's protocol ([`@toyart/protocol`](../packages/protocol/README.md)):

```ts
// protocol/schema.ts
import { dataTable, entityMessage, gameAction, gameEvent, struct, t } from "@toyart/protocol";

export const protocolVersion = 1;

export const ItemDef = struct("ItemDef", "One item a Player can carry.", {
  id: t.string(64),
  nameKey: t.string(128),
  maxStack: t.int32({ min: 1, max: 999 }),
});
export const items = dataTable("items", "Every item of the Game.", ItemDef, { key: "id" });

export const CollectMarble = gameAction(10001, "CollectMarble", "Pick up a marble.", {
  request: { stableId: t.string(128) },
  result: { itemId: t.string(64), count: t.int32({ min: 0 }) },
  errors: {
    notInReach: { code: "TOY1001", key: "game.errors.notInReach" },
    gone: { code: "TOY1002", key: "game.errors.alreadyCollected" },
  },
});

export const DropMarble = gameAction(10002, "DropMarble", "Drop one marble at your feet.", {
  request: {},
  result: { stableId: t.string(128) },
  errors: { empty: { code: "TOY1003", key: "game.errors.noMarbles" } },
});

export const Bump = entityMessage(10100, "Bump", "Push a toy car or box.", {
  x: "float32",
  z: "float32",
});

export const MarbleCollected = gameEvent(10200, "MarbleCollected", "Someone got a marble.", {
  playerName: t.string(64),
  total: t.int32(),
});
```

| Builder                                        | Declares                                                                                     |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `struct`, `enumType`                           | Shared types, exactly as in the engine schema                                                |
| `gameAction(tag, name, doc, spec)`             | A request (`<Name>Request`), a result (`<Name>Result`) and the errors its handler may answer |
| `gameEvent(tag, name, doc, fields)`            | A server push (`<Name>Event`)                                                                |
| `entityMessage(tag, name, doc, fields)`        | A message to an Entity's Owner (`<Name>Message`)                                             |
| `dataTable(name, doc, row, { key, assetId? })` | A typed table read from `content/tables/<kebab-name>.table.json`                             |
| `serverComponent(name, doc, fields)`           | A Component the server may read (see below)                                                  |

Rules; codegen lists every broken one in one [TAE8202](errors.md#tae8202):

- Tags are integers from 10000 to 2147483647, unique across actions, events and Entity messages.
- `message(...)` is engine-only and refused in a Game schema.
- Game error names are camelCase; a `code` has 1–16 characters (use your own prefix, such as
  `TOY1001`, never `TAE`), a `key` 1–128.
- A data table's name is camelCase, its key a string field of the row, its Asset ID
  `table.<kebab-name>` (the default).
- **Append only.** Once a tag is committed, its name and fields stay. Adding fields at the end,
  new items and new enum values is compatible; anything else needs a higher `protocolVersion`.
  The lock `protocol/protocol.lock.json` records what was released, and codegen refuses a breaking
  change at the same version ([TAE8201](errors.md#tae8201)). Clients and servers of one Game are
  built together, so a higher version simply ships with the next release.
- **No runtime version check.** The `Hello` handshake compares only the engine protocol; the
  server never compares the Game protocol's `protocolVersion` or `schemaHash` with the client's.
  A client still open from an older release (an open tab, a cached bundle) keeps sending the old
  layout: a changed field type fails to decode (TAE8920), but a reorder or rename between fields
  of the same type is read silently. The lock protects the release, not a running client, so after
  a breaking release make Players reload (the embedded client is served with the new server).

### Critical Data (`criticalData`)

A Game's own Critical Generator output is declared like a struct, with a tag of 10000 and up:

```ts
export const OreVeinsData = criticalData(10400, "OreVeinsData", "Ore nodes of one Chunk.", {
  nodes: t.array(OreNode, 256),
});
```

Codegen emits the C# record and a `CriticalDataDescriptor` on both sides
(`OreVeinsDataDescriptor`); the server registers it for `CriticalPayload.From`/`As`. On the client,
register the descriptor once with `game.room.realtime?.registerCriticalData(OreVeinsDataDescriptor)`
(it returns a function that unregisters it); outputs then decode into
`{ kind: "game", tag, name, data }`, while an unregistered tag logs TAE8119 once and keeps
`data: undefined`. The engine's own payloads
(`TerrainData` 200, `LayoutData` 201, `PlacementData` 202) use tags 200–299. Writing the Generator:
[critical-generators.md](critical-generators.md).

## Codegen

In a Game, run from `client/`:

```sh
deno task codegen         # writes the generated files and the lock
deno task codegen:check   # compares only; exits 1 when a file is stale (CI, before commit)
```

Both tasks run the engine's CLI, shipped by Client Sync like every engine package:

```sh
deno run --allow-read --allow-write .toyart/engine/protocol/game_codegen.ts \
  --schema ../protocol/schema.ts --ts src/generated --cs ../Server/Generated \
  --namespace MyGame.Server.Generated --lock ../protocol/protocol.lock.json [--check]
```

| File                                      | Contents                                                                                                                                                                                                                                                                        |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `client/src/generated/game_protocol.g.ts` | `protocolVersion`, `schemaHash`, the TS types, one descriptor per action, event, Entity message and table (`CollectMarble`, `MarbleCollected`, `Bump`, `itemsTable`), `<Name>Errors`, one `<Struct>Codec` per struct                                                            |
| `Server/Generated/GameProtocol.g.cs`      | `sealed partial` records (PascalCase, `init`), enums, `GameProtocol : IGameProtocol` with `GameProtocol.Instance`, static descriptors (`GameProtocol.CollectMarble`, `GameProtocol.ItemsTable`, `GameProtocol.CollectMarbleErrors.NotInReach`), explicit read and write methods |
| `protocol/protocol.lock.json`             | The released tags, names and fields                                                                                                                                                                                                                                             |

Commit all three; never edit them by hand. The C# uses `MessagePackReader`/`MessagePackWriter`
and `Utf8JsonReader` directly: no reflection, no source generator, safe for Native AOT. A limit
breach while decoding throws the same `ProtocolMessageException` as the engine codec.

## Game Actions on the client

```ts
import { GameActionError } from "@toyart/engine";
import { CollectMarble } from "./generated/game_protocol.g.ts";

try {
  const result = await game.actions.call(CollectMarble, { stableId: "marble-3" });
  hud.showCount(result.count);
} catch (error) {
  if (error instanceof GameActionError) {
    toast(game.actions.localize(error)); // "Too far away", from the String Table key
    if (error.gameError.code === "TOY1002") removeMarbleLocally("marble-3");
  } else throw error;
}
```

| Member                                       | Meaning                                                                   |
| -------------------------------------------- | ------------------------------------------------------------------------- |
| `call(action, request, { timeoutMs? })`      | Sends the action, resolves with the decoded result                        |
| `pending`                                    | Actions waiting for an answer; `onChange(listener)` fires when it changes |
| `onEvent(event, (payload, serverTick) => …)` | Game events of that descriptor; returns an unsubscribe function           |
| `localize(error)`                            | The error's String Table text with its parameters (fallbacks below)       |

`call` rejects with:

| Code                         | When                                                                             |
| ---------------------------- | -------------------------------------------------------------------------------- |
| [TAE8112](errors.md#tae8112) | The server answered `ok: false`; `error.gameError` holds `code`, `key`, `params` |
| [TAE8113](errors.md#tae8113) | No answer within `timeoutMs` (default 15 s)                                      |
| [TAE8111](errors.md#tae8111) | Not connected (`game.room.status` is `"offline"`)                                |
| [TAE8114](errors.md#tae8114) | The request or the result does not fit its codec                                 |

Connected but outside a Room (before the first join, or after leaving), the server answers
`ok: false`, so `call` rejects with TAE8112 whose `gameError.code` is
[TAE8919](errors.md#tae8919) (key `engine.errors.notInRoom`), not with TAE8111.

A lost connection rejects pending actions like any other Room request. A Game that also runs
offline keeps its own local path (the template counts marbles locally while
`game.room.status` is `"offline"`) and uses Game Actions when in a Room.

Headless clients and bots use the same calls on `@toyart/net`'s `RealtimeClient`:
`client.callAction(CollectMarble, request)`, `client.onEvent(MarbleCollected, handler)`.

## Rule Handlers on the server

A Rule Handler is a class that implements `IGameActionHandler<TRequest, TResult>` for one action:

```csharp
using MyGame.Server.Generated;
using ToyArtEngine.Server.Gameplay;

public sealed class CollectMarbleHandler : IGameActionHandler<CollectMarbleRequest, CollectMarbleResult>
{
    private const double Reach = 1.5;

    public ValueTask<GameActionOutcome<CollectMarbleResult>> HandleAsync(
        GameActionContext context, CollectMarbleRequest request) =>
        ValueTask.FromResult(Collect(context, request));

    private static GameActionOutcome<CollectMarbleResult> Collect(
        GameActionContext context, CollectMarbleRequest request)
    {
        var room = context.Room;
        if (!room.Entities.TryGetByStableId(request.StableId, out var marble))
        {
            return GameError.From(GameProtocol.CollectMarbleErrors.Gone);
        }
        if (context.Player.CharacterPosition is not { } position || position.DistanceTo(marble.Position) > Reach)
        {
            return GameError.From(GameProtocol.CollectMarbleErrors.NotInReach, ("reach", "1.5"));
        }

        room.Edits.Remove(request.StableId);
        context.Player.Inventory.Add("marble", 1);
        var total = context.Player.Inventory.Count("marble");
        room.SendEvent(GameProtocol.MarbleCollected,
            new MarbleCollectedEvent { PlayerName = context.Player.DisplayName, Total = total });
        return new CollectMarbleResult { ItemId = "marble", Count = total };
    }
}
```

Register the protocol and the handler in `Server/Program.cs`:

```csharp
builder.AddToyArtEngine()
    .UseEmbeddedClient(typeof(Program).Assembly)
    .AddGameProtocol(GameProtocol.Instance)
    .AddDataTable(GameProtocol.ItemsTable)
    .AddGameActionHandler<CollectMarbleRequest, CollectMarbleResult, CollectMarbleHandler>(
        GameProtocol.CollectMarble, options => options.Cooldown = TimeSpan.FromMilliseconds(200));
```

- **Outcome.** Return a result (implicit conversion, or `GameActionOutcome<T>.Success`) or a
  `GameError` (implicit, or `Failure`). `GameError.From(def, ("name", "value"), …)` builds one from
  a declared error; `.With(name, value)` adds a parameter.
- **Context.** `context.Room` (`IGameRoom`: Players, Entities, Edit Layers, tables, `SendEvent`,
  `ChangeLevelAsync`), `context.Player` (`IRoomPlayer`: id, Account id, display name, RTT, Player
  Character Net Id and position, `Inventory`, `Data`), `ServerTick` and `ServerTimeMs` when the
  action started, and `Aborted`, cancelled at the timeout or when the Room closes.
- **Player data.** `context.Player.Data.Set(key, codec, value)` stores any generated struct (by its
  `<Struct>Codec`) in the Player save; `TryGet` and `Remove` read and delete it.
- **Lifetime.** Handlers come from DI, resolved once per Room. They are singletons by default, so
  keep no per-request state in fields. For one instance per Room, register the handler type as
  scoped yourself (`builder.Services.AddScoped<CollectMarbleHandler>()`) before
  `AddGameActionHandler`; each Room gets its own scope.

### Engine checks before a handler runs (SEC-08)

| Check                                                                     | Answer                                                      |
| ------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Not in a Room                                                             | [TAE8919](errors.md#tae8919), key `engine.errors.notInRoom` |
| No handler for the tag                                                    | TAE8919, key `engine.errors.unknownAction`                  |
| More than `Realtime:MaxPendingActionsPerPlayer` (8) pending               | [TAE8924](errors.md#tae8924)                                |
| `Cooldown` (default none) or `MaxPerSecond` (default 10) exceeded         | [TAE8921](errors.md#tae8921)                                |
| `RequirePlacedCharacter` (default true) and the Player Character unplaced | TAE8921                                                     |
| The payload does not decode                                               | [TAE8920](errors.md#tae8920)                                |

`GameActionOptions` (the `configure` callback) sets `Cooldown`, `MaxPerSecond` and
`RequirePlacedCharacter` per action and Player. The M09 speed and teleport checks on owned updates
stay as they are. For preconditions inside a handler use `context.Player.CharacterPosition`,
`context.Room.Entities.Near(position, radius)` and `RoomEntityInfo.Position.DistanceTo(...)`.

### The Room thread

Each Room changes its state on one thread, its tick loop, and Rule Handlers run there too. That is
what makes a handler simple: while it runs, nothing else changes the Room.

- `HandleAsync` starts on the Room thread. Read and change the Room, inventories, Edit Layers and
  Player data directly; no locks.
- `await` is allowed. The Room installs a `SynchronizationContext`, so the code after an `await`
  runs on the Room thread again, in a later Tick. **Check your preconditions again after an
  `await`**: other actions and updates may have run in between.
- Never use `ConfigureAwait(false)` and never hand Room objects to `Task.Run` or another thread.
  Touching Room state off the Room thread is a programming error; in Development the APIs throw
  ("not on the Room thread", [TAE8923](errors.md#tae8923)).
- Never block (`.Result`, `.Wait()`, `Thread.Sleep`): the Room stops ticking for every Player, and
  a continuation that needs the Room thread can never run.
- Slow work (an HTTP call, a query in your own store) is fine as long as it is awaited and honours
  `context.Aborted`. A handler that has not finished after `Realtime:GameActionTimeout` (10 s)
  answers [TAE8922](errors.md#tae8922); its later result is ignored.
- A thrown exception answers [TAE8923](errors.md#tae8923) and is logged with the action, the Player
  and the exception. Expected failures are `GameError`s, never exceptions.
- The engine never touches SQLite on the Room thread, and handlers should not either: persistent
  state goes through the inventory, `Player.Data` and Edit Layers, which the persistence writer
  saves ([multiplayer.md](multiplayer.md#persistence-game-worlds-and-saves)).

### Startup validation

`MapToyArtEngine` checks the registrations and stops the host with one
[TAE8925](errors.md#tae8925) listing every problem: two handlers for one tag, a handler for a tag
no registered protocol defines, a Game protocol with a tag below 10000, two protocols sharing a
tag, a registered data table that is missing from the content or does not parse (with the row index
and field).

## Errors, codes and String Table keys

A failure never carries display text. It carries a stable **code** (for code and logs), a String
Table **key** and string **parameters**, and the client localizes it in the Player's language
(UI-08):

```json
{
  "type": "stringTable",
  "formatVersion": 1,
  "id": "data.strings-en",
  "locale": "en",
  "strings": {
    "game.errors.alreadyCollected": "Someone was faster.",
    "game.errors.noMarbles": "You have no marbles.",
    "game.errors.notInReach": "Get closer (within {reach} m)."
  }
}
```

`game.actions.localize(error)` formats the key with the parameters. When the key is missing, the
engine falls back to its own English text for engine keys (`engine.errors.*`, `engine.inventory.*`)
and to the code otherwise.

The engine's own Game errors use these keys:

| Code                         | Key                                                      |
| ---------------------------- | -------------------------------------------------------- |
| [TAE8919](errors.md#tae8919) | `engine.errors.notInRoom`, `engine.errors.unknownAction` |
| [TAE8920](errors.md#tae8920) | `engine.errors.gamePayloadMalformed`                     |
| [TAE8921](errors.md#tae8921) | `engine.errors.gameActionRefused`                        |
| [TAE8922](errors.md#tae8922) | `engine.errors.gameActionTimeout`                        |
| [TAE8923](errors.md#tae8923) | `engine.errors.gameActionFailed`                         |
| [TAE8924](errors.md#tae8924) | `engine.errors.tooManyPendingActions`                    |
| [TAE8932](errors.md#tae8932) | `engine.errors.levelChangeRefused`                       |
| [TAE8933](errors.md#tae8933) | `engine.inventory.invalidSlot`                           |
| [TAE8934](errors.md#tae8934) | `engine.inventory.notEnough`                             |
| [TAE8935](errors.md#tae8935) | `engine.inventory.full`                                  |
| [TAE8936](errors.md#tae8936) | `engine.errors.unknownItem`                              |

## Data tables

A data table is a list of typed rows both sides read: items, enemies, loot, recipes. The schema
declares its row struct and key; the rows live in the Content Folder as a Data Document:

```json
{
  "type": "table",
  "formatVersion": 1,
  "id": "table.items",
  "table": "items",
  "rows": [{ "id": "marble", "maxStack": 99, "nameKey": "items.marble" }]
}
```

- File: `content/tables/<kebab-name>.table.json`, canonical JSON. `deno task assets:import` adds it
  to the Asset Manifest as an Asset of kind `dataTable`.
- Client: `const items = await game.tables.get(itemsTable)` loads the Asset, checks every row
  against the row struct and answers a `ReadonlyMap` by key (cached per Asset). Problems reject
  with [TAE8118](errors.md#tae8118), listing each one.
- Server: `AddDataTable(GameProtocol.ItemsTable)` reads the table at startup from the Project
  content (the Project store first, then the served client's manifest). A missing table or a bad
  row stops startup ([TAE8925](errors.md#tae8925)). Handlers read it with
  `context.Room.Tables.Get(GameProtocol.ItemsTable)` (a dictionary by key). The server's copy is the
  one that counts.

## Server-visible Components

The server stores replicated Components as opaque blobs it never decodes
([multiplayer.md](multiplayer.md#what-replicates)). When a Rule Handler must read one, declare it:

```ts
export const windUp = serverComponent("windUp", "Spring tension a handler checks.", {
  tension: "float32",
  wound: "bool",
});
```

The name must equal the Component's name. Fields may be `bool`, integers, floats, strings and
`optional` of those (the forms whose saved encoding is fixed); unknown keys in the blob are skipped.
Codegen writes `WindUpComponentData` and `GameProtocol.WindUpComponent`, and a handler reads the
Owner's last accepted value:

```csharp
if (room.Entities.TryReadComponent(target.NetId, GameProtocol.WindUpComponent, out var windUp) && windUp.Wound)
{
    // …
}
```

Reading is all a handler can do in M10; it cannot write a server-visible Component.

## Entity messages

An Entity message goes to whichever client owns an Entity (NET-26): damage, a push, an interaction.
The sender does not need to know who that is.

```ts
// sender: push a box someone else may own
game.room.sendEntityMessage(box, Bump, { x: 2, z: 0 });

// every client registers what it does when it owns the target
game.room.onEntityMessage(Bump, (world, entity, payload, fromPlayerId) => {
  pushBody(world, entity, payload.x, payload.z);
});
```

- The server routes the message to the Owner's connection in the Tick it applies it, before that
  Tick's Snapshot, in the order the Room applied the messages. A message to an Entity the sender
  owns itself is delivered locally in the next `net.receive`, without a round trip.
- Handlers run inside the Tick (`net.receive`) with the World and the bound Entity; deliveries for
  Entities this client has not bound are dropped.
- Messages to an unknown Net Id, or to an Entity whose Owner is the server (0) or not connected, are
  dropped ([TAE8931](errors.md#tae8931), debug log and metric).

The server may check a message first:

```csharp
public sealed class BumpHandler : IEntityMessageHandler<BumpMessage>
{
    public EntityMessageVerdict Handle(EntityMessageContext context, BumpMessage message) =>
        Math.Sqrt(message.X * message.X + message.Z * message.Z) > 5
            ? EntityMessageVerdict.Drop
            : EntityMessageVerdict.Deliver;
}
// Program.cs
builder.AddToyArtEngine().AddEntityMessageHandler<BumpMessage, BumpHandler>(GameProtocol.Bump);
```

`Deliver` forwards it, `Drop` discards it, `Consumed` means the handler acted on it itself (for
example it changed server state) and nothing is forwarded. The handler runs on the Room thread and
is synchronous. A Game tag without a handler is forwarded without the server decoding it.

## Inventory

Every Player in a Room has an inventory the server owns (GPK-08): `Inventory:Slots` slots (24),
each an item id and a count, part of the Player save.

| `IInventory` member                  | Effect                                                                                                |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `Add(itemId, count)`                 | Fills existing stacks, then empty slots; `Overflow` is what did not fit                               |
| `Remove(itemId, count)`              | All or nothing: `Removed` is 0 when fewer are held                                                    |
| `RemoveAt(slot, count)`              | From one slot; a `GameError` on failure                                                               |
| `Move(from, to, count)`              | Move, stack (same item, up to its max), split (part of a stack), swap (different items, whole stacks) |
| `Count(itemId)`, `Slots`, `Revision` | Read the state                                                                                        |

- An `IItemCatalog` says which items exist and their stack size. The default accepts every
  non-empty id of up to 64 characters with `Inventory:DefaultMaxStack` (99). Register your own,
  typically backed by your items table, with `AddItemCatalog<ItemCatalog>()`.
- Every change sends the Player the event `InventoryChanged{revision, slots}` at the end of the Tick
  (at most one per Tick); the whole inventory is sent on join.
- Client: `game.room.inventory` mirrors it (`slots`, `revision`, `count(itemId)`, `onChange`), and
  `move(from, to, count)` and `discard(slot, count)` call the built-in actions. Offline the slots are
  empty and the methods reject with TAE8111.

## Built-in actions and events

The engine declares these in its own schema; their descriptors are exported by `@toyart/net` (TS)
and `ToyArtEngine.Server.Gameplay.EngineActions` (C#). No registration is needed.

| Tag | Name                       | Who may call                                                            | Effect                                                                                    |
| --- | -------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| 100 | `ChangeLevel`              | per `Realtime:LevelChange`: `Host` (default), `AnyPlayer`, `ServerOnly` | Starts a Level change with a ready check ([multiplayer.md](multiplayer.md#level-changes)) |
| 101 | `SaveNow`                  | any Player, once per 5 s                                                | Writes this Player's save and the Game World's changes, answers after the commit          |
| 110 | `InventoryMove`            | the Player, on its own inventory                                        | `IInventory.Move`                                                                         |
| 111 | `InventoryDiscard`         | the Player, on its own inventory                                        | `IInventory.RemoveAt`                                                                     |
| 150 | `Saved` (event)            | sent by the server                                                      | After a `SaveNow` commit: `savedAtMs`                                                     |
| 151 | `InventoryChanged` (event) | sent by the server                                                      | The whole inventory after a change                                                        |

On the client, `game.room.changeLevel(level)`, `game.room.saveNow()` and the inventory view call
them; a Rule Handler changes the Level with `context.Room.ChangeLevelAsync(level)`.

## Room hooks

`AddRoomHooks<THooks>()` registers an `IRoomHooks` (any number): `OnPlayerJoinedAsync`,
`OnPlayerLeftAsync` and `OnLevelStartedAsync`, each optional and run on the Room thread with the
same rules as a Rule Handler, for example to grant starter items or reset round state.

## Testing

- **Codegen.** Run `deno task codegen:check` in CI so a schema change without regenerated files
  fails the build; `deno task template:smoke` does this for the template.
- **Rule Handlers.** `RoomFixture` from the NuGet package `ToyArtEngine.Testing` (QA-16) runs
  the Game's Room in-process without networking: `Join` a Player, `CallAsync` a Game Action and
  read the outcome and the Player's events, with Ticks stepped by the test. Every template has a
  `Server.Tests` project that uses it. In the engine repository, `RoomTestKit` (`server/tests/`)
  does the same for the engine's own tests. See [game-testing.md](game-testing.md).
- **Client code.** Offline paths run headless with `createTestWorld` from
  `@toyart/engine/testing` (or `createGame({ headless: true })`, as the base template's
  `game_test.ts` does).
