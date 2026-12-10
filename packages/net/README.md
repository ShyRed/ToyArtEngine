# @toyart/net

The client of the Game server. Since M06: Accounts (guest, register, login, upgrade, logout,
session restore through the refresh cookie), authenticated HTTP to the server's API with problem
parsing, and the Account's copy of the `settings` Data Document. Since M09: the generated realtime
protocol and the realtime client (`createRealtimeClient`: WebSocket transport, handshake, heartbeat
and clock sync, reconnect and resume, Rooms, the network simulator) and replication with
prediction and interpolation (the `net` Plugin). Since M24 the client's implementation is the
sub-export `@toyart/net/realtime`, and Games use a deferred client that loads it when realtime
starts (PERF-21). Binding contracts:
[docs/architecture/m06-runtime-api.md §13](../../docs/architecture/m06-runtime-api.md#13-the-client-toyartnet-and-engine-wiring-a11y-11-core-18-mirror)
and [docs/architecture/m09-runtime-api.md §7](../../docs/architecture/m09-runtime-api.md).

Status: M06, realtime client M09. Game code reaches the client through `game.net` (a `NetClient`, or `null` when
disabled); the engine restores the session and mirrors the settings document before the first
Frame (`createGame({ account })`). `createNetClient` is exported (also from `@toyart/engine`) for
tools and tests.

## Example

```ts
import { createNetClient } from "@toyart/net";

const net = createNetClient({ serverUrl: "http://localhost:5080" }); // default: the page origin
await net.auth.restore(); // the Account of the refresh cookie, or null
const account = net.auth.account ?? await net.auth.guest();
await net.auth.upgrade({ username: "toymaker", password: "a long password" }); // keeps the id
const me = await net.http.request<{ id: string }>("GET", "/api/account");
await net.accountSettings.put(settingsText); // the canonical settings document
await net.auth.logout();
net.dispose();
```

## API

| Export                                   | Purpose                                                                                                       |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `createNetClient(options?)`              | Creates a `NetClient`. `serverUrl` defaults to the page origin; `fetch` can be injected for tests.            |
| `NetClient`                              | `serverUrl`, `auth`, `http`, `accountSettings`; `dispose()` stops timers and listeners (does not sign out).   |
| `NetAuth`                                | `account`, `version`, `restore`, `guest`, `register`, `login`, `upgrade`, `logout`, `onChange`.               |
| `NetAuth.guest({ persistent: false })`   | M09: a tab-scoped guest without a Refresh Token; its session is never refreshed (§12).                        |
| `createRealtimeClient(options)`          | M09: the realtime client of one Game server (`RealtimeClient`, see below). From `@toyart/net/realtime`.       |
| `createDeferredRealtimeClient(options)`  | M24: a `RealtimeClient` that loads `@toyart/net/realtime` on first use; idle with empty stand-ins until then. |
| `realtimeErrors`                         | M09: the realtime error catalog TAE8101–TAE8111.                                                              |
| `LOSS_RETRANSMIT_MS`, `REALTIME_PATH`    | M09: the simulator's loss delay (200 ms) and the endpoint path `/ws`; `REALTIME_SUBPROTOCOLS`.                |
| `NetHttp.request(method, path, options)` | Sends a request with the access token; one refresh and retry on 401 TAE8606; proactive refresh.               |
| `AccountSettingsApi`                     | `get()` the Account's settings text (null when none), `put(text, { keepalive })`.                             |
| `AccountInfo`                            | An Account as the server describes it: id, display name, username (null for guests), roles, times.            |
| `NetResponse<T>`                         | `status`, parsed JSON `body` (null for an empty answer), `headers`, raw `text`; `bytes` with `binary`.        |
| `NetClient.projectDocuments(projectId)`  | M08: `list(prefix?)`, `get(id)` (text exactly as stored), `put(id, text, revision)`, `delete`, `history`.     |
| `NetClient.projectAssets(projectId)`     | M08: `list()`, `upload(blob, fileName, assetId?)`, `delete(id)`, `manifest()`, `fetchFile(file)`.             |
| `netErrors`                              | The error catalog TAE8001–TAE8006.                                                                            |
| `netInfo`                                | Package info.                                                                                                 |
| generated protocol                       | Types in `protocol.g.ts`; codecs in `protocol_codec.g.ts`, loaded by `import()` on connect (M18 §2.3).        |

- **`createNetClient({ serverUrl?, fetch?, clock? })`**: `serverUrl` must be an absolute http(s)
  URL; it defaults to `location.origin` and is TAE8006 where there is none (Deno, workers). Nothing
  is sent until a method is called. `clock` (`wallClock`, `timers`) is a test seam for the
  session's Access Token expiry and background refresh (a Test Room passes its fake clock).
- **`auth`**: `version` bumps on every sign-in, sign-out and Account change; `restore()` resolves
  null when there is no session (it never throws for that: the server answers 204 when no refresh
  cookie arrives, 401 TAE8608 for an unusable one); `upgrade()` needs a signed-in guest; `logout()`
  resolves offline too. A page served by Vite alone gets the same 204 from
  `toyartNoGameServerPlugin` (`@toyart/engine/vite`).
- **`http.request(method, path, { json, body, headers, signal, keepalive })`**: adds
  `Authorization: Bearer <access token>` when signed in, refreshes proactively when the token
  expires within 60 s, and on a 401 TAE8606 refreshes once and retries once. Concurrent requests
  share one in-flight refresh. A `keepalive` request (pagehide) skips both and is sent at once;
  the session refreshes the token 60 s before it expires so that request still has a valid one.
- **`accountSettings`**: the Account's settings document for this server's Project; TAE8003 when
  signed out.
- **`projectDocuments(projectId)`** (M08 §12.1, the editor's saves): `put(id, text, null)` creates
  (`If-None-Match: *`), `put(id, text, revision)` updates (`If-Match`); a 409 TAE8805 resolves to
  `{ ok: false, conflict: true, currentRevision }` instead of throwing, `get` resolves null for 404
  TAE8807; other problems throw TAE8002.
- **`projectAssets(projectId)`** (M08 §12.1, §14.2): uploads send `X-ToyArt-File-Name` lower-cased;
  `manifest()` is the uploads manifest (`assetManifest`, entries with `file: "blobs/sha256-<hex>"`
  relative to `/api/projects/{projectId}/`), and `fetchFile(file)` reads such a blob with the
  access token, so `{ description, fetch: (file) => assets.fetchFile(file) }` is its Asset source.

`@toyart/engine` re-exports the types, `createNetClient` and `AccountOptions`.

## Realtime client (M09)

```ts
import { createRealtimeClient } from "@toyart/net/realtime"; // `@toyart/net` before M24

const realtime = createRealtimeClient({
  serverUrl: "http://localhost:5080", // http(s) origin → ws(s)://host/ws; default: the page origin
  accessToken: () => currentAccessToken(), // called before every connect; null still allows a resume
});
await realtime.connect(); // Hello → Welcome (TAE8101/8102/8103 on failure)
realtime.setDeclaredComponents(["characterState", "toyBadge"]);
const room = await realtime.quickJoin("level.tabletop"); // or createRoom / joinRoom / listRooms
realtime.on("Snapshot", (snapshot) => applySnapshot(snapshot));
realtime.send({ type: "OwnedUpdate", data: { clientSeq, playerId: room.playerId, entities } });
realtime.simulation.set({ latencyMs: 75, lossPercent: 2 }); // development only
```

- **Transport**: one WebSocket per client, one message per frame: binary MessagePack
  (`toyart-msgpack`) or the JSON debug form (`toyart-json`, text frames). `send` queues and
  flushes at once; while the socket holds more than 1 MB unsent, a queued `OwnedUpdate` is
  replaced by the newest one. Incoming frames are decoded with `CLIENT_DECODE_LIMITS`; one that
  does not decode logs TAE8107 and closes with 4002 (the reconnect path).
- **Handshake**: `Hello` carries `PROTOCOL_VERSION`, the schema hash, `engineVersion`, the Access
  Token (never in the URL) and the latest Resume Token. `Refused`: `versionMismatch` → `closed`
  with TAE8102, or with TAE8123 when `code` is TAE8978 (another engine release, M17 §4.4; the
  details carry both engine versions); `unauthorized` → one retry without the Resume Token, then
  `closed` with TAE8103; `jsonDebugDisabled` → MessagePack at once; others and no Welcome within
  10 s → reconnect.
- **Server Notices** (M17 §5): `on("ServerNotice", ({ text }) => …)` receives each message a server
  operator broadcast through the Admin API; the engine shows it as a toast (`game.room.onNotice`).
- **Heartbeat and clock**: five Pings 200 ms apart, then one per `Welcome.heartbeatMs`. `clock`
  has the smoothed RTT and jitter and the offset (median of the three lowest-RTT of the last eight
  samples); `clock.serverNow()` never decreases. No message for `Welcome.timeoutMs` → close 4001
  and reconnect.
- **Reconnect and resume**: an unexpected close sets `reconnecting`; attempts after 1, 2, 4, 8,
  16 s, then every 30 s (`attempt`, `nextAttemptInMs`). A resume within the server's grace window
  keeps the Player and the Room (a full Snapshot follows); a Welcome with `resumed: false` while in
  a Room clears `room` and sets `lastError` TAE8105. `Disconnect` kicked/replaced → `closed` with
  TAE8106. `close()` stops for good; `connect()` while reconnecting retries at once;
  `dropConnection()` (development, tests) closes with 4000; `setEncoding()` reconnects with the
  other subprotocol and resumes.
- **Rooms**: `listRooms`, `createRoom`, `joinRoom({ joinCode } | { roomId })`, `quickJoin`,
  `leaveRoom`; requests are numbered from 1 and time out after 10 s. `RoomRefused` and timeouts
  reject with TAE8104 (`details.reason`: the refusal reason, `timeout` or `connectionLost`); a
  request while not connected rejects with TAE8111. `components` is the Room's Component name
  table (from `RoomJoined` and Snapshots).
- **Diagnostics**: `stats` counts bytes and messages per type and direction (2 s window, before
  the simulator) and the simulated loss; `simulation` delays messages in both directions
  (`latencyMs`, `jitterMs`, `lossPercent`: a lost message arrives 200 ms late, order is kept,
  seeded so tests repeat). Since M24 the seed is chosen per client with
  `RealtimeClientOptions.simulationSeed` (default `SIMULATION_SEED`, 0x7e7), which the client passes
  to its internal `NetworkSimulator` (`src/realtime/network_simulation.ts`; `reset()` restarts the
  same sequence). `simulation.set()` changes the settings and keeps the sequence.
- Every timer and clock is injectable (`timers`, `now`, `wallClock`), and so is the socket
  (`webSocket`); the global `WebSocket` of Deno makes the client work headless.

## Authority, Game Actions and Entity messages (M10)

```ts
import { onEntityMessage, ownershipOf } from "@toyart/net";
import { Bump, CollectMarble, MarbleCollected } from "./generated/game_protocol.g.ts";

const result = await realtime.callAction(CollectMarble, { stableId: "marble-3" }); // TAE8112/8113/8114
realtime.onEvent(MarbleCollected, (event, serverTick) => showToast(event.playerName));
const answer = await realtime.requestOwnership(netId); // { granted, ownerPlayerId, reason, code }
realtime.sendEntityMessage(netId, Bump, { x: 1, z: 0 }); // to the Owner; locally when this client owns it
onEntityMessage(world, Bump, (world, entity, push, fromPlayerId) => applyPush(world, entity, push));
ownershipOf(world, entity); // "local" | "remote" | "none"
```

- **Game Actions** (`callAction`): the request is encoded by its descriptor (TAE8114 when it breaks
  the schema) and sent as `GameAction` with a `requestId` from the client's one request counter
  (shared with Room and ownership requests). The result resolves by `requestId`; `ok: false`
  rejects with `GameActionError` (TAE8112, `gameError` holds code, key and params); no result
  within `timeoutMs` (default 15 s) rejects with TAE8113 and a late one is ignored; an undecodable
  result rejects with TAE8114; a lost connection with TAE8104 `connectionLost`; no connection with
  TAE8111. `pendingActions` counts the waiting ones. `onEvent` handlers get the `GameEvent`s of
  their tag; other tags are ignored (debug log).
- **Ownership** (`requestOwnership`, `releaseOwnership`): resolve with the server's
  `OwnershipChanged` answer (TAE8104 on timeout). `ownsNetId(netId)` follows every ownership answer,
  Snapshot spawn and `EntityUpdate.owner`.
- **Level flow**: `levelFlow` is "loading" after a `LevelChange` (also after a `RoomJoined` with a
  `levelChangeId`), "waiting" after `sendLevelReady(changeId, level)` and "idle" after
  `LevelStart`; `room.info.level` and `room.worldId` follow `LevelChange` and `LevelStart`. The
  engine listens with `on("LevelChange")` and `on("LevelStart")`.
- **Replication** (the `net` Plugin): every owned Entity (the Player Character, then granted and
  delegated ones in turn, at most 32 per `OwnedUpdate`) is sent; nothing is sent between
  `LevelChange` and `LevelStart`. A Snapshot spawn with a `stableId` binds the Level or Edit Layer
  Entity with that `uid` (`netEntity`, `netRemote`, its body made `kinematicPosition` with the old
  kind in `netRemote.restoreKind`, `networkedStrip` removed) instead of building a copy; a missing
  one warns TAE8115 once. While in a Room whose Level is loaded every unbound `networked` Entity is
  held the same way; in another Level, and offline, they simulate locally. Ownership arriving restores the body kind, teleports to the server's
  state with its velocity and blobs, and the next update carries the teleport hint; ownership
  leaving makes the Entity remote again. Leaving interest unbinds a bound Entity and keeps it
  frozen. `RoomJoined.spawn` and `LevelStart.spawn` teleport the Player Character of the Room's
  Level before its first update. `EditOps` of the Room's Game World are applied in order once the Room's Level is loaded
  (`place` spawns the Prefab with the op's Stable ID and `editPlaced`, TAE8116 when it is not
  loaded; `remove`; `modify`; `full` replaces earlier placed Entities; ops on one Stable ID within
  one Tick apply in order). Entity message handlers
  (`onEntityMessage`) run inside `net.receive` with the bound Entity.

## Critical Data (M12)

The realtime client handles `CriticalData` and `CriticalUnavailable`: it decodes the built-in
payloads (terrain, layout, placements) into the core types and Game payloads through the
registered Game protocol, and keeps them in the Resource `criticalData` (`get(chunk)`,
`failure(chunk)`, `revision`, `heightAt`), cleared on Room leave and Level change. A payload that
does not decode is TAE8119. `sendCriticalParams(level, setting)` sends the editor's Live Preview
and resolves on `CriticalParamsResult` (TAE8120 on timeout, refusal or leave). The fake realtime
server sends Critical Data with `sendCriticalData(chunk, outputs)`.

## Open World Chunks (M13)

Protocol version 4 adds `ChunkRequest` / `ChunkRelease` (client) and `ChunkRefused`,
`ChunkSummary`, `ChunkEdits` (server), `RoomJoined.openWorld` (`OpenWorldInfoData`: the limits the
server enforces), `RoomInfo.openWorld`, the Edit op payloads `terrain` and `kitPiece`, and the
built-in Game Actions `EditKitPiece` (112) and `EditTerrain` (113). Guide:
[docs/open-worlds.md](../../docs/open-worlds.md).

- `client.chunks` (`RealtimeChunks`): `request(wants)` queues Chunk wants (`full` or `low`, `now`
  or `ahead`), sent at most once per Frame, at most 32 per message, deduplicated, `now` first, with
  at most `MAX_OUTSTANDING_CHUNK_REQUESTS` (24), and never more than `info.maxQueuedRequests`,
  unanswered; `release(keys)`; `known(key)` (revision and last edit seq, sent again on resume and
  rejoin so the server answers only what changed; a rejoin of the same Game World keeps the Critical
  Data); `info`; `withhold(key, on)` for stall tests. A refusal logs TAE8121 (rate-limited per
  reason): `outOfBounds` and `notOpenWorld` stick until `clearRefused()` or `retry(wants)`;
  `unavailable`, `queueFull` and `outOfRange` are requested again after `CHUNK_RETRY_DELAY_MS`
  (2 s), doubling up to `CHUNK_RETRY_MAX_DELAY_MS` (30 s).
- Stores (Resources): `criticalData` holds full Chunks by key with an LRU of 64 released Chunks;
  `chunkSummaries` (`ChunkSummaryStore`, 17-sample low-detail terrain with revision and edit seq);
  `editLayers` (`EditLayerStore`: per Chunk `lastSeq`, `compactedThrough`, summed height deltas,
  painted materials, Kit Grid cells, a `version`; `editedTerrain(key, terrain)` caches the terrain
  with edits).
- Ops of a Chunk apply strictly in seq order (`edit_ops_apply.ts`); a gap logs TAE8122, drops the
  op and re-requests the Chunk `full` with its known seq. `ChunkEdits{reset}` clears the layer
  first. Rooms on Levels keep the M10 `EditOps{full}` path.

## Protocol v6 for the Gameplay Kit (M16)

Contract: [docs/architecture/m16-runtime-api.md](../../docs/architecture/m16-runtime-api.md) §18.
The engine protocol is version 6 (`PROTOCOL_VERSION`): built-in Game Actions `PickUp`,
`ChooseDialogue`, `BuildPlace`, `BuildRemove` and `Defeat` (tags 114–118), events
`FlagsChanged`, `WorldTransformationStarted`, `ItemPickedUp` and `Defeated` (152–155), the
Entity message `Damage` (160) and Critical Data tag 203. The realtime client decodes tag 203 itself
into the built-in output `{ kind: "walkable", data }` (`WALKABLE_DATA_TAG`; TAE8119 when the cell
count is not `width × depth`), so no Game registers it. The client only carries these messages:
the rules are in `@toyart/engine/kit` and on the server
([docs/gameplay-kit.md](../../docs/gameplay-kit.md)).

## Guest seats of Local Players (M20)

Protocol version 5 adds `AddLocalPlayer` / `RemoveLocalPlayer` (client), `LocalPlayerAdded` /
`LocalPlayerRefused` (server), `Welcome.localPlayers`, a `playerId` on `GameAction`,
`EntityMessage`, `RequestOwnership` and `ReleaseOwnership` (0 = the primary Player) and the Room
refusal reason `notInRoom`. Local Players 1–3 join the Room as guest seats of this connection
(ADR 0102): Players of their own with a Player id and Player Character record, sharing the
connection, Account and lifetime, without a Save.

```ts
const seat = await realtime.localPlayers.add(1); // { slot, playerId, playerNetId, spawn }
await realtime.callAction(OpenChest, { chest: "chest-1" }, { player: 1 }); // as Local Player 2
await realtime.requestOwnership(netId, { player: 1 });
realtime.localPlayers.remove(1);
```

- `client.localPlayers` (`RealtimeLocalPlayers`): `seats` by slot, `pendingSlots`,
  `playerIdOf(slot)` (slot 0 = `room.playerId`), `slotOf(playerId)`, `isCharacterNetId(netId)`,
  `add(slot, components?)`, `remove(slot)`, `onChange(listener)`. `add` resolves with the seat,
  rejects with TAE8007 (`LocalPlayerRefused`: `full`, `notInRoom`, `busy`; logged at info), TAE8104
  `timeout` or TAE8111. Seats are forgotten on `RoomJoined`, `RoomLeft` and `LevelChange` (the
  server removed them: seat them again after `RoomJoined` and `LevelStart`); a resumed Welcome
  re-binds the seats it lists (`spawn: null`).
- `{ player: slot }` on `callAction`, `sendEntityMessage`, `requestOwnership` and
  `releaseOwnership` fills `playerId`; a slot without a seat throws or rejects with TAE8007
  `notSeated`. `ownsNetId` covers every Player of the connection; `ownerOf(netId)` names which.
- Replication: `findLocalPlayerCharacter(world, slot)` finds a seated slot's Character, which gets
  `netEntity { netId: playerNetId, owner: playerId }`, is placed at `LocalPlayerAdded.spawn` once
  and travels in its own Player's `OwnedUpdate` (one per Player per send, each with its
  `playerId`); Entities granted to a guest seat go in that seat's update. The transport merges
  queued OwnedUpdates under backpressure only within one Player.
- The fake realtime server seats guests too (`fake_realtime_local_players.ts`), without Snapshots
  or Level flow of their own.

## Errors

| Code    | Name                    | Level | Meaning                                                                                                    |
| ------- | ----------------------- | ----- | ---------------------------------------------------------------------------------------------------------- |
| TAE8001 | serverUnavailable       | warn  | The server could not be reached, or the answer was not from a ToyArtEngine server (HTML, no problem body). |
| TAE8002 | requestFailed           | error | The server answered with a problem; `details` carry `status`, `code` (TAE85xx–88xx), `title`, `problems`.  |
| TAE8003 | notSignedIn             | error | A call that needs a session while signed out.                                                              |
| TAE8004 | accountSettingsRejected | warn  | The Account's settings document could not be used (logged by `@toyart/engine`; local settings stay).       |
| TAE8005 | sessionEnded            | warn  | A refresh was rejected with TAE8608 (expired, revoked or reused token); the client signed out locally.     |
| TAE8006 | invalidServerUrl        | error | `serverUrl` is not an absolute http(s) URL, or there is no page origin.                                    |
| TAE8007 | localPlayerRefused      | info  | M20: `LocalPlayerRefused` for a guest seat, or a Local Player slot without a seat acted in the Room.       |

The realtime codes TAE8101–TAE8118 are in `realtimeErrors` (`src/realtime/realtime_errors.ts`)
and `docs/errors.md`.

## Security rules (invariant S2)

- The access token lives only in the closure of `createNetClient`: never in Web Storage, a cookie
  the client writes, or a URL. It travels only in the `Authorization` header.
- The refresh token is the httpOnly `SameSite=Strict` cookie `toyart_refresh` (`Path=/api/auth`)
  the server sets; scripts never see it. `refresh` and `logout` send `X-ToyArt-Csrf: 1`.
- Requests use `credentials: "same-origin"` when `serverUrl` is the page origin and `"include"`
  otherwise. The refresh cookie is `SameSite=Strict`, so a server on **another origin** cannot
  restore sessions in M06: serve the client from the Game server (one origin, S7).
- `no_token_in_url_test.ts` runs a full auth round trip against the fake server and searches every
  URL, body, header and Web Storage entry for the issued tokens, and scans the sources for storage
  APIs.

## Testing

Since M24 the fakes below are public through the sub-export **`@toyart/net/testing`**
(`testing.ts`; QA-25, contract
[m24-runtime-api.md §6](../../docs/architecture/m24-runtime-api.md#6-headless-network-tests-qa-25)):
`createFakeServer`, `createFakeRealtimeClock`, `createFakeRealtimeServer`, `createFakeRealtimeRig`,
the fake WebSocket pair, the small test Game protocol and their types. Import them from there, not
from `src/testing/`. It is for tests only: no eager module imports it, and `check:bundle` fails a
production chunk that contains its marker `NET_TESTING_MARKER` (`"toyart-net-testing"`, the fakes'
`Symbol.toStringTag`). M24 adds `FakeRealtimeServer.drop(playerId)` (closes one Player's socket with
1006, so the client resumes), `createFakeRealtimeClock({ settle })` (the turn `advance()` waits
for; a Test Room passes a `MessageChannel` turn, as `setTimeout(0)` costs about 15 ms per turn on
Windows) and `netTransformAt` (places an Entity on the fake server). `createTestRoom` in
`@toyart/engine/testing` builds on them ([docs/game-testing.md](../../docs/game-testing.md#test-room)).

`src/testing/fake_server.ts` is an in-memory fake of the §9.7 routes (guest, register, login,
refresh with rotation and reuse detection, logout, upgrade, the Account and its settings) with
problem bodies, plus (M08) the Project documents with Revisions `r<n>`, uploads, the uploads
manifest and blobs; `putDocument(projectId, id, text)` changes a document behind a client's back. `createFakeServer().fetch` is one browser; `browser()` gives another cookie jar;
`intercept` answers first (outages, delays, HTML from another origin). Pass its `fetch` to
`createNetClient`, or to a headless Game through
`createGame({ headless: true, serverUrl, account: { enabled: true }, net: { fetch } })`.

Realtime tests (M09) run without network permissions:

- `src/testing/fake_realtime_rig.ts`: `createFakeRealtimeRig(serverOptions)` returns a fake clock,
  a fake realtime server on it and `client(options)` / `connected(options)` for clients wired to
  both.
- `src/testing/fake_realtime_clock.ts`: `now`, `wallClock`, `timers` and `await advance(ms)`,
  which fires due timers in order and lets the fake sockets deliver.
- `src/testing/fake_websocket.ts`: an in-memory WebSocket pair delivering through microtasks
  (`bufferedAmount` is settable for backpressure tests).
- `src/testing/fake_realtime_server.ts`: the handshake (version mismatch, unauthorized, JSON
  refusal, `refuse` for other reasons, Resume Tokens with a grace window), Pings, Rooms (quick
  join, create, join by Room id or Join Code, full, single-player mode, leave, replaced), owned
  updates with the ownership check (`room.rejected`), `validate` and `correct()` for Corrections,
  `disconnect()`, `dropAll()`, and `tick()` for one server Tick of delta Snapshots per member.
  `intercept` swallows client messages (timeouts, silent servers).
- M10, `server.authority` (`src/testing/fake_realtime_authority.ts`): networked Entities
  (`room.spawn({ stableId, networked: { delegated, transferable }, transform })`), ownership
  requests and releases (held and non-transferable denials, `revoked` to the previous Owner),
  delegation to the lowest reported RTT on `tick()` (`authority.rtt`, filled from `Ping.rttMs`),
  Entity messages (`authority.onEntityMessage` returns "deliver", "drop" or "consumed"), Game
  Actions (`authority.onGameAction` returns a result, a Game error, or null for no answer), Edit
  ops (`authority.addEditOp`, a full `EditOps` on join) and the Level flow
  (`authority.changeLevel` → `LevelChange`, `LevelReady` from every member → `LevelStart` with
  `room.spawnPoint`, which also fills `RoomJoined.spawn`). `src/testing/fake_game_protocol.ts` is a
  small hand-written Game protocol for tests.

## Responsibilities (M09 onward)

- WebSocket client and the generated protocol: message types in `src/generated/protocol.g.ts`,
  the MessagePack and JSON debug codecs in `src/generated/protocol_codec.g.ts`, loaded on demand
  when a socket opens (`src/realtime/protocol_codec_loader.ts`, M18 §2.3).
- Replication of ECS component data; clients simulate the entities they own and the server
  sanity-checks.
- Client-side prediction for owned entities, interpolation for remote ones (server tick 20 Hz).
- Interest management on the client: subscribe to entities in nearby chunks.

## Must NOT

- Import anything but `@toyart/core` (and `@toyart/world` for replication, M09 §2; layering test).
- Hand-edit anything in `src/generated/`; change `protocol/schema.ts` and run `deno task codegen`.
- Contain gameplay rules or authoritative validation (that is the C# server).
- Store or log tokens, or put them in URLs (S2).

## Dependencies

- `@toyart/core` (and `@toyart/world` for replication from M09).

No npm package: the protocol codec is generated over the in-repo MessagePack writer and reader
(`src/wire/`, ADR 0068).
