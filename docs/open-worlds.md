# Open Worlds

An **Open World** is a Level that streams: a Game World of any size, generated Chunk by Chunk
from the Level's Level Recipe on the Game server, shared by up to 64 Players in one **Open World
Room**, with Players' builds and terrain sculpting kept in per-Chunk Edit Layers. This guide shows
how to make one, how streaming behaves, how Players and editors change the world, and what to watch
for in shading and generation. The binding contract is
[M13 runtime API](architecture/m13-runtime-api.md); the decisions are ADRs
[0086](adr/0086-open-worlds-are-levels-hosted-as-one-shared-room.md) to
[0091](adr/0091-snapshot-send-budget-and-relevance-tiers.md).

Try it: `deno task dev`, then open http://localhost:5080/?level=openWorld (or
`deno task dev --clients 2 --level openWorld` for two Players). The sandbox's
`content/levels/open-world.level.json` streams the Recipe `openworld.sample`; the Game template
ships `level.openworld` with the Recipe `openworld.meadow`.

## Making a Level an Open World

Add `settings.openWorld` to a Level document that already names a Level Recipe in
`settings.recipe` (Level format v5):

```json
"settings": {
  "openWorld": { "seaLevel": 0 },
  "recipe": { "name": "openworld.sample", "seed": 13, "overrides": {} }
}
```

| Key               | Default            | Meaning                                                                     |
| ----------------- | ------------------ | --------------------------------------------------------------------------- |
| `rings.simulate`  | 1                  | Chunks (Chebyshev) around the Player with colliders and simulation          |
| `rings.render`    | 3                  | Chunks drawn with full content (Recipe Entity, proxies' visuals, Kit Grids) |
| `rings.lowDetail` | 6                  | Chunks drawn as a low-detail terrain (Chunk Summary) only                   |
| `bounds`          | `null` (unbounded) | `{ minX, minZ, maxX, maxZ }` inclusive Chunk Keys; nothing streams outside  |
| `seaLevel`        | `null`             | Height in m of a camera-following water surface                             |

Rules: `0 ≤ simulate ≤ render ≤ lowDetail ≤ 16`; the Level's `chunk` is the **home Chunk** and must
lie inside `bounds`; a missing `settings.recipe`, bad radii or bounds and a non-finite sea level are
TAE7503 (client) and make the Level invalid on the server (TAE8944). Every key may be left out.

The Recipe runs **per Chunk**: its critical steps (`terrain@1`, `layout@1`, `placements@1`) on the
server for every Chunk a Player needs, its cosmetic steps on each client. `terrain@1` noise is
seamless across Chunks, so neighbouring Chunks meet without seams. A layout step makes the same
maze shape in every Chunk; most Open World Recipes use terrain and placements only. Entities in
the Level document belong to the home Chunk.

An Open World needs the Game server: offline the client logs TAE9025 once and shows only the home
Chunk.

## Rooms and Players

Join, quick join and create for an Open World Level all land in its one Open World Room
(`RoomInfo.openWorld` is true), with up to `ToyArt:MaxPlayersPerWorld` (64) Players; a full world
refuses with TAE8908. Level changes are refused there (TAE8958). The Player Character spawns at its
Player save, else a Level spawn point, else a critical spawn point of the home Chunk.

`game.openWorld` exists in every Game; `active` is true in an Open World Room. Dev and automation
builds expose it as `__toyart.openWorld`, with `withhold(key, on)` to simulate a stall.

```ts
game.openWorld.stats(); // origin, Recenters, activation and generation timing, Chunks per state, stalls
game.openWorld.chunk({ x: 2, z: -1 }); // state, desired state, data, revision, editSeq, colliders, stalled
await game.openWorld.whenSettled(); // every simulate and render Chunk is built
game.openWorld.teleport({ x: 20_000, y: 30, z: 20_000 }); // TAE9026 outside bounds
```

## Streaming

Every client runs **Streaming Rings** around its Player (or `game.openWorld.focus`). The **ring
centre** is a Chunk; it moves to the Player's Chunk once the Player is more than 16 m outside the
current one, so walking along a border does not thrash. Each Chunk's desired state is `simulate`,
`render`, `lowDetail` or `unloaded` by its Chebyshev distance from the centre.

- The client requests what it needs by Chunk Key: `full` (Critical Data, the Chunk's Edit Layer
  and a subscription to later edits) for simulate and render Chunks, `low` (a 17 × 17 Chunk
  Summary with edits applied) for low-detail Chunks; `now` for the simulate ring, `ahead`
  otherwise. Chunks that leave every ring are released; full Chunks stay in an LRU of 64 for a
  quick return trip.
- The server checks every request against the Player's server-known Chunk (refusals: outside
  bounds TAE8956, beyond the low-detail radius + `RequestSlack` TAE8962, more than 32 queued
  TAE8963) and answers at most 4 Chunks per member per Tick, nearest and `now` first.
