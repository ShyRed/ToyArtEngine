# 0071. Replication: quantized transforms, opaque Components and remote copies

- Status: Accepted
- Date: 2026-12-01

## Context

M09 replicates Entities between clients through the server under Distributed Authority (ADR
0008): the Owner simulates, the server validates, everybody else interpolates. Choices needed:
how positions travel (Levels today, Open Worlds of thousands of kilometres in M13), which
Components travel and how the server stores the ones it has no type for (SRV-34), where a Player
Character first appears (NET-27 arrives fully in M10), and how a remote copy of a Player Character
avoids running the local Player's controller.

## Decision

- **Positions:** Chunk Key `(x, z)` plus a Chunk-local offset in whole millimetres, `y` absolute in
  millimetres (int32 each). Precision is 1 mm at any distance from the origin and the same encoder
  serves Levels (one Chunk) and Open Worlds. Rotations use smallest-three, 10 bits per component
  plus a 2-bit index in one `uint32` (about 0.1° error). Velocities are millimetres per second.
  TS and C# share the test vectors in `schemas/fixtures/net-quantization.json`.
- **Replicated Components** are listed by the Game (`multiplayer.replicate`; `characterState` by
  default, so remote animation works). `transform` is always replicated as the typed fields above.
  Every other Component travels as an **opaque blob**: its save-purpose encoding (Entity references
  as Stable IDs) in MessagePack, at most 4 KB. The server stores and forwards blobs without decoding
  them; only Components that Rule Handlers or sanity checks read will get a schema entry (M10). A
  per-Room table maps Component names to small integer ids, built from the names each client
  declares when it joins.
- **The Owner places its Player Character.** On join the server creates the Player Character's
  record (net id, Owner) without a position; the owning client spawns it as usual (Level spawn
  point) and its first owned update places it, exempt from the teleport check once. Other clients
  see it from then on. Server-chosen spawn points come with NET-27 in M10.
- **Remote copies** are spawned by the Game's `spawnRemote` hook, by default from the Prefab the
  Owner reported, with local-only Components stripped (`playerInput`, `characterIntent`,
  `characterController`, `atSpawnPoint`, plus the Game's list). A stripped character controller
  becomes a kinematic capsule body of the same size on the same collision layer, so local Player
  Characters still collide with remote ones. Remote Entities carry `netRemote`, which Behaviors
  exclude when they must not simulate a copy.
- **Sanity checks correct, they do not re-simulate.** The server compares each owned update with
  the last accepted one (speed with a tolerance, teleport distance); a failed check sends a
  Correction with the last accepted state, which the Owner applies by snapping (beyond 2 m) or by
  spreading the error over 100 ms.
- **Remote copies follow their Level.** Each owned update carries the Owner's current Level; clients
  show remote Entities of their own Level only.

## Consequences

Positive:

- Custom TS Components replicate with no C# code; the server stays small.
- One position encoder for every Game World; 1 mm everywhere.
- The Player Character's spawn rules stay in the Game's Levels, unchanged for single-player.

Negative:

- A modified client can place its Player Character anywhere once per join and teleport within the
  allowed rate; acceptable for the co-op and casual games of ADR 0008, closed by server spawns in
  M10.
- Remote copies need a sensible strip list; a Behavior that moves any Entity with some Component
  must learn to skip `netRemote`.

## Alternatives considered

- **float64 positions on the wire.** 24 bytes per position instead of about 15 and no shared
  precision rule with Chunk-local storage.
- **Typed C# records for every Component.** Every Game Component would need C#, contradicting
  ADR 0021.
- **Server-chosen spawn points in M09.** Needs the server to read Levels and spawn rules: NET-27 in
  M10.
