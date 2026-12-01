# M09 Protocol and Rooms

**Status:** done (branch `feat/m09-protocol-and-rooms`; CI and merge pending) · **Depends on:** [M06](m06-server-foundations.md) · **Features:** 28 · [Roadmap](README.md)

## Goal

Two browser tabs join the same Room and see each other's characters move smoothly. Messages come from
the shared schema, travel as MessagePack over WebSockets, each client simulates the Entities it owns and
the server validates their updates. Single-player runs as a one-Player Room on the same code path.

## Why now

Distributed Authority shapes how Components replicate, how prediction works and what the server stores.
Starting it after the server foundations and before procedural and Open World work keeps those later
systems honest about ownership and bandwidth from the start.

## Scope

| Area          | Feature IDs                                                            | Notes                                                                                                                                                                           |
| ------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Wire protocol | NET-01, NET-03, NET-04, NET-21, QA-06, SEC-03                          | WebSocket transport (5 s heartbeat), MessagePack both sides, JSON debug mode, versioning, round-trip tests, decode limits; extends the M00 DSL with arrays, enums, nested types |
| Sessions      | NET-05, NET-06, NET-15, SRV-04, SRV-06, SRV-29, SEC-13, UI-17          | Token handshake, Rooms with join codes, reconnect (60 s grace), WebSocket endpoint, Room manager, single-player mode, origin checks, connection screens                         |
| Replication   | NET-08, NET-10, NET-12, NET-13, NET-14, NET-18, SRV-05, SRV-27, SRV-34 | Ownership, delta Snapshots (1 mm quantization), prediction, 100 ms interpolation, clock sync, 20 Hz tick, Entity store, opaque Components                                       |
| Validation    | SRV-17, SEC-07                                                         | Max speed / teleport checks; updates for non-owned Entities dropped and logged                                                                                                  |
| Tooling       | NET-20, NET-30, DEV-22                                                 | Diagnostics overlay + latency/loss simulation, headless Deno client, `deno task dev --clients N`                                                                                |

## Deliverables

- `packages/net` (transport, replication, prediction, interpolation) and generated `protocol.g.ts`.
- `ToyArtEngine.Server` Rooms module, tick loop, Entity store; MessagePack-CSharp source-generated types in
  `ToyArtEngine.Protocol`.
- A minimal player spawn on join (groundwork for NET-27, completed in M10).

## Exit criteria

- QA-06: every message type encodes in TS and decodes in C# and back, using generated fixtures.
- `deno task dev --clients 2` opens two tabs with separate guests in one Room; each sees the other move with
  no visible jitter at 20 Hz; with simulated 150 ms RTT and 2 % loss the own character still responds on
  the next frame.
- Integration tests: updates for a non-owned Entity are dropped and logged; a teleport beyond the configured
  distance is corrected; an oversized or too-deep message is rejected before game code; a foreign `Origin`
  is refused.
- Closing a socket triggers reconnect with backoff and resumes within the 60 s grace window.
- A protocol version mismatch shows the version screen with a reload button.
- A Game-defined Component with no C# type replicates to the other client as an opaque blob (<= 4 KB).
- A headless `@toyart/net` client in `deno test` joins a Room and receives Snapshots.

## Demo

Two tabs side by side in the platformer course, the diagnostics overlay showing RTT and bytes/s; toggle
latency simulation and the JSON debug mode live.

## Dependencies

M06 (hosting, auth tokens, rate limits). M02 (controllers to predict), M04 (serialization, stable IDs).

## Risks / open questions

- MessagePack-CSharp source generation under Native AOT: verify in the M06 AOT CI job on day one.
- Float64 World Positions vs quantized Chunk-local encoding: one encoder for both Levels and Open Worlds.
- Prediction correction smoothing (100 ms) must not fight the platformer feel knobs; test with recordings.

## Related ADRs

[0008](../adr/0008-distributed-authority-multiplayer.md), [0010](../adr/0010-schema-first-messagepack-protocol.md),
[0020](../adr/0020-multiplayer-scale-and-tick-model.md), [0021](../adr/0021-server-always-present-and-csharp-rule-handlers.md)
