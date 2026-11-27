# 0025. System context, phases and deferred structural changes

- Status: Accepted
- Date: 2026-11-27
- Supersedes: the `(world, time) => void` System signature in [0005](0005-in-house-data-first-ecs.md) (everything else in 0005 stands)

## Context

ADR 0005 sketched Systems as `(world, time) => void`. Implementing M01 showed what that signature
leaves open: which delta a System should integrate (fixed Tick or Frame), how a System finds its
Entities without allocating, how events reach exactly the Systems that need them, what happens when a
System spawns or despawns while another System iterates, and how tests, automation and AI agents step
the simulation deterministically. Each of these, decided ad hoc per package, would make the
simulation non-deterministic or allocation-heavy.

## Decision

- **Signature.** A System is `(world, ctx) => void`. A bare function runs in `tick`;
  `defineSystem({ phase, queries, reads, after, before, labels, run })` declares the rest.
- **Phases.** `input, preTick, tick, postTick, preRender, render, postRender`. The three Tick phases
  run 0 to `maxCatchUpTicks` (default 5) times per Frame at the fixed Tick rate (default 60 Hz); the
  others run once per Frame. Ordering inside a phase comes from `after`/`before` references (full
  System names, labels such as `physics`, or short names in the same Plugin) and Kahn's algorithm
  with registration order as the tie-break. `describeSchedule()` prints the result as a fixed table.
- **Phase-typed time.** `ctx.time` is `TickTime` (no `alpha`) in Tick phases and `FrameTime` in frame
  phases; `ctx.dt` is always the right delta for the phase. Tick Systems never read wall clocks or
  `Math.random` (a lint rule flags it); `ctx.random` is a per-System seeded stream.
- **Declared queries.** `queries: { movers: { with: ["transform", "mover"] } }` resolves once to
  `ctx.queries.movers`, a cached Query whose iteration never allocates.
- **One structural-change rule.** Inside a phase, `spawn`/`despawn`/`add`/`remove` change nothing the
  World reports (query membership, `has`, `get`, `isAlive`, Entity keys) until the phase-end flush.
  Outside a phase they apply immediately. Field writes are never deferred. The scheduler flushes after
  every phase run; hooks run in FIFO command order; more than 16 hook rounds throws `TAE1007`.
- **Event delivery.** Events are registered with a payload schema. Each System that lists an event in
  `reads` gets its own cursor at schedule resolution, so it sees every event exactly once, however many
  Ticks a Frame runs (0 to 5) and while paused. Unread backlogs are capped (`maxEventBacklog`).
- **Stepping contract.** `step(n)` is synchronous and identical for `Simulation`, headless and browser
  Games and `window.__toyart`: it runs `input` once, exactly `n` Ticks, then the frame phases once with
  `alpha = 1`. It works paused, at time scale 0 and before `start()`.

## Consequences

- Positive: the same Seed, Plugins, Level and injected input give bit-identical state after any
  number of Ticks, headless and in browsers; tests and agents step exactly; hot paths do not allocate.
- Positive: the deferred rule makes iteration safe without per-System copies, and the editor (M08),
  physics (M02) and networking (M09) plug into labels and the same flush points.
- Negative: a pending Entity is visible to the System that spawned it but not to queries until the
  flush, which surprises people used to immediate ECS mutation; the contract documents it per call.
- Negative: more concepts (phases, labels, declared reads) than a bare function list.

## Alternatives considered

- **Immediate structural changes with iteration copies.** Simple mental model, but allocates on every
  iteration and makes results depend on System order in subtle ways.
- **Global event queues cleared each Frame.** Events emitted in a Tick get lost or duplicated when a
  Frame runs 0 or several Ticks.
- **A single `update(dt)` phase.** Mixes fixed-step simulation and display-rate rendering, which breaks
  determinism and interpolation.
