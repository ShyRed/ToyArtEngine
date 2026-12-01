# Multiplayer and Rooms

A browser Game that reaches its Game server joins a **Room** on its own: one running Level that
every Player in it shares. Each client simulates its own Player Character at once and sends its
state; the server checks the state and passes it on; every other client shows a **Remote Copy**
that moves smoothly 100 ms behind. Single-player is the same code path with a private one-Player
Room. Terms follow [CONTEXT.md](../CONTEXT.md); the binding API is the
[M09 runtime API contract](architecture/m09-runtime-api.md), the reasons are ADRs
[0068](adr/0068-typed-messagepack-codec-and-a-protocol-lock.md) to
[0071](adr/0071-replication-quantized-transforms-and-opaque-components.md).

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
  Entities it owns (its Player Character), and the server sends each client a **Snapshot** with
  what changed since the last one it sent that client.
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
```

- A **Join Code** has 4 characters (letters and digits without look-alikes) and is
  case-insensitive. Share a Room as a link with the fragment `#join=CODE`: with `join: "quick"` the
  Game joins that Room instead of quick joining.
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

Clients own only their Player Character in M09: the Entity with `playerInput` and `transform`.
Other Entities (pickups, doors, enemies) are not replicated yet; each client simulates its own copy.
Ownership Transfer, server-owned Entities and Game Actions come with M10.

## Remote Copies and `netRemote`

The Entity a client shows for another Player's Player Character is a Remote Copy. The engine builds
it from the Prefab the Owner reported (`prefabInstance.prefab`, else `multiplayer.playerPrefab`),
else as a clone of the local Player Character's Components. Then it:

- removes `playerInput`, `characterIntent`, `characterController` and `atSpawnPoint`, plus your
  `remoteStrip` names;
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

Headless tests and bots use `createRealtimeClient` from `@toyart/net` directly; it runs in Deno with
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
  `setEncoding`, `dropConnection()` and `stats()`; `__toyart.state().room` carries `state()`.

## Connection Screens

The engine shows five default modal Screens (texts in the engine String Tables, English and German):

| Screen                       | When                                       | Buttons             |
| ---------------------------- | ------------------------------------------ | ------------------- |
| `engine.net.connecting`      | connecting for more than 750 ms at start   | none                |
| `engine.net.reconnecting`    | the connection dropped                     | Retry now           |
| `engine.net.roomFull`        | the automatic join found the Room full     | Try again, New Room |
| `engine.net.versionMismatch` | the server speaks another protocol version | Reload              |
| `engine.net.kicked`          | kicked, or replaced by another tab         | Reconnect           |

Each closes itself when its condition ends. Replace one with your own Screen: a
`ScreenDefinition<ConnectionScreenProps>` from `defineScreen` (`multiplayer.screens: {
versionMismatch: updateScreen }`). The engine pushes it with `{ kind, room, reason, actions }`:
`room` carries `status`, `info`, `attempt` and `nextAttemptInMs`, `reason` the kick reason
(`kicked` or `replaced`), and `actions` the buttons' behaviour (`retryNow`, `tryAgain`, `newRoom`,
`reload`, `reconnect`). Or turn them all off with `screens: false` and show `game.room.status`
yourself.

## Single-player

Set the server option `ToyArt:Realtime:Mode` to `SinglePlayer`: create and quick join then open a
private Room for one Player, listing returns an empty list, and joining by code is refused
([TAE8911](errors.md#tae8911)). The client code is unchanged, so a Game that runs locally for one
Player and hosted for many is the same build.

## Server options

Realtime options live under `ToyArt:Realtime` (environment variables `TOYART__REALTIME__<KEY>`);
`ToyArt:MaxPlayersPerRoom` (8), `ToyArt:TickRateHz` (20) and `ToyArt:ChunkSizeMeters` keep their
M06 meaning. Invalid values stop the server at startup ([TAE8503](errors.md#tae8503)).

| Key                                               | Default                 | Meaning                                                                    |
| ------------------------------------------------- | ----------------------- | -------------------------------------------------------------------------- |
| `Mode`                                            | `Rooms`                 | `Rooms` or `SinglePlayer`                                                  |
| `MaxRooms`                                        | `100`                   | Open Rooms per process ([TAE8910](errors.md#tae8910))                      |
| `MaxConnections`                                  | `1000`                  | Open Realtime Connections                                                  |
| `EmptyRoomTimeout`                                | `00:01:00`              | Close a Room with no Players after this                                    |
| `ResumeGrace`                                     | `00:01:00`              | Keep a dropped Player this long                                            |
| `HeartbeatInterval` / `Timeout`                   | `00:00:05` / `00:00:15` | Ping interval sent to clients / silence before closing                     |
| `MaxMessageBytes` / `MaxMessageDepth`             | `65536` / `12`          | Decode limits ([TAE8904](errors.md#tae8904), [TAE8905](errors.md#tae8905)) |
| `MaxMessagesPerSecond`                            | `120`                   | Per connection, burst twice that ([TAE8913](errors.md#tae8913))            |
| `MaxComponentBytes`                               | `4096`                  | Largest replicated Component blob ([TAE8912](errors.md#tae8912))           |
| `AllowedOrigins`                                  | `[]`                    | Extra page origins allowed to open `/ws` ([TAE8901](errors.md#tae8901))    |
| `AllowJsonDebug`                                  | null                    | null: Development only                                                     |
| `Validation:MaxSpeed`                             | `50`                    | m/s before `SpeedTolerance` (1.25) and `SpeedSlack` (0.5 m)                |
| `Validation:TeleportDistance`                     | `10`                    | m in one update that counts as a teleport                                  |
| `Validation:ClientTeleports` / `TeleportCooldown` | `Allow` / `00:00:01`    | Accept flagged teleports, at most this often                               |
| `Validation:MaxAltitude`                          | `2000000`               | m; higher is `outOfBounds`                                                 |

A page served from another origin than the Game server (for example Vite on 5173 pointing
`serverUrl` at the DevHost in Development) must be listed in `AllowedOrigins`; Development already
allows `Dev:ViteUrl`.

## Changing the protocol

Engine messages are defined once in `protocol/schema.ts`; `deno task codegen` writes the TS and C#
codecs and the round-trip fixtures. Appending fields, messages and enum values is compatible;
anything else needs a higher `protocolVersion`, and codegen refuses it otherwise
([TAE8201](errors.md#tae8201)). Clients of another version see the version Screen and reload. Game
messages (ids 10000 and up) come with a later milestone.
