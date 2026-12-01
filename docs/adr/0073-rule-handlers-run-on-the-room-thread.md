# 0073. Rule Handlers run on the Room thread and fail with codes and keys

- Status: Accepted
- Date: 2026-12-01

## Context

Game Actions (NET-17) reach C# Rule Handlers (SRV-15) that read and write Room and persistent
state: inventory, Edit Layers, Entities, Player data. Rooms change state only on their own tick
loop (ADR 0070). Some handlers need I/O (a lookup, a web call) and must not block the Tick. Clients
show failures in the Player's language (UI-08).

## Decision

- **Handlers run on the Room thread.** The Room calls `IGameActionHandler<TRequest, TResult>`
  while it drains its inbox. While a Room ticks, a Room synchronization context is current, so an
  `await` inside a handler resumes as a Room command in a later Tick, again on the Room thread.
  Handlers never lock and may touch Room state before and after an `await`.
- **Bounded.** A handler that has not completed after `GameActionTimeout` (10 s) answers the client
  with TAE8922; an exception answers TAE8923 and is logged. Neither stops the Room.
- **Results carry codes, not text.** A failure is `GameError(Code, Key, Params)`: a stable code, a
  String Table key and named string parameters. The client localizes the key; text is never
  preformatted on the server.
- **Sanity checks are declared.** Each handler registration may set a cooldown and a rate per
  Player; the Room refuses early with engine codes before the handler runs. Preconditions (distance,
  ownership, item counts) live in the handler, with helpers on the context.
- **Registration through DI**, like every other extension point: `AddGameActionHandler<...>()` on
  `ToyArtEngineBuilder`; one handler per action tag (a duplicate fails at startup).

## Consequences

Positive:

- Rule Handlers are plain C# with no locking; tests drive them through `Room.Tick`.
- Slow handlers delay only their own answer.

Negative:

- A handler's state can change between its start and its continuation after an `await` (other
  commands ran in between); handlers must re-check after awaiting.
- CPU-heavy synchronous work still stalls the Room; handlers must offload it with `Task.Run` and
  await the result.

## Alternatives considered

- **Handlers on the receive task with a Room lock.** Contention and data races with the tick loop.
- **Server-formatted error text.** Breaks localization and leaks wording into C#.
