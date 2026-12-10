# Multiplayer and Rooms

A browser Game that reaches its Game server joins a **Room** on its own: one running Level that
every Player in it shares. Each client simulates its own Player Character at once and sends its
state; the server checks the state and passes it on; every other client shows a **Remote Copy**
that moves smoothly 100 ms behind. Single-player is the same code path with a private one-Player
Room. Terms follow [CONTEXT.md](../CONTEXT.md); the binding API is the
[M09 runtime API contract](architecture/m09-runtime-api.md) and, for ownership, Networked Entities,
Interest Management, persistence and the Level flow, the
[M10 contract](architecture/m10-runtime-api.md); the reasons are ADRs
[0068](adr/0068-typed-messagepack-codec-and-a-protocol-lock.md) to
[0076](adr/0076-interest-management-by-chunk-rings.md). Game Actions, Rule Handlers, data tables
and inventories are in [game-protocol.md](game-protocol.md).

## How it works

```mermaid
sequenceDiagram
  participant A as Tab A
  participant S as Game server
  participant B as Tab B
  A->>S: Hello, then QuickJoin "level.tabletop"
  B->>S: Hello, then QuickJoin "level.tabletop"
  Note over S: both land in the same Room
  loop 20 times a second
    A->>S: Owned Update (Player Character A)
    S->>B: Snapshot (what changed since the last one)
    B->>B: move the Remote Copy of A
  end
```

- The client opens one **Realtime Connection**, a WebSocket at `/ws` of the Game server. The first
  message carries the Access Token of the signed-in Account (guests included); the server answers
  with a Player id and a **Resume Token**.
- Each Room runs a 20 Hz tick loop. Every Tick, each client sends one **Owned Update** for the
  Entities it owns (its Player Character and any Networked Entity it holds or simulates), and the
  server sends each client a **Snapshot** with what changed near its Player Character since the
  last one it sent that client.
- The server never simulates physics. It drops updates for Entities the sender does not own and
  answers an implausible update (too fast, a jump too far, too high) with a **Correction** that
  carries the last accepted state.
- A dropped connection reconnects on its own (after 1, 2, 4, 8 and 16 s, then every 30 s) and,
  within 60 s, takes its Player back in the same Room.

## Turning it on and off

Nothing to do for the common case: `multiplayer.mode` defaults to `"auto"` in browser Games. Once
the session restore reached the Game server, the engine connects and quick joins the current Level.
Without a server (`deno task dev:vite`, a static host) the Game runs offline: `game.room.status` is
`"offline"` and one information line is logged. Headless Games default to `"off"`.

Options go in the Project Definition or in `createGame`; the `createGame` value wins key by key:

```ts
export const project = defineProject({
  name: "toy-game",
  projectUrl: import.meta.url,
  plugins: [gamePlugin],
  multiplayer: {
    mode: "auto", // "off": never connect
    join: "quick", // "manual": the Game calls game.room.* itself
    playerPrefab: "prefab.windup-player",
    replicate: ["toyBadge"], // added to the default ["characterState"]
    remoteStrip: ["fallRespawn"], // also removed from Remote Copies
  },
});
```

| Option                 | Default            | Meaning                                                                                  |
| ---------------------- | ------------------ | ---------------------------------------------------------------------------------------- |
| `mode`                 | `"auto"` (browser) | `"auto"` connects once the Game server answered; `"off"` never connects                  |
| `join`                 | `"quick"`          | `"quick"`: join `#join=CODE` from the URL, else quick join the current Level; `"manual"` |
| `encoding`             | `"msgpack"`        | `"json"` starts in the JSON debug mode (Development servers only)                        |
| `playerPrefab`         | none               | Prefab reported for the Player Character when it has no `prefabInstance`                 |
| `replicate`            | `[]`               | Replicated Component names besides `transform` and `characterState`                      |
| `remoteStrip`          | `[]`               | Components removed from Remote Copies, besides the defaults (see below)                  |
| `spawnRemote`          | built in           | `(world, spawn) => EntityId`: build Remote Copies yourself                               |
| `screens`              | engine Screens     | Replace connection Screens with your own (`{ roomFull: myRoomFullScreen }`), or `false`  |
| `interpolationDelayMs` | `100`              | How far behind the server Remote Copies are shown                                        |
| `extrapolationLimitMs` | `250`              | How long a Remote Copy keeps moving by its last velocity when Snapshots are late         |
| `networkedStrip`       | `[]`               | Components removed from Networked Entities while another Owner simulates them            |
| `serverNotices`        | `"toast"`          | `"toast"`: each Server Notice as a toast; `"none"`: only `game.room.onNotice`            |

## Rooms: `game.room`

`game.room` is the Game's view of its Room:

