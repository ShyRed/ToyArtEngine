# M18 implementation notes: S (server and soak)

Notes of stream S on places where [the M18 contract](../m18-runtime-api.md) left a choice open or
could not be followed as written. Each names the contract section; the contract itself is
unchanged.

- Implementation note (s): §5.4. The Tick phases map onto the existing Room tick code like this:
  `messages` is the inbox drain and the grace-window expiry; `simulation` is the delegated
  authority step and the Gameplay Kit step; `actions` is the Game Action and Rule Handler step;
  `persistence` is the Game World flush and the Edit Layer step; `interest` is the Chunk index sync
  plus each member's interest set (hoisted out of the per-member Snapshot build); `snapshots` is
  the rest of the Snapshot send; `other` is the Critical Data step, the Open World step, the
  server-tick counter and closing an empty Room. Time is charged to the phase that was entered
  last, so the phases add up to the whole Tick.
- Implementation note (s): §5.4. `tickProfile` and `tick` in the admin Room detail are null when
  the Room does not answer within the snapshot timeout (the same case as `responding: false`).
  In `process`, `gcHeapBytes` is the managed heap size after the last collection
  (`GC.GetGCMemoryInfo().HeapSizeBytes`) and `gcCollections` counts generation-0 collections
  (`GC.CollectionCount(0)`), which include every higher-generation collection.
- Implementation note (s): §15.2. The benchmarks use `RoomFixture` for host composition only. The
  Server grants `InternalsVisibleTo` to `ToyArtEngine.Server.Bench`; the Room bench joins 64
  members through the Room manager with its own `IRoomClient` that keeps only `RoomJoined`
  (the fixture client keeps every message, which grows without bound over 800 Ticks) and feeds
  owned updates directly.
- Implementation note (s): §15.2. `server/room.snapshot.encode64` reports `meanMs` like every
  other case; it encodes one full Snapshot with 63 spawns built without the downstream budget, so
  the number does not depend on what the budget let through in the previous Tick.
- Implementation note (s): §15.2. `server/critical.chunk` turns the Critical Data cache off and
  goes through the generation service, one distinct Chunk per run (4 warm-up, 30 measured).
- Implementation note (s): §16.3. The warm-up excluded from the gates is min(60 s, half the run),
  so a one-minute smoke soak still has samples to judge.
- Implementation note (s): §16.3. A desync round compares A's latest Snapshot position of B with
  the positions B sent in the window [T − 3 s, T + 0.5 s] of estimated server time T. A pair in
  which A has not seen B yet (B outside A's interest) is recorded with a null distance and
  skipped; the gate fails when a run makes no comparison at all.
- Implementation note (s): §16.2. Bots send no Components; the first owned update carries the
  `prefab` only. A bot's downstream bytes come from the realtime client's statistics, counted
  before the network simulator.
- Implementation note (s): §16.3, §16.1. The desktop browser session uses quality `medium` (SwiftShader
  has no GPU); the mobile session uses low quality, 390×844 with touch at scale 3 and a 4× CPU
  throttle. Without `--url`, the soak DevHost serves the sandbox through its Vite command
  (`deno task dev:vite`, port 5173).
- Implementation note (s): §16.1. The soak DevHost is configured through environment variables
  only: a fresh database under a temp folder, a random Admin API Key, raised auth rate limits,
  `Logging:LogLevel:Default=Warning`, and `MaxPlayersPerWorld` raised when bots plus the browser
  exceed 64.
