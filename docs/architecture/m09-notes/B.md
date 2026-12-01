# M09 implementation notes: stream B (server: realtime endpoint, Rooms)

Deviations from the [M09 runtime API contract](../m09-runtime-api.md) and decisions it left open.

## Files and ownership

- Implementation note (B): the stream B worktree started at `58e46c6` without stream A's commit;
  it was fast-forwarded to `76bf9c2` before any work.
- Implementation note (B): per the stream B task, B updated `server/src/ToyArtEngine.Server/README.md`
  (contract §16.1 lists it under E): public API, the `ToyArt:Realtime` table, the pipeline order,
  `/ws` and `persistent` in the endpoint table, log categories, metrics and modules.
- Implementation note (B): `ToyArtEngine.Server.csproj` now references `ToyArtEngine.Protocol`, so the
  Server NuGet package depends on the Protocol package (same lockstep version).
- Implementation note (B): new folders `Realtime/` (`RealtimeEndpoints`, `RealtimeOriginPolicy`,
  `RealtimeConnection` + `.Send.cs`, `RealtimeHandshake`, `RealtimeHub`, `PlayerRegistry`,
  `MessageRateLimiter`, `RealtimeCodec`, `RealtimeLog`, `RealtimeServices`) and `Rooms/`
  (`RoomManager`, `Room` + `.OwnedUpdates.cs`, `RoomCommand`, `RoomMember`, `ServerEntity`,
  `ComponentNameTable`, `SnapshotBuilder`, `SanityChecks`, `RoomSettings`, `RoomTickLoop` with
  `TickSchedule`, `RoomIds`, `IRoomClient`, `Player`, `RoomsLog`). Only `RealtimeEndpoints`
  (`Path`), `RealtimeOptions` and `RealtimeValidationOptions` are public.
- Implementation note (B): `tools/server/realtime_smoke.ts` (+ `realtime_smoke_test.ts` with a fake
  socket) holds the `/ws` step of `server:smoke`; `aot_smoke.ts` calls it after the guest sign-in. It
  imports `packages/net/src/generated/protocol.g.ts` directly (not `mod.ts`) and quick joins
  `level.smoke`. Verified locally against a running (non-AOT) DevHost over Deno's `WebSocket`.

## Needed elsewhere (not done by B)

- Implementation note (B): `ErrorCodeDocsTests.EveryCodeHasAHeadingAndAnAnchor` fails until
  `docs/errors.md` (stream E) has a `## TAE89nn <title>` heading and `<a id="tae89nn"></a>` anchor for
  TAE8901–TAE8916, titles as in §13 (`WebSocket origin refused`, `Protocol version mismatch`,
  `Realtime handshake failed`, `Message too large`, `Message rejected`, `Update for a non-owned
  Entity`, `Owned update corrected`, `Room full`, `Room not found or invalid Level`, `Room limit
  reached`, `Not available in single-player`, `Component blob rejected`, `Message rate limit
  exceeded`, `Slow consumer disconnected`, `JSON debug mode disabled`, `Player replaced`). Every
  other server test passes.
- Implementation note (B): the root `deno.json` `server:smoke` description (stream D owns the file)
  should mention the realtime Room step; its permissions already suffice.
- Implementation note (B): `docs/errors.md` should give the HTTP status B assigned to each TAE89xx
  (`ServerErrors.StatusCodeOf`, required by `EveryServerCodeAnswersAStatus`): 8901 403, 8902 400,
  8903 400, 8904 413, 8905 400, 8906 403, 8907 422, 8908 409, 8909 404, 8910 503, 8911 409, 8912 413,
  8913 429, 8914 503, 8915 403, 8916 409. Only 8901 and 8903 are real HTTP answers (before the
  upgrade); the others are codes of protocol messages and log lines.

## Options and errors

- Implementation note (B): `Realtime:Mode` and `Realtime:Validation:ClientTeleports` are strings
  (`RealtimeOptions.RoomsMode`/`SinglePlayerMode`, `RealtimeValidationOptions.AllowTeleports`/
  `DenyTeleports`, case-insensitive), not enums, so an unknown value is a TAE8503 problem instead of
  a configuration binder exception.
