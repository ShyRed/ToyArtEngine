# 0131. Every async engine queue registers as a Work Queue; tests settle on all of them

- Status: Accepted
- Date: 2026-12-10

## Context

Tests and tools that measure a page need the engine to be done with its own work. Until M24 each
of them waited on what its author knew about:

- `state().ready`, `openWorld.whenSettled()` and `generation.whenIdle()`.
- Fixed waits such as `waitForTimeout(500)` and a 3 s settle for plain pages.

M21 added asynchronous work these signals cannot see:

- Impostor atlases.
- Grass heights filled one row per Frame.
- Generation Cache writes.
- Texture Bakes deferred until after the first playable Frame.

The first `main` run after M21 failed the PERF-02 soak twice. Its browser heap reference was taken
while that work was still running (321 MB), and the run then counted 90 MB of growth. On the
pull request the same reference happened to land after the work and passed.

## Decision

- **Work Queues.** Every asynchronous unit of engine work belongs to a named **Work Queue**.
  - Each queue has a synchronous `pending()`, a monotonic `completed()` and `whenIdle()`.
  - Queues are registered in the Game's **Work Queue Registry** (`game.work`) by the code that
    owns the work.
  - A Plugin of a Game registers its own queues the same way.
- **One settle signal.** `game.work.settle()` (`__toyart.settle()`) resolves when no queue is
  pending for two worked Frames in a row.
  - It resolves with a Settle Report: which queues it waited for, and what was still pending at a
    timeout.
  - It never rejects on a timeout.
- **Measurements check for late work.** A measurement settles, snapshots `pendingWork()`, measures,
  and snapshots again. A changed `completed` count fails with the queue's name (TAE9052).
- **Consumers.** Visual captures, the Art Review sheet, frame-budget samples, the soak heap
  reference and `probe:fps` use the settle signal instead of their own waits.
- **`generation.whenIdle()` stays.** It becomes a settle over the generation queues.

## Consequences

Positive:

- A queue added later is covered without touching a test.
- A capture that measured an unfinished scene fails by name instead of drifting.
- The soak's heap reference is taken after the work is done, not at a deadline.

Negative:

- Every new asynchronous subsystem must register a queue. Forgetting to is a silent gap; reviews
  check for it (contract invariant I1).
- Settling drains deferred Texture Bakes, Impostors and Grass heights at once, so a settled page is
  not the paced state a Player sees in the first seconds. That pacing is measured separately (M23).

## Alternatives considered

- **More per-subsystem `whenIdle` calls in each test.** This is what failed: every test has to know
  every queue.
- **Wait a fixed time after `ready`.** It is either too short on a slow runner or wastes minutes on
  every run.
- **A long-task or network-idle heuristic.** It cannot see worker jobs or IndexedDB writes, and it
  is timing again (ADR 0130).
