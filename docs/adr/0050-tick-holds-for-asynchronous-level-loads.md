# 0050. Tick holds for asynchronous Level loads

- Status: Accepted
- Date: 2026-11-28

## Context

Since M02, Level switches requested from gameplay run at the next Tick boundary, so a replay that
crosses a portal is identical headless and in a browser. M04 lets `game.loadLevel` and
`level.request` take a Level Asset ID; the Level document and every Asset it depends on must load
first, and loading takes network and decode time that differs between runs and machines. If the
switch happened "at the first Tick boundary after the preload resolves", the switch Tick would depend
on load time and Input Recordings would diverge. Pausing the Game with `pause()` would mix a load
with a player's pause and stop Frames that show the fade.

## Decision

- **Core `TimeControl.hold(reason): () => void`** and `TimeControl.holds: readonly string[]`. A hold
  stops Tick accumulation while Frames keep running and rendering; holds stack (each release function
  ends one hold) and are separate from `pause()`. The last release clears the accumulator, so no
  burst of catch-up Ticks follows. `step()` ignores holds.
- **Level switches by Asset ID hold Ticks** (reason `level:<id>`) from the end of the fade-out until
  the switch, whenever the requested Level is not resolved yet. The switch Tick therefore never
  depends on load time; a test asserts it is equal with a 0 ms and a 300 ms artificial load delay.
- **Headless code awaits instead of holding.** `game.step()` throws TAE7305 before a Tick while a
  Level switch is loading; the new `game.stepAsync(n)` awaits the load and runs exactly `n` Ticks, so
  headless routes that cross portals produce the browser's Tick sequence. The replay helper steps
  through `stepAsync`.
- A resolve that fails (fetch, decode, validation) rejects, releases the hold and keeps the current
  Level. `time.holds` and `level().holds` are visible through automation.

## Consequences

Positive:

- Input Recordings and routes that cross a portal to a document Level replay exactly, headless and in
  browsers, however long loading takes.
- Frames keep running during a load, so fades and loading screens (M05) animate.

Negative:

- Simulation time stands still while a Level loads; anything that must keep simulating during a load
  (networked play, M09) needs its own rule then.
- Headless callers must use `stepAsync` across Level switches by Asset ID; `step()` throws there.
- A resolve that never settles would hold Ticks forever; every resolve path must reject on failure.

## Alternatives considered

- **Switching at the next Tick boundary after the preload resolves, without holding.** The switch
  Tick would depend on load timing.
- **Using `pause()`.** Conflates a load with a player's pause and would need bookkeeping to restore
  the player's state.
- **Preloading every Level at `start()`.** Does not scale to many Levels or to Open World Chunks.