- The client builds each Chunk in units (low terrain, full content, colliders, and their removal)
  under a **2 ms per-Frame budget** (PERF-10). Colliders exist only in the simulate ring; low-detail
  Chunks have none. Render Chunks two or more from the centre run their Recipe with `lod = 1` and
  half the decor density.
- Each Chunk gets an asset bundle (`"chunk:x,z"`, the Prefabs its Edit Layer places): `visible` for
  render and simulate Chunks, `near` for low-detail, `prefetch` one ring ahead of the Player's
  motion.

**Stalls.** When an owned body or character enters a Chunk whose colliders are not built yet, it
is held at the shared border (a soft wall 0.05 m inside, never a fall), the Chunk is re-requested
`now`, and after 300 ms the Overlay shows a polite loading hint (`engine.openWorld.loadingHint`).
A hold longer than 10 s logs TAE9027. Dynamic bodies in Chunks that leave the simulate ring are
frozen; owned networked ones are released so the server keeps their last state.

## Building and sculpting

Players and editors change the Game World through two built-in Game Actions; the server checks,
applies and broadcasts them, and clients only replay ops in sequence order.

```ts
await game.openWorld.editKitPiece({ x: 0, z: 0 }, {
  kit: "kit.stone-wall",
  cellSize: 2,
  layerHeight: 1,
  x: 4,
  y: 0,
  z: 10,
}); // { ok: true, result: { chunkX, chunkZ, seq } } or { ok: false, code, key }

await game.openWorld.editTerrain({
  mode: "raise", // raise, lower, smooth, flatten, paint
  center: { x: 40, y: 0, z: 30 },
  radius: 4,
  strength: 0.5, // m for raise/lower, 0..1 for smooth/flatten
});
```

- A brush touches every sample (1 m spacing) within its radius, across Chunks, with the falloff
  `(1 − (d / r)²)²`; it writes one `terrain` op per touched Chunk (summed millimetre deltas and
  painted materials). Border samples go to both Chunks, so seams stay closed.
