# M13 Open World

**Status:** planned · **Depends on:** [M10](m10-authority-actions-saves.md), [M12](m12-critical-generators.md) · **Features:** 28 · [Roadmap](README.md)

## Goal

A shared, persistent Open World that Players can cross for 1,000 km: Chunks stream in distance rings,
the Floating Origin recenters without visible pops, Edit Layers persist every change, and each client
receives only the Entities near its Player.

## Why now

Every building block exists: Chunk Keys and single-Chunk Levels (M04), Edit Layers and Interest
Management (M10), Critical Data delivery (M12) and Cosmetic Generators in workers (M11). This milestone
scales them up and adds the large-coordinate handling that only Open Worlds trigger.

## Scope

| Area                  | Feature IDs                                             | Notes                                                                                                                                               |
| --------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Streaming             | WLD-09, WLD-10, WLD-11, WLD-17, WLD-18, AST-11, PERF-10 | Rings simulate 1 / render 3 / low-detail 6 Chunks with hysteresis, Chunk LOD, Chunk composition, stall handling, bounds, bundles, 2 ms/frame budget |
| Large coordinates     | WLD-07, REN-07, PHY-16, PROC-18, QA-18                  | Recenter at 1 km; render, physics and procedural shading shift in one step; 20 km and 1,000 km tests                                                |
| Rendering and physics | REN-17, REN-19, PHY-24                                  | Stylized water, mesh LOD, per-Chunk collider streaming                                                                                              |
| Persistence           | PROC-31, PROC-32, SRV-07, SRV-32, SRV-35                | Edit ordering and compaction (every 256 edits), Generator version pinning, Open World host, content revisions, Chunk activation/eviction (120 s)    |
| Networking            | NET-07, NET-16, NET-19, NET-23, SEC-17, SEC-18          | Open World connections, configurable limits (default 64), bandwidth control, Chunk requests with limits, edit permissions and quotas (10 edits/s)   |
| Editor                | EDT-10, EDT-21                                          | Terrain sculpt/paint as Edit Layer deltas, Open World map view                                                                                      |

## Deliverables

- `packages/world` streaming rings, Floating Origin and Chunk lifecycle; Open World host in the server.
- Sample Open World in the sandbox (terrain + village Recipes) and an `openworld` sample Game World in the template.
- QA-18 Playwright suite and a headless multi-client relevance test.

## Exit criteria

- QA-18: an automated Player moved 20 km and 1,000 km from the origin recenters at 1 km, physics stays
  stable, screenshot diffs show no render jitter, and Chunk Keys and replicated positions are correct.
- Flying at 50 m/s for 5 minutes never exceeds 2 ms per frame of main-thread Chunk activation; cosmetic
  generation stays <= 8 ms per Chunk in a worker; a stalled Chunk shows WLD-17 handling, never a fall-through.
- A Kit Piece placed by one Player appears for a second Player within 2 ticks, survives a server restart,
  and a client resyncs from its last edit sequence number after reconnecting; 256 edits trigger compaction.
- A terrain sculpt survives a Generator version upgrade; a version bump alone never changes existing Chunks.
- A Chunk without Players is evicted after 120 s and reactivates identically (World dump comparison).
- 8 headless clients spread across the world each receive only nearby Entities; average downstream
  <= 16 KB/s per client.
- A Chunk request outside the ring radius + 1 is refused; an 11th edit within one second is rate limited.

## Demo

Two Players start together, one flies 5 km away while both keep building; the map view shows Chunk
states and Edit Layer counts; teleport 1,000 km and keep playing without visual artefacts.

## Dependencies

M12 (Critical Data, terrain), M10 (Edit Layers, Interest Management, persistence), M11 (workers, scatter).

## Risks / open questions

- float32 precision on the GPU beyond 10 km: all render paths must use origin-relative positions.
- SQLite write volume with 64 Players editing; batch writes per flush.
- Rapier collider add/remove cost when crossing Chunk borders; budget per frame.
- Mobile memory with render ring 3; may need a smaller `low` ring default (decide in M18).

## Related ADRs

[0015](../adr/0015-float64-positions-and-floating-origin.md), [0016](../adr/0016-chunk-grid-streaming.md),
[0017](../adr/0017-critical-server-cosmetic-client-generation.md), [0020](../adr/0020-multiplayer-scale-and-tick-model.md),
[0011](../adr/0011-sqlite-with-handwritten-repositories.md)