- Implementation note (B): extra TAE8503 rules so `Welcome` can always carry the values:
  `TickRateHz` at most 240, `ChunkSizeMeters` a whole number (sent as int32),
  `MaxMessageBytes` at least 1024, `MaxMessageDepth` 2–256 (`ProtocolLimits`' range),
  `MaxComponentBytes` 1–4096, `HeartbeatInterval` at least 100 ms, `Timeout` at least 1 s.
- Implementation note (B): log categories `ToyArtEngine.Realtime` and `ToyArtEngine.Rooms` are in
  `ToyArtLogCategories.All` under the keys `realtime` and `rooms` (the TS logger has no such
  categories yet; the C#-to-TS naming rule still holds).
- Implementation note (B): `Disconnect` for `timeout` and `serverShutdown` carries an empty `code`
  (the contract names no code for them). `Refused serverFull` uses TAE8903 and is sent right after
  the upgrade (before `Hello`), when the connection count is over `MaxConnections`.

## Endpoint and connections

- Implementation note (B): the origin check runs before the upgrade check, so a plain `GET /ws`
  from a foreign origin answers 403 TAE8901 (not 400). Origins compare scheme, host and port with
  default ports made explicit (`https://localhost` equals `https://localhost:443`).
- Implementation note (B): the send queue is one unbounded channel with a pending counter instead
  of a bounded channel of 64: `TryEnqueueSnapshot` refuses at 32 pending (half of the TUNED 64), and
  control messages are always queued, so a Room's tick thread never blocks and nothing but Snapshots
  is ever skipped. A stuck client is caught by the slow-consumer timeout.
- Implementation note (B): close statuses: refusals, `malformedMessage`, `rateLimited` and
  `slowConsumer` 1008; too large 1009 (no `Disconnect` message, nothing decoded); `timeout`,
  `kicked`, `replaced` 1000; `serverShutdown` 1001. After the close frame the peer gets 2 s to answer
  before the socket is aborted.
- Implementation note (B): the rate limit runs after decoding (contract order) and counts every
  message, `Hello` and `Ping` included. "Over the limit for 2 s straight" means: from the first
  dropped message until an accepted message leaves the bucket at least half full (a client that
  keeps sending faster than the rate never refills to half).
- Implementation note (B): also malformed (TAE8905, close 1008): a second `Hello`, a `toClient`
  message, and an `OwnedUpdate` whose `playerId` is not the connection's Player (path
  `OwnedUpdate.playerId`, §9.8 step 1). Decode failures of the JSON form use the same handling.
- Implementation note (B): the handshake also refuses an Access Token whose Session is revoked (the
  same check as the HTTP authentication handler), besides `AccessTokens.Validate` and the Account.
  A non-empty but dead Resume Token falls back to the Access Token (a new Player, `resumed: false`).
- Implementation note (B): a resume onto a Player whose old connection is still open (half-open
  socket) aborts the old connection without a message; its close does not start a grace window.
- Implementation note (B): resume tokens of Players outside any Room expire by wall time in the
  registry; Players in a Room expire on the Room's Tick clock (`Player.TryExpire` under a lock
  decides races with a concurrent resume). The registry sweeps dead tokens at most once a second.
- Implementation note (B): `toyart-json` on a server without JSON debug mode: the upgrade is
  accepted with `toyart-json`, `Refused jsonDebugDisabled` is sent as JSON text, then close 1008.

## Rooms

- Implementation note (B): joining another Room while in one leaves the old Room silently (no
  `RoomLeft`): the old and new Rooms tick on different threads, so a `RoomLeft` could arrive after
  the new `RoomJoined`. A join of the Room the Player is already in answers `RoomJoined` again and
  sends a full Snapshot.
- Implementation note (B): when a resume races the end of the grace window in the Room (the Room
  already removed the member), the Room answers `RoomLeft{ requestId: 0, reason: graceExpired }` to
  the new connection.
- Implementation note (B): a full Snapshot carries the whole Component name table (as
  `RoomJoined` does), so a client can rebuild its table after a resume; deltas carry only new
  entries.
- Implementation note (B): `RoomRefusalReason.busy` is never sent in M09.
- Implementation note (B): `RoomInfo.players` in `RoomList`, `Welcome` and quick-join ranking counts
  reserved seats; `Snapshot.players` and `RoomJoined.room.players` count the Room's members (Players
  in the grace window included). They differ only while a join or leave is in the inbox.
- Implementation note (B): `ServerEntity` stores the transform and velocity as value records
  (`TransformState?`, `VelocityState`) instead of the generated `NetTransform`/`NetVector` classes,
  so baselines compare by value; the component map is `Dictionary<int, ComponentState>` as specified.
- Implementation note (B): blobs over `MaxComponentBytes` are counted as
  `toyart.realtime.rejected{reason=componentTooLarge}`; blobs with an id outside the Room's table are
  logged (TAE8912) but not counted, because the contract's tag list has no value for them.
- Implementation note (B): a 4097-byte blob never reaches a Room: the schema's `bytes(4096)` makes
  the decoder refuse the whole message (TAE8905). TAE8912 for size happens when `MaxComponentBytes`
  is below 4096; `ComponentBlobTests` covers the wire case, the option case and the in-Room case.
- Implementation note (B): the sanity checks use the Tick's server time for `dt` (deterministic and
  testable through `Room.Tick`), clamped to 50 ms–1 s. A teleport-flagged update is judged before the
  distance checks; the first placement (step 3) is not altitude-checked, following the step order.
- Implementation note (B): the TAE8906/TAE8907 log limit (once per 10 s per code and Net Id) is kept
  per Room member, so it survives a resume of the same Player.
- Implementation note (B): `TickSchedule` (internal) holds the absolute-deadline arithmetic, so
  `TickLoopTests` cover it without timers; the loop itself is tested with a manual `TimeProvider`.
  A Tick that throws is logged (error) and the loop goes on.
- Implementation note (B): `RoomManager.PostOwnedUpdate`, `OnDisconnected` and `OnResumed` are
  static (they only post to the Player's Room).
