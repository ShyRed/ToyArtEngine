# M10 Authority, Game Actions and Saves

**Status:** done (on branch `feat/m10-authority-actions-saves`; merge reference added at merge) · **Depends on:** [M07](m07-first-game-template.md), [M09](m09-protocol-and-rooms.md) · **Features:** 19 · [Roadmap](README.md)

## Goal

Complete Distributed Authority and persistence: ownership moves between clients, Entities no Player owns
are simulated by a delegated client, Game Actions reach C# Rule Handlers, and Player and Game World state
survive a server restart. A Game defines its own messages and data tables in its own protocol schema.

## Why now

Rule Handlers and Saves are what make the server more than a relay, and they are the main reason Game
Developers write C# ([ADR 0021](../adr/0021-server-always-present-and-csharp-rule-handlers.md)). Edit Layers start here because Game World persistence (SRV-12) is built on
them; M13 scales them to Open Worlds.

## Scope

| Area         | Feature IDs                                    | Notes                                                                                                                                                         |
| ------------ | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ownership    | NET-09, NET-25, NET-26, NET-27, QA-19          | Ownership Transfer, delegated simulation, owner-routed messages, Player lifecycle, multi-client tests                                                         |
| Relevance    | NET-11, WLD-13                                 | Interest Management and spatial index (needed to pick the nearest Owner for NET-25)                                                                           |
| Game Actions | NET-17, NET-24, SRV-15, SEC-08, AST-17, GPK-08 | Request/response with correlation IDs, Game protocol extensions (tags >= 10000), Rule Handlers, sanity checks, shared data tables, built-in inventory handler |
| Persistence  | SRV-12, SRV-25, PROC-27, WLD-06                | Game World persistence (10 s flush), graceful shutdown, Edit Layers, Saves                                                                                    |
| Room flow    | NET-28, NET-29                                 | Server-driven Level change with ready check (30 s), invite links (`/#join=K7QP`)                                                                              |

## Deliverables

- C# `IGameActionHandler<TRequest, TResult>` API, persistence repositories, Edit Layer storage.
- Game-side `protocol/schema.ts` + `deno task codegen` in the M07 template, emitting
  `client/src/generated/` and `Server/Generated/`.
- Sample in the template: an item table, a pickup Game Action and the built-in inventory.

## Exit criteria

- The template's own schema defines a Game Action; codegen emits TS and C#; a C# Rule Handler rejects an
  invalid request with a stable error code and accepts a valid one (integration test).
- Inventory add/remove/move/stack tests pass through `RoomFixture`-style server tests.
- Two clients request ownership of the same box: the server grants exactly one; the other sees the new Owner
  within 2 ticks (QA-19).
- An NPC is simulated by the lowest-RTT client; when that client disconnects, another client takes over within 1 s.
- Damage sent to an Entity owned by another client is delivered to that Owner via the server.
- After SIGTERM (flush within 10 s) and restart, a Player rejoins at the saved position with the same
  inventory, and an Entity placed through an Edit Layer is still there.
- In a 5 x 5 Chunk test world, a client 3 Chunks away receives no updates for an Entity.
- An invite link joins the Room; a server-driven Level change moves all Players after the ready check.

## Demo

Two tabs in the template Game: pick up and throw a box between Players, collect items into a server-
validated inventory, restart the server and continue where both Players left off.

## Dependencies

M09 (transport, replication, ownership), M07 (template for Game protocol extensions), M06 (SQLite).

## Risks / open questions

- Threading: Rule Handlers run on the Room thread; long work must be async without blocking the tick.
- Flush interval (10 s) is the worst-case data loss on a crash; document it and allow tuning.
- Edit Layer format must already fit Open World needs (M13): sequence numbers and deltas, not snapshots.

## Related ADRs

[0008](../adr/0008-distributed-authority-multiplayer.md), [0021](../adr/0021-server-always-present-and-csharp-rule-handlers.md),
[0010](../adr/0010-schema-first-messagepack-protocol.md), [0011](../adr/0011-sqlite-with-handwritten-repositories.md),
[0020](../adr/0020-multiplayer-scale-and-tick-model.md)
