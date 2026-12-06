# 0108. World Transformation Events start on the server clock; late joiners skip to the end state

- Status: Accepted
- Date: 2026-12-06

## Context

STY-06 asks for authored, staged changes of a Game World's look and state (style blend, music
layers, VFX, stingers, state changes) as one asset, synchronized to all clients. The M16 exit
criterion requires that every client starts the change within one server Tick. Clients share a
server clock (M09) but frames and latency differ, and Players may join after a transformation.

## Decision

- A transformation is a `worldTransformation` Data Document (Asset type `worldTransformation`):
  timed stages of style transitions, music changes, SFX, particle bursts, Signals and Component
  patches on non-networked Level Entities, plus the world Flag (ADR 0104) that records it.
- Online it is started only by the server (`IGameRoom.Transformations.Start(id)`, usually from a
  Rule Handler). The server sets the Flag and sends `WorldTransformationStarted { id, serverTick,
  startTimeMs }` to every member in that Tick. Each client plays the stages relative to
  `startTimeMs` on the shared clock and applies stages already due at once.
- A member joining while it runs gets the same event; a member joining afterwards sees the Flag in
  its first Flags sync and applies the final state instantly, without SFX or particles.
- Offline the client plays it locally and sets the Flag itself.

## Consequences

Positive:

- All clients see the same stage at the same server time; joiners never see a half-transformed
  world.
- Transformations need no per-stage network traffic.

Negative:

- Presentation stages of a client with a stalled page catch up in a burst.
- Reversal and material swaps beyond Component patches are not covered (deferred).

## Alternatives considered

- **Replicating each stage as it happens.** More messages, and late joins still need handling.
- **Client-triggered transformations.** A Game exposes them through its own Game Action, which the
  server validates.
