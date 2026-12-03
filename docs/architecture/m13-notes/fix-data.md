# M13 review fixes: data area

Implementation notes of the review fixes in `packages/net` (and the engine seams they touch). Each
bullet names the section of [m13-runtime-api.md](../m13-runtime-api.md) it belongs to.

## §7.1 Chunk requests

- Implementation note (fix): `ChunkRefused` is split by reason. `outOfBounds`, `outOfRange` and
  `notOpenWorld` stay sticky until `clearRefused()` (ring centre moved) as before. `unavailable`
  and `queueFull` are transient (§11.2, §18 TAE8959: "retries on the next want"): the Chunk is not
  marked refused, its wants wait for a back-off of `CHUNK_RETRY_DELAY_MS` (2 s), doubled after each
  further transient refusal up to `CHUNK_RETRY_MAX_DELAY_MS` (30 s) and reset by an answer, and then
  `client.chunks` requests it again by itself while it is still wanted. The logic lives in
  `packages/net/src/open_world/chunk_refusals.ts`.
- Implementation note (fix): `RealtimeChunks.retry(wants)` (and `OpenWorldLink.retry`) lifts any
  refusal or back-off of the Chunks and requests them.
- Implementation note (fix): flow control caps outstanding wants at
  `min(MAX_OUTSTANDING_CHUNK_REQUESTS, info.maxQueuedRequests)`, so an operator's
  `OpenWorld:MaxQueuedRequests` below 24 no longer causes `queueFull` refusals. The fake server now
  refuses with `queueFull` when a member's waiting wants reach `maxQueuedRequests`
  (`autoAnswer: false`).
- Implementation note (fix): `realtime_chunks.ts` is split without behaviour change into
  `chunk_request_types.ts` (limits and value types, re-exported), `chunk_request_queue.ts` (wanted,
  queued, outstanding), `chunk_refusals.ts`, `released_chunks.ts` (the LRU) and
  `receiveChunkSummary` in `summary_decode.ts`. The fake server's answers moved to
  `testing/fake_open_world_answers.ts`.

## §7.2 Released Chunks and rejoin

- Implementation note (fix): `RealtimeCritical` no longer clears the Critical Data store on a
  non-resumed `Welcome` (it still drops queued data and rejects previews). On `RoomJoined` it keeps
  the store when the Room is an Open World Room with the same `worldId` as the last one, mirroring
  `RealtimeChunks`; `RoomLeft`, `LevelChange` and joining any other Room still clear it. A rejoin
  therefore sends each wanted Chunk's known revision and gets no `CriticalData` that did not
  change. Until the next `RoomJoined`, the kept data stays readable through `criticalData`.

## §8.5 Hold

- Implementation note (fix): the hold's 60-Tick re-request uses `link.retry`, so a stalled Chunk is
  re-requested `now` even after a refusal. `open_world_stream.ts` `retryRefusals` also re-requests
  records whose data is `failed` when the ring centre moves; between centre moves a failed Chunk
  is retried by the client's back-off (the `unavailable` refusal that follows the
  `CriticalUnavailable`), so no extra engine timer is needed.

## §5 Frame budget (gap review, rejected)

- The report that `overBudgetFrames` misses a single slow unit describes the contract (§5: it
  "counts a scheduler bug, not a slow unit"); a single slow unit shows in `activation.maxMs`, which
  `probe:streaming` checks (§19.2). The CI shortening (60 s, `p95Ms`) is already recorded in the §19
  exit-criteria table. Per-Frame bookkeeping outside units is not part of the activation budget by
  the contract's definition; no change.