- A Kit Piece op sets or clears one cell of a Kit Grid in the Chunk (`piece` `"auto"` picks the
  piece from the neighbours, as the editor's Kit brush does).
- Other Players subscribed to the Chunk see an op within 2 server Ticks.
- In C#, Rule Handlers call `context.Room.Edits.Terrain(brush)`, `PlaceKitPiece` and
  `RemoveKitPiece`; server code skips the permission and quota checks.

**Permissions and quotas** (`ToyArt:OpenWorld`): `EditPermission` is `Players` (default, any
member), `Editors` (Project editors) or `None`; refused edits fail with TAE8951. Each Account may
make `EditsPerSecond` (10) edits per second with an equal burst; more fail with TAE8952. A brush
larger than `MaxBrushRadius` (32 m), a delta beyond ±100 m or an invalid Kit Piece is TAE8954; an
edit touching a Chunk that is not loaded is TAE8953. `RoomJoined.openWorld.canEdit` and
`editsPerSecond` tell the client the rules.

**Compaction and resync.** Every 256 new ops per Chunk (`CompactEvery`) the server folds its Edit
Layer: place then remove disappears, modify folds into place, terrain deltas sum, the last Kit Piece
per cell wins. `compactedThrough` marks the last folded seq. A client that reconnects or returns to
a Chunk asks with the revision and edit seq it knows: it gets only newer ops, or the whole compacted
layer (`reset`) when its seq is older than `compactedThrough`.

The editor's **Terrain** tool (`T`) and **World Map** panel use the same actions; see
[editor.md](editor.md#open-worlds).

## Server Chunks

The Open World Room keeps a **Chunk slot** per Chunk in use: Loading (its Edit Layer and persistent
Entities from SQLite, its Critical Data from the cache or a generation), Active (a member subscribes,
a Player Character is within one Chunk, or an owned Entity is in it) and Idle. An Idle slot is
flushed and evicted after `ChunkEvictAfter` (120 s); reactivation reproduces it exactly, minus
non-persistent Entities. The Room never touches SQLite or generates on its own thread.

| `ToyArt:OpenWorld` option | Default   | Meaning                                                         |
| ------------------------- | --------- | --------------------------------------------------------------- |
| `ChunkEvictAfter`         | 120 s     | Idle time before eviction                                       |
| `ActivationRadius`        | 1         | Chunks around each Player Character kept Active                 |
| `RequestSlack`            | 1         | Extra Chunks allowed beyond the low-detail radius               |
| `MaxQueuedRequests`       | 32        | Queued Chunk wants per connection                               |
| `ChunkSlotsPerSecond`     | 32        | New Chunk slots one connection may start per second             |
| `MaxChunkSlots`           | 16384     | Chunk slots one Room holds at most for requests                 |
| `ChunkBytesPerSecond`     | 128 KiB/s | Chunk reply bytes per member and second (own bucket, 1 s burst) |
| `MaxChunkRepliesPerTick`  | 4         | Chunk replies per member per Tick                               |
| `CompactEvery`            | 256       | New ops per Chunk between compactions                           |
| `EditPermission`          | `Players` | `Players`, `Editors` or `None`                                  |
| `EditsPerSecond`          | 10        | Per Account, burst equal to the rate (0 = unlimited)            |
| `MaxBrushRadius`          | 32 m      | Largest brush                                                   |

Invalid values stop the server at start with TAE8961. Snapshots in every Room follow relevance
tiers and a 16 KB/s send budget per member (see [multiplayer.md](multiplayer.md#bandwidth)). Chunk
replies have their own allowance of `ChunkBytesPerSecond` per member, so terrain streaming never
takes Snapshot bytes and keeps up with a Player Character flying at 50 m/s.

## Generator Versions and upgrades

An Open World pins the Generator Versions it was created with (ADR 0090): the first generation
records a **Generator pin** per critical step in `world_generator_pins`, and every later Chunk uses
that version, so a Generator Version bump never changes an existing Chunk. A pinned version that is
no longer registered fails the Chunk with TAE8955; keep old versions registered.

Upgrading is explicit: `POST /api/worlds/{worldId}/upgrade` (Project editors; body
`{ "chunks": [{ "x": 0, "z": 0 }] }` or `{ "chunks": null }` for every generated Chunk), the World
Map's "Upgrade" button, or `IOpenWorlds.UpgradeAsync` in C#. Upgraded Chunks get the Recipe's
current versions, a new revision, and their Edit Layer (sculpting included) reapplied on the new
heights. `GET /api/worlds/{worldId}/chunks` lists every Chunk with its state, revision, ops and
versions. Details in [critical-generators.md](critical-generators.md#open-worlds-pins-and-upgrades).

## Large coordinates

World Positions are float64; render and physics run relative to the **Floating Origin**. When the
focus is more than 1000 m from the origin in x or z, the engine **Recenters** at the start of the
Tick: the origin snaps to the focus rounded to a 1024 m tile (`FLOATING_ORIGIN_TILE_M`), physics
shifts in the same Tick and render in the next Frame. World Positions, Chunk Keys, replicated
positions (Chunk-local millimetres) and `game.stateHash()` never change on a Recenter. Pass
`createGame({ floatingOrigin: { threshold, tile } })` to tune it (TAE9024 for invalid values).

**Periodic shading.** Anything procedural that samples world-like positions in a shader (detail
noise, the placeholder checker, wind sway, water waves) must be periodic with 1024 m, or it would
jump at a Recenter. Use the TSL helpers `periodicNoise`, `periodicFractalNoise` and `periodicPhase`
(`packages/render/src/backend/materials/periodic.ts`); a scan test fails on raw `positionWorld`
outside the allowlist. Cosmetic Generators seed from Chunk Keys and Chunk-local positions, never
from absolute float positions.

## Water

`seaLevel` spawns a runtime Entity `"sea"` with the `water` Component following the camera. Any
Entity may carry `water` (a square of `size` m): flat color bands by depth, foam lines at the shore,
gentle periodic waves, a sky Fresnel reflection on `high`. Colors and numbers are in
[art-style/principles.md](art-style/principles.md#101-water).

## Testing and measuring

- Headless tests use `createGame({ headless: true })`; `game.openWorld` is inactive without a Room.
- e2e: `apps/sandbox/e2e/large_coords.e2e.ts` (20 km and 1,000 km), `streaming.e2e.ts` (a 50 m/s
  flight and a withheld Chunk), `world_edits.e2e.ts` (a Kit Piece between two pages, restart and
  resync); each runs the DevHost in its own CI shard. The 2-Tick arrival, the edit quota and the
  Chunk request limits are `RoomFixture` tests on the server Tick since M24
  (`RoomFixtureNetworkTests`, `EditQuotaTests`, `ChunkRequestLimitTests`).
- `deno task probe:streaming` flies 50 m/s for 5 minutes on a real GPU and fails above 2 ms
  activation or 8 ms generation per Chunk; `deno task template:smoke --mode run` settles the
  template's Open World.