```ts
game.room.status; // "offline" | "idle" | "connecting" | "connected" | "reconnecting" | "closed"
game.room.info; // { roomId, joinCode, level, players, maxPlayers, isPrivate } or null
game.room.playerId; // this connection's Player id, or null

const rooms = await game.room.list(); // open public Rooms, most Players first
const room = await game.room.create({ isPrivate: true }); // Level: the current one
await game.room.join({ joinCode: room.joinCode });
await game.room.quickJoin(); // the fullest open public Room of the current Level, or a new one
await game.room.leave();
const off = game.room.onChange((room) => console.log(room.status, room.info?.joinCode));

// since M10
game.room.inviteLink(); // "<origin><path>#join=CODE", or null outside a Room
game.room.worldId; // the Game World id of the Room, or null
game.room.isHost; // this Player may change the Level (with the default policy)
await game.room.changeLevel("level.attic"); // every Player moves, after a ready check
await game.room.saveNow(); // write this Player's save and the Game World now
await game.room.requestOwnership(box); // true when granted
game.room.inventory.count("marble"); // the server-owned inventory
```

- A **Join Code** has 4 characters (letters and digits without look-alikes) and is
  case-insensitive. Share a Room as a link with the fragment `#join=CODE`
  (`game.room.inviteLink()`, see [Invite links](#invite-links)): with `join: "quick"` the Game
  joins that Room instead of quick joining.
- The current Level, the default of `create` and `quickJoin`, is named by its Level key: a Level
  Asset ID as it is, a code Level name in kebab case (`platformerCourse` joins
  `platformer-course`). `game.room.info.level` carries that key.
- A Room holds up to `ToyArt:MaxPlayersPerRoom` Players (default 8). Empty Rooms close after 60 s.
- Requests reject with [TAE8104](errors.md#tae8104) (`details.reason`: `notFound`, `full`,
  `roomLimit`, `singlePlayer`, `invalidLevel`, `timeout` or `connectionLost`), and with
  [TAE8111](errors.md#tae8111) while the status is `"offline"`.
- `game.room.realtime` is the underlying `RealtimeClient` of `@toyart/net` (clock, stats, the
  network simulation, `send` and `on` for raw protocol messages), or null offline.
- The same Account joining a Room twice replaces the older connection
  ([TAE8916](errors.md#tae8916), [TAE8106](errors.md#tae8106) in the older tab).

## What replicates

- **`transform`** of every owned Entity, quantized to 1 mm (Chunk Key plus a Chunk-local offset)
  and a 32-bit rotation, plus the velocity.
- **`characterState`** (grounded, velocity and the other Character Controller state animation and
  feel read), by default.
- **Your Components**, by name in `multiplayer.replicate`. They need no C# code: the server stores
  and forwards them as opaque blobs of at most 4 KB without decoding them. A replicated Component
  must be registered ([TAE8108](errors.md#tae8108)) and hold plain JSON-like data; one that is too
  large or holds `undefined`, functions or class instances is not sent and warns once
  ([TAE8109](errors.md#tae8109)). Only changed Components are sent.

```ts
export const ToyBadge = defineComponent("toyBadge", {
  doc: "A label and hue other Players see above this Player Character.",
  fields: {
    label: field.string({ maxLength: 16 }),
    hue: field.number({ min: 0, max: 360 }),
  },
});
// Project Definition: multiplayer: { replicate: ["toyBadge"] }
```

Each client owns its Player Character (the Entity with `playerInput` and `transform`). Level
Entities that every Player must see the same way (a box to throw, a patrolling toy car) are
**Networked Entities** (below); Entities without `networked` stay local, and each client simulates
its own copy.

## Remote Copies and `netRemote`

The Entity a client shows for another Player's Player Character is a Remote Copy. The engine builds
it from the Prefab the Owner reported (`prefabInstance.prefab`, else `multiplayer.playerPrefab`),
else as a clone of the local Player Character's Components. Then it:

- removes `playerInput`, `characterIntent`, `characterController`, `atSpawnPoint` and `styleAnchor`
  (Style Zones follow only the own Player Character), plus your `remoteStrip` names;
- replaces a removed Character Controller with a kinematic rigid body and a capsule collider of the
  same height, radius and layer, so the copy still blocks and triggers;
- adds `netEntity` (net id, Owner, Prefab) and the marker `netRemote`.

Every Tick moves a Remote Copy to the Owner's state at that Tick's time, `interpolationDelayMs`
behind the server clock. The Ticks of one Frame stand for consecutive moments, the way the
fixed-step loop runs them (`maxCatchUpTicks` of `createGame` included), and the Frame's server time
advances with the Frame's real time while it follows the estimated server clock gradually, so a
copy moves one Tick of the Owner's motion per Tick however unevenly the Frames come.

Both `netEntity` and `netRemote` are never saved in a Level, a Prefab, a Save or a World dump. Write
gameplay Systems that react to the Player so they skip Remote Copies, either by requiring
`playerInput` (removed from copies) or by leaving `netRemote` out:

```ts
const locals = world.query({ with: ["transform", "characterState"], without: ["netRemote"] });
for (const entity of locals.entities) {
  // only the local Player Character and local Entities
}
```

Pass `multiplayer.spawnRemote` to build copies yourself (a different model, a name tag); the engine
still adds `netEntity` and `netRemote`. Without a Prefab and without a local Player Character to
clone, the copy is a bare `transform` ([TAE8110](errors.md#tae8110)).

Remote Copies of Players in another Level are kept as data and appear when your client enters that
Level. A copy removed by something else (a Level reload, Edit Mode) comes back at the next Tick;
while the editor holds Ticks there are none, so the Edit State never contains copies.

## Prediction and Corrections

Your own Player Character never waits for the server: it moves on the next Frame at any latency.
When the server corrects it, a Correction beyond 2 m snaps; a smaller one is spread over 100 ms
through the physics teleport, so it does not fight the controller. Corrections happen only when an
update fails a check, so a normal Game never sees one. Teleporting the Player Character more than
5 m through the physics teleport is flagged and accepted (`Validation:ClientTeleports: Allow`, at
most once per second).

## Networked Entities

A Level Entity becomes a **Networked Entity** when its Level entry, or the root of its Prefab, has
the `networked` Component. The server reads the Level document itself, gives each Networked Entity
a Net Id and binds it to the clients' copies by Stable ID, so every Player sees the same box in the
same place ([ADR 0074](adr/0074-networked-level-entities-and-delegated-simulation.md)).

```json
{
  "id": "toy-box-1",
  "$prefab": "prefab.toy-box",
  "networked": { "simulation": "delegated", "transferable": true, "persist": true },
  "transform": { "position": { "x": 2, "y": 0.5, "z": -1 } }
}
```

| Field          | Default       | Meaning                                                                                 |
| -------------- | ------------- | --------------------------------------------------------------------------------------- |
| `simulation`   | `"delegated"` | `"delegated"`: a client simulates it (below); `"server"`: Owner 0, it stays where it is |
| `transferable` | `false`       | Players may request ownership (pick up, throw, push)                                    |
| `persist`      | `false`       | Its state is saved with the Game World and comes back after a restart                   |

- An entry's fields win over its Prefab root's, field by field. Positions come from the entry's
  `transform`, else the Prefab root's. Nested Prefab instances inside a Prefab are not networked in
  M10.
- Until the server binds it, a client holds a Networked Entity still (kinematic, marked
  `netRemote`), so nothing simulates before the Room says who owns it. Offline nothing changes:
  `networked` Entities simulate like any other Entity.
- While another Player (or nobody) owns it, the client's copy is a Remote Copy: `netRemote`, its
  dynamic body switched to kinematic, moved by Interpolation; `multiplayer.networkedStrip` names
  further Components to remove from such copies. When ownership arrives, the body kind comes back,
  the copy jumps to the last accepted state (velocity included) and this client simulates it.
- `ownershipOf(world, entity)` from `@toyart/net` answers `"local"`, `"remote"` or `"none"` (not
  replicated). Gameplay Systems that move Networked Entities skip `netRemote` ones, as the
  template's roaming car does.
- A Level written as code (no document the server can read) has no Networked Entities: the Room
  behaves exactly as in M09. A spawn whose Stable ID has no Entity on a client warns once
  ([TAE8115](errors.md#tae8115)).

## Ownership: request and release

A Player picks up a transferable Entity by asking for it (NET-09):

```ts
if (await game.room.requestOwnership(box)) {
  // this client simulates the box now: carry it
}
// … later, throw it: set its velocity, then
await game.room.releaseOwnership(box);
```

The server applies requests in the order they arrive and grants the first valid one in a Tick; the
Entity is then **Held** by that Player. Checks, in order:

| Check                                                       | Denied with                  |
| ----------------------------------------------------------- | ---------------------------- |
| Unknown Entity, a Player Character, or not `transferable`   | [TAE8926](errors.md#tae8926) |
| Held by another Player (also the loser of a same-Tick race) | [TAE8927](errors.md#tae8927) |
| Requester's Player Character unplaced or farther than 4 m   | [TAE8928](errors.md#tae8928) |
| Less than 250 ms since the Entity's last owner change       | [TAE8929](errors.md#tae8929) |
| Requester already owns it                                   | granted again                |

- The new Owner receives the last accepted state; everyone else sees the new Owner in the next
  Snapshot. A client that was simulating it as a delegate is told it lost it (`revoked`).
- Releasing hands the Entity back to its default authority: a delegated Entity is assigned again in
  the same Tick (possibly to the releaser), a server Entity goes to Owner 0. An Owned Update sent
  before the release is applied first, so a throw's velocity reaches the next Owner. Releasing an
  Entity you do not own is denied ([TAE8930](errors.md#tae8930)).
- A held Entity whose Owner sent no state for it for 30 s is released (`idle`); a Player who leaves
  or drops releases everything it holds at once.
- A Rule Handler may move ownership itself (`Entities.SetOwner`), bypassing these checks. The new
  Owner must be a member of the Room or 0; a Player Character's Owner never moves (the call does
  nothing then).

## Delegated simulation

The server never simulates physics. A delegated Networked Entity that no Player holds (an NPC, a
prop, a toy car) is simulated by a **Delegate**: the connected Player with a placed Player Character
and the lowest round-trip time (ties: lowest Player id; clients report their RTT in every `Ping`).
The Delegate owns it like any owned Entity: its updates are checked like a Player Character's.

- When the Delegate leaves or its connection drops, the server picks the next one in the same Tick
  and hands it the last state, so another client takes over within one Tick (well under 1 s).
- A lower-RTT Player joining later does not move existing assignments.
- With no connected candidate the Entity is dormant (Owner 0) until someone is.

## Entity messages

Damage, a push or an interaction sent to an Entity reaches whichever client owns it, through the
server, in the order the Room applied them (`game.room.sendEntityMessage` and
`game.room.onEntityMessage`). The messages are declared in the Game's own schema and the server can
check, drop or consume them in C#: see [game-protocol.md](game-protocol.md#entity-messages).

## Interest Management

Each client receives only what is near its Player Character
([ADR 0076](adr/0076-interest-management-by-chunk-rings.md)):

- Relevant are the Entities in Chunks within Chebyshev distance 2 (`Realtime:InterestRadius`) of
  the Chunk of the Player's Player Character, plus everything the Player owns. A Player whose
  Player Character is unplaced receives nothing yet.
- Entities in the nearest ring (distance 0 or 1) update every Tick; those at distance 2 every 2nd
  Tick (`Realtime:FarUpdateInterval`), those at distance 3 or more every 4th
  (`Realtime:DistantUpdateInterval`). Spawns, despawns and owner changes are never delayed.
- An Entity leaving relevance is despawned for that client. A bound Networked Entity is not
  removed: it is unbound and stays frozen where it was last seen until it is relevant again.
- A Level is one Chunk, so in most Rooms every Player sees everything; Interest Management matters
  for large Levels and Open Worlds. `Realtime:Interest:Enabled = false` sends everything to
  everyone, as M09 did.
- On the client, the Resource `spatialIndex` of `@toyart/world` indexes every Networked or
  replicated Entity by Chunk and position (`inChunk`, `near(position, radius)`), for gameplay
  queries such as "the nearest box within 2 m".

## Bandwidth

Snapshots have a send budget per member
([ADR 0091](adr/0091-snapshot-send-budget-and-relevance-tiers.md)), in Rooms and Open World Rooms
alike:

- A token bucket of `Realtime:Bandwidth:BytesPerSecond` (16384, at least 1024) with a 1 s burst.
  Each Tick the due updates are sent nearest first until the bucket is empty; the rest are
  deferred to a later Tick with their baseline unchanged, so the next delta carries all their
  changes. Spawns, despawns and owner changes are never deferred.
- Chunk replies of an Open World have their own token bucket per member,
  `ToyArt:OpenWorld:ChunkBytesPerSecond` (128 KiB/s) with a 1 s burst, and never draw from the
  Snapshot bucket: terrain streaming at flight speed needs several Chunks per second. They are
  never starved: one reply per Tick goes out while a `now` request waits, as long as the reply
  debt stays below one second of the rate. The 16 KB/s of PERF-04 applies to Snapshots.
- `Realtime:Bandwidth:Enabled = false` turns both buckets off and sends every due update every Tick
  (M12 behaviour).
- Counters: `toyart.realtime.bandwidth.deferred` (deferred updates) and
  `toyart.realtime.bytes_sent` by message kind; the F2 Network panel shows bytes per message type.

## Open World Rooms

A Level with `settings.openWorld` is an **Open World**, hosted in one shared **Open World Room**
for up to `ToyArt:MaxPlayersPerWorld` (64) Players; join, quick join and create all land there, and
Level changes are refused ([TAE8958](errors.md#tae8958)). The guide is
[open-worlds.md](open-worlds.md). What changes for multiplayer:

- `RoomInfo.openWorld` is true and `RoomJoined.openWorld` carries the limits the server enforces
  (rings, bounds, request slack and queue, edit rate and permission).
- Clients ask for Chunks with `ChunkRequest` (at most 32 wants: Chunk Key, `full` or `low`, `now`
  or `ahead`, the revision and edit seq they know) and give them up with `ChunkRelease`. The server
  answers `full` with `CriticalData` (left out when the known revision is current) and
  `ChunkEdits`, then sends that Chunk's live `EditOps` to the subscriber only; `low` gets one
  `ChunkSummary`. Refusals come as `ChunkRefused` with a reason and TAE code
  ([TAE8956](errors.md#tae8956), [TAE8962](errors.md#tae8962), [TAE8963](errors.md#tae8963)) and
  are logged on the client as [TAE8121](errors.md#tae8121).
- After a resume or a rejoin (a restart, say) the client re-requests every Chunk it still wants
  with what it knows, and gets only what changed.
- Interest Management uses the same radius around each Player Character, so a Player far away
  never receives your Entities.

## Spawns

The server places each Player Character itself (NET-27), on join and at the start of every Level:

1. at the Player's saved position in this Game World, when the save is for the Room's Level;
2. else at the Level's Spawn Points of the Level's spawn point name (`settings.spawnPoint`, default
   `"default"`), in round-robin order per Room;
3. else, for a Level with a Level Recipe (M12), at the Critical Data's `spawnPoint` objects, in
   round-robin order per Room;
4. else it stays unplaced and the Owner's first update places it (code Levels, as in M09).

## Critical Data

A Level whose `settings.recipe` names a Level Recipe with critical steps gets its terrain, layout
and Gameplay Objects from the server ([critical-generators.md](critical-generators.md)). The Room
generates them (or reads its cache) before the Level's first Tick and sends `CriticalData` right
after `RoomJoined` and after each `LevelStart`; a failure sends `CriticalUnavailable` with its TAE
code. A Live Preview from the editor regenerates and pushes a new revision to every member. On
the client `game.critical` reads it (`current()`, `heightAt()`, `spawnPoints()`, `whenReady()`),
and Player Characters are held in place until its colliders exist (at most 10 s, TAE9022). Offline
such a Level logs TAE9021 and has no generated ground.

The client teleports its Player Character to that spot before it sends its first update. When a
Player leaves a Room, its Player Character is despawned and its Player save written.

## Persistence, Game Worlds and Saves

The server keeps what Players change, in the same SQLite file as Accounts
([ADR 0075](adr/0075-game-world-persistence-with-edit-layers.md)):

- A Room's **Game World id** is its Level key (`Persistence:Scope = Level`, the default):
  every Room of one Level shares one Game World. `Scope = None` persists nothing.
  `game.room.worldId` names it. Only Levels the server reads from a document have a Game World: a
  code Level behaves as in M09 and persists nothing (its Game World id is `""`).
- The inventory and Game data belong to the Player save of one Game World: after a Level change
  the Player has the inventory saved in the new Level's Game World (empty the first time).
- **Game World state:** the Edit Layer (below) and the state of `persist: true` Networked Entities.
- **Player save** per Account and Game World: the Level, the Player Character's last accepted
  position, the inventory and the Game's own Player data (`IPlayerData`).
- The Room marks what changed and a writer flushes it to SQLite every 10 s
  (`Persistence:FlushInterval`), when a Player leaves or its reconnect grace ends, on `SaveNow`
  (`game.room.saveNow()`, at most once per 5 s per Player; the event `Saved` follows the commit) and
  at shutdown. A crash loses at most the last flush interval.
- **Continue** is joining the same Game World again: the Player spawns at its saved position with
  its inventory, and the Game World's edits and persisted Entities are back. Guests are saved like
  everyone, for as long as their Account exists.
- A failed write is logged ([TAE8937](errors.md#tae8937)) and retried once; the Room keeps the
  records until the write succeeds. A Game World that fails to load
  ([TAE8938](errors.md#tae8938)) runs without persistence rather than overwrite it. Two Rooms of one
  Level writing the same record: the last flush wins.

Saves without a server (offline single-player) and Save slots come later.

## Edit Layers

An **Edit Layer** is the ordered list of changes made to a Game World on top of its Level: an
Entity placed, removed or modified. Rule Handlers make them (`context.Room.Edits.Place`, `Remove`,
`Modify`); the template's `DropMarble` places a marble and `CollectMarble` removes one.

- Each Chunk keeps its own numbered sequence of **Edit ops** (at most 4096 per Chunk,
  `Persistence:MaxEditOpsPerChunk`, [TAE8940](errors.md#tae8940)). Ops are applied by the Room at
  once and persisted by the writer.
- A client receives the whole Edit Layer when it joins or a Level starts, then every new op in the
  Tick it was made. It applies them in order: `place` spawns the Prefab with the given Stable ID
  (marked `editPlaced`), `remove` despawns the Entity with that Stable ID (a Level Entity too),
  `modify` writes Component values. An op that cannot apply warns once
  ([TAE8116](errors.md#tae8116)).
- A placed Prefab whose root is `networked` becomes a Networked Entity like a Level one.
- Since M13 there are two more op kinds, made by the built-in Game Actions `EditKitPiece` and
  `EditTerrain` (and `context.Room.Edits.Terrain`, `PlaceKitPiece`, `RemoveKitPiece`): `kitPiece`
  (one Kit Grid cell) and `terrain` (summed height deltas and painted materials of one Chunk).
  Permission, per-Account quota, compaction every 256 ops and resync from the last known seq are
  described in [open-worlds.md](open-worlds.md#building-and-sculpting).

## Graceful shutdown

On SIGTERM (or Ctrl+C) the server shuts down within `Persistence:ShutdownTimeout` (10 s):

1. New connections and `Hello`s are refused ([TAE8917](errors.md#tae8917)); HTTP keeps serving.
2. Every Room writes its final state and every member's Player save, then tells its members
   `Disconnect{serverShutdown}`.
3. The writer commits everything queued; connections close.

Whatever could not be written within the budget is listed in a warning
([TAE8939](errors.md#tae8939)). Clients treat the shutdown like a dropped connection and reconnect;
after the restart they rejoin and spawn at their saved positions.

## Level changes

The Room can move all its Players to another Level together (NET-28), with a ready check:

```mermaid
sequenceDiagram
  participant H as Host client
  participant S as Room
  participant O as Other client
  H->>S: ChangeLevel "level.attic"
  S->>S: load the Level and its Game World (off the Room thread)
  S->>H: LevelChange (changeId, level)
  S->>O: LevelChange (changeId, level)
  H->>S: LevelReady
  O->>S: LevelReady
  S->>H: LevelStart (spawn)
  S->>O: LevelStart (spawn)
```

- Start one with `game.room.changeLevel(level, reason)` (reasons `change`, `restart`, `roundEnd`) or
  from a Rule Handler with `context.Room.ChangeLevelAsync(level)`. Who may ask is
  `Realtime:LevelChange`: `Host` (default), `AnyPlayer` or `ServerOnly`; a refused or overlapping
  request fails with [TAE8932](errors.md#tae8932).
- The **Host** of a Room is the Player whose Account created it; when that Player leaves, the
  member who joined earliest. `game.room.isHost` and `game.room.hostPlayerId` tell.
- Each client loads the Level (with a fade), stops sending updates, answers `LevelReady` and shows
  the `waitingForPlayers` Screen. When everyone is ready, or after 30 s
  (`Realtime:LevelReadyTimeout`, [TAE8941](errors.md#tae8941) names who was still loading), every
  ready Player spawns and play starts; late Players start when they report. `game.room.levelFlow`
  reports `idle`, `loading` or `waiting`.
- A client that cannot load the Level leaves the Room ([TAE8117](errors.md#tae8117)).
- A Player joining a Room whose Level is not the one loaded (an invite link, a Room id) loads the
  Room's Level first.

## Invite links

`game.room.inviteLink()` answers a link to the current Room, private Rooms included, or null when
not in a Room:

```ts
const link = game.room.inviteLink(); // "https://toys.example/#join=K7QP"
```

Opening the link with `join: "quick"` signs in a guest when there is no Session, joins that Room
(the Join Code travels in the fragment, never in a query string, so it is not sent to the server
with the page request) and then removes `join=…` from the address bar, keeping other fragment
parts. A Room that no longer exists falls back to a quick join of the current Level.

## Testing with several Players

In the engine repository:

```sh
deno task dev --clients 2    # 1 to 8 tabs
```

This starts the DevHost as `deno task dev` does, waits until `http://localhost:5080/readyz`
answers, and opens the given number of tabs at
`http://localhost:5080/?level=platformerCourse#tab-guest`. In a dev or automation build the
`#tab-guest` fragment skips the stored session and signs the tab in as its own non-persistent guest,
so every tab is a different Player; all of them quick join the platformer course (a Level with a
Player Character, so each tab sees the others move) and share one Room. `#tab-guest&join=CODE` joins a given Room. A value outside 1 to 8 exits with
[TAE9708](errors.md#tae9708).

In a generated Game, run `dotnet run --project Server` and open `http://localhost:5000/#tab-guest`
in several tabs (the `--clients` option is engine-repository only for now). Two plain tabs share the
browser's session cookie and so one Account: the second tab replaces the first.

Headless tests and bots use `createRealtimeClient` from `@toyart/net/realtime` (M24; `@toyart/net`
before M24) directly; it runs in Deno with
the global `WebSocket`:

```ts
const client = createRealtimeClient({
  serverUrl: "http://localhost:5080",
  accessToken: () => token,
});
await client.connect();
await client.quickJoin("level.tabletop");
client.on("Snapshot", (snapshot) => console.log(snapshot.serverTick, snapshot.players));
```

## Diagnostics

- **F3 overlay.** With a realtime connection the overlay adds the rows `net` (status, encoding,
  Join Code, Players), `rtt` (round-trip time ± jitter), `bandwidth` (in/out kB/s) and `loss`
  (simulated loss in %).
- **F2 Dev Tools, Network panel** (dev and automation builds only; not in production bundles):
  latency, jitter and loss inputs for the network simulation, a JSON debug toggle, a Drop
  connection button and a table of bytes/s and messages/s per message type and direction.
- **Network simulation.** Latency is added each way (150 ms RTT = 75 ms latency), jitter adds up to
  the given extra delay, and "loss" delays a message by 200 ms (a WebSocket runs over TCP, so a
  lost packet arrives late and holds back the ones after it, rather than vanishing). Order is always
  kept, and your own Player Character still responds on the next Frame.
- **JSON debug mode.** The toggle reconnects with the `toyart-json` subprotocol and resumes, so the
  browser's network tools show every message as readable JSON. The server allows it in Development
  (`ToyArt:Realtime:AllowJsonDebug`, [TAE8915](errors.md#tae8915) otherwise).
- **Automation.** `__toyart.room.state()` (status, encoding, Room id, Join Code, Player id,
  Players, RTT, Snapshots), `entities()`, `simulate({ latencyMs, jitterMs, lossPercent })`,
  `setEncoding`, `dropConnection()` and `stats()`; `__toyart.state().room` carries `state()`. Since
  M10 also `inviteLink()`, `changeLevel(level)`, `ownerOf(stableId)`, `requestOwnership(stableId)`,
  `releaseOwnership(stableId)`, `inventory()`, `levelFlow()`, `worldId()` and
  `callAction(tag, payloadBase64)` (a raw Game Action, for tests without generated code).

## Connection Screens

The engine shows five default modal Screens (texts in the engine String Tables, English and German):

| Screen                         | When                                       | Buttons             |
| ------------------------------ | ------------------------------------------ | ------------------- |
| `engine.net.connecting`        | connecting for more than 750 ms at start   | none                |
| `engine.net.reconnecting`      | the connection dropped                     | Retry now           |
| `engine.net.roomFull`          | the automatic join found the Room full     | Try again, New Room |
| `engine.net.versionMismatch`   | server has another protocol/engine version | Reload              |
| `engine.net.kicked`            | kicked, or replaced by another tab         | Reconnect           |
| `engine.net.waitingForPlayers` | a Level change waits for the ready check   | none                |

Each closes itself when its condition ends (`waitingForPlayers` at `LevelStart`). Replace one with your own Screen: a
`ScreenDefinition<ConnectionScreenProps>` from `defineScreen` (`multiplayer.screens: {
versionMismatch: updateScreen }`). The engine pushes it with `{ kind, room, reason, actions }`:
`room` carries `status`, `info`, `attempt` and `nextAttemptInMs`, `reason` the kick reason
(`kicked` or `replaced`), and `actions` the buttons' behaviour (`retryNow`, `tryAgain`, `newRoom`,
`reload`, `reconnect`). Or turn them all off with `screens: false` and show `game.room.status`
yourself.

## Engine version check

Client and server of a Game come from one engine release (ADR 0111). The client sends its
`ENGINE_VERSION` (exported by `@toyart/engine`) in `Hello`, and the server compares it with its own
engine version, ignoring `+build` metadata. When they differ, the server refuses the connection
with [TAE8978](errors.md#tae8978) and its own version, and the client fails with
[TAE8123](errors.md#tae8123): `game.room.status` becomes `"closed"` and the client does not
reconnect, because a retry cannot succeed. A different protocol version is checked first and keeps
[TAE8102](errors.md#tae8102).

The usual cause is a Player whose tab still holds the page of the previous build after a deploy.
The `versionMismatch` Screen then shows the versions line as its body, "Your version: 0.1.0 ·
Server: 0.2.0" (`engine.net.versionMismatch.versions` in the engine String Tables), and a Reload
button that loads the matching client. A replacement Screen gets both versions as the
`engineVersions` prop (`{ client, server }`, an `EngineVersions`; null for a protocol mismatch).
`ConnectionState.serverEngineVersion` carries the server's version from the refusal or the
`Welcome`. A server or test client that sends an empty engine version skips the check.

## Server Notices

A Server Notice is a message the server operator sends to every Player, or to the Players of one
Room, through the admin API (`POST /api/admin/broadcast`,
[deploy/operations.md](deploy/operations.md#server-notices)): "The server restarts in 5 minutes".
By default the engine shows each one as a toast (`ui.toasts.show`, announced politely to screen
readers). To show them your own way, set `multiplayer.serverNotices: "none"` and listen:

```ts
const off = game.room.onNotice((notice) => {
  banner.show(notice.text); // notice.receivedAtMs: performance.now() when it arrived
});
```

`onNotice` returns the unsubscribe function and works with either setting. Headless Games never
toast, and offline (`game.room.status` `"offline"`) `onNotice` never calls its listener. A listener
that throws is logged and does not stop the others.

## Single-player

Set the server option `ToyArt:Realtime:Mode` to `SinglePlayer`: create and quick join then open a
private Room for one Player, listing returns an empty list, and joining by code is refused
([TAE8911](errors.md#tae8911)). The client code is unchanged, so a Game that runs locally for one
Player and hosted for many is the same build.

## Server options

Realtime options live under `ToyArt:Realtime` (environment variables `TOYART__REALTIME__<KEY>`);
`ToyArt:MaxPlayersPerRoom` (8), `ToyArt:TickRateHz` (20) and `ToyArt:ChunkSizeMeters` keep their
M06 meaning. Invalid values stop the server at startup ([TAE8503](errors.md#tae8503)).

| Key                                                | Default                 | Meaning                                                                    |
| -------------------------------------------------- | ----------------------- | -------------------------------------------------------------------------- |
| `Mode`                                             | `Rooms`                 | `Rooms` or `SinglePlayer`                                                  |
| `MaxRooms`                                         | `100`                   | Open Rooms per process ([TAE8910](errors.md#tae8910))                      |
| `MaxConnections`                                   | `1000`                  | Open Realtime Connections                                                  |
| `EmptyRoomTimeout`                                 | `00:01:00`              | Close a Room with no Players after this                                    |
| `ResumeGrace`                                      | `00:01:00`              | Keep a dropped Player this long                                            |
| `HeartbeatInterval` / `Timeout`                    | `00:00:05` / `00:00:15` | Ping interval sent to clients / silence before closing                     |
| `MaxMessageBytes` / `MaxMessageDepth`              | `65536` / `12`          | Decode limits ([TAE8904](errors.md#tae8904), [TAE8905](errors.md#tae8905)) |
| `MaxMessagesPerSecond`                             | `120`                   | Per connection, burst twice that ([TAE8913](errors.md#tae8913))            |
| `MaxComponentBytes`                                | `4096`                  | Largest replicated Component blob ([TAE8912](errors.md#tae8912))           |
| `AllowedOrigins`                                   | `[]`                    | Extra page origins allowed to open `/ws` ([TAE8901](errors.md#tae8901))    |
| `AllowJsonDebug`                                   | null                    | null: Development only                                                     |
| `Validation:MaxSpeed`                              | `50`                    | m/s before `SpeedTolerance` (1.25) and `SpeedSlack` (0.5 m)                |
| `Validation:TeleportDistance`                      | `10`                    | m in one update that counts as a teleport                                  |
| `Validation:ClientTeleports` / `TeleportCooldown`  | `Allow` / `00:00:01`    | Accept flagged teleports, at most this often                               |
| `Validation:MaxAltitude`                           | `2000000`               | m; higher is `outOfBounds`                                                 |
| `InterestRadius` / `FarUpdateInterval`             | `2` / `2`               | Chunks of relevance around a Player Character / Ticks between far updates  |
| `DistantUpdateInterval`                            | `4`                     | Ticks between updates of Entities 3 or more Chunks away                    |
| `Bandwidth:Enabled` / `Bandwidth:BytesPerSecond`   | `true` / `16384`        | Snapshot send budget per member ([Bandwidth](#bandwidth))                  |
| `Interest:Enabled`                                 | `true`                  | `false`: every Entity to every Player (M09)                                |
| `MaxOwnershipDistance` / `OwnershipCooldown`       | `4` / `00:00:00.250`    | m from the Player Character / time between owner changes of an Entity      |
| `HeldIdleTimeout`                                  | `00:00:30`              | Release a held Entity whose Owner sent no state for it                     |
| `LevelChange` / `LevelReadyTimeout`                | `Host` / `00:00:30`     | Who may change the Level (`Host`, `AnyPlayer`, `ServerOnly`) / ready check |
| `GameActionTimeout` / `MaxPendingActionsPerPlayer` | `00:00:10` / `8`        | Rule Handler time limit / unanswered Game Actions per Player               |

Persistence lives under `ToyArt:Persistence` (`Scope` `Level` or `None`, `FlushInterval`
`00:00:10`, `ShutdownTimeout` `00:00:10`, `MaxEditOpsPerChunk` `4096`) and inventories under
`ToyArt:Inventory` (`Slots` `24`, `DefaultMaxStack` `99`), Open Worlds under `ToyArt:OpenWorld`
([open-worlds.md](open-worlds.md#server-chunks)); every key is described in the
[server README](../server/src/ToyArtEngine.Server/README.md#configuration).

A page served from another origin than the Game server (for example Vite on 5173 pointing
`serverUrl` at the DevHost in Development) must be listed in `AllowedOrigins`; Development already
allows `Dev:ViteUrl`.

Hosting the server for Players (a single binary, Docker, a LAN, HTTPS, backups, the admin API)
is covered by the [deployment guides](deploy/README.md).

## Changing the protocol

Engine messages are defined once in `protocol/schema.ts`; `deno task codegen` writes the TS and C#
codecs and the round-trip fixtures. Appending fields, messages and enum values is compatible;
anything else needs a higher `protocolVersion`, and codegen refuses it otherwise
([TAE8201](errors.md#tae8201)). Clients of another version see the version Screen and reload. M10
raised the engine protocol to version 2. A Game's own Game Actions, events, Entity messages and
data tables (tags 10000 and up) live in its own `protocol/schema.ts`: see
[game-protocol.md](game-protocol.md).
