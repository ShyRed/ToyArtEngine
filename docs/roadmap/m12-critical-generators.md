# M12 Critical Generators

**Status:** in progress · **Depends on:** [M09](m09-protocol-and-rooms.md), [M11](m11-procedural-building-blocks.md) · **Features:** 15 · [Roadmap](README.md)

## Goal

Deterministic, seeded and versioned C# Critical Generators run on the server and produce terrain
heights, Level/dungeon layouts, spawns and gameplay object proxies. Clients receive this compact Critical
Data, dress it with Cosmetic Generators and collide with it, and never regenerate it themselves.

## Why now

Critical Data is the shared ground truth that Open Worlds (M13), NPC navigation and server sanity checks
depend on. Building it for a single Chunk first isolates determinism, caching and delivery from streaming.

## Scope

| Area                | Feature IDs                              | Notes                                                                                                                                                                  |
| ------------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Framework           | PROC-20, PROC-25, PROC-26, SRV-16, QA-05 | `Generate(seed, params, chunkKey)` via DI, determinism rules, SQLite cache keyed by (gameWorld, chunkKey, generator, version, seed), background workers, golden hashes |
| Built-in generators | PROC-21, PROC-22, PROC-24, PROC-30       | Terrain heights 65 x 65 per 64 m Chunk, layouts, spawns/resources/loot, gameplay object proxies                                                                        |
| Delivery            | PROC-28                                  | Quantized MessagePack Critical Data messages in the protocol schema                                                                                                    |
| Client side         | PROC-10, PHY-21, PHY-23                  | Terrain mesh, skirts and splat from heights; heightfield and proxy colliders                                                                                           |
| Live editing        | PROC-29, EDT-11                          | Editor parameter change -> server regenerates (300 ms debounce) -> push; cosmetic params preview instantly                                                             |

## Deliverables

- `ToyArtEngine.Server` Generators module (`ICriticalGenerator`, cache repository, worker queue).
- Built-in terrain, layout and spawn Generators with golden-hash fixtures under `server/tests/`.
- Client terrain dressing in `packages/procgen`, heightfield/proxy colliders in `packages/physics`.

## Exit criteria

- QA-05: golden output hashes per Generator + version + seed pass on linux-x64 and linux-arm64 CI runners; a
  hash change without a Generator Version bump fails CI.
- One 65 x 65 terrain Chunk generates in <= 20 ms on the CI runner (PERF-04 share).
- A second request for the same Chunk is served from the SQLite cache; bumping one Generator's version
  invalidates only its rows (test).
- In the template Game, a Level built from a layout Recipe is playable: the character walks on server
  terrain, collides with tree/rock proxies, and collision never depends on cosmetic meshes.
- Changing a terrain parameter in the editor updates the Level on all connected clients within 1 s; changing
  a cosmetic scatter parameter updates instantly on the editing client only.
- A code search shows no Critical Generator logic in `packages/` (clients only decode Critical Data).

## Demo

Open a generated dungeon Level in the editor, drag the "room count" slider and watch the server rebuild
the layout in both connected tabs while grass and rocks re-dress locally.

## Dependencies

M09 (transport for delivery and live pushes), M11 (Recipes, seed derivation, terrain dressing primitives),
M06 (SQLite), M08 (editor inspector for Recipes).

## Risks / open questions

- Floating-point determinism across x64 and arm64: prefer integer or fixed-point noise; forbid
  `Math.Sin`-style APIs in Generators unless covered by golden tests.
- GitHub-hosted arm64 runner availability; fallback is a scheduled job or self-hosted runner.
- Critical Data size per Chunk (target <= 16 KB compressed) and quantization precision for heights.

## Related ADRs

[0017](../adr/0017-critical-server-cosmetic-client-generation.md), [0010](../adr/0010-schema-first-messagepack-protocol.md),
[0011](../adr/0011-sqlite-with-handwritten-repositories.md), [0016](../adr/0016-chunk-grid-streaming.md)
