# 0118. Device loss recovery recreates the renderer and rebuilds render state from Components

- Status: Accepted
- Date: 2026-12-07

## Context

A WebGPU device or a WebGL context can be lost at any time: a driver reset, a GPU process crash,
memory pressure on a phone, or a laptop switching GPUs. Before M18 the engine only logged TAE2006
and stopped drawing, so the Player had to reload, which loses unsaved state and the Room seat.
REN-29 asks for recovery by recreating GPU resources from Components and assets. ADR 0005 makes
three.js objects derived state, so the World already holds everything needed to draw again.

## Decision

- **Detect:** WebGPU `device.lost` with any reason except `"destroyed"` (or a loss the engine
  simulated), WebGL `webglcontextlost` (with `preventDefault`). Render stops drawing at once;
  Ticks, input, UI, audio and the Room connection go on.
- **Recreate, do not patch:** a lazily loaded recovery chunk disposes what remains of the old
  backend, creates a new renderer with the same preference (WebGL2 waits for
  `webglcontextrestored`, then uses a replacement canvas after 2 s), runs the Quality warm-up and
  lets the normal sync path rebuild every Entity's render objects from Components.
- **Assets keep their CPU data** (KTX2 mip arrays, geometry attributes, open image bitmaps) and
  upload again; an Asset whose data is gone is reloaded through the registry.
- **Limits:** more than three losses in 60 s, or a failed recovery, stop drawing for good and
  show the error Screen with a Reload button (TAE2019, TAE2018).
- **Testable:** `__toyart.loseDevice()` simulates a loss on both backends.

## Consequences

Positive:

- A loss costs a short pause instead of the session; nothing in the World changes.
- One code path (sync from Components, warm-up) serves Level load, Quality switches and recovery.

Negative:

- Keeping CPU copies of textures and geometry costs memory that a renderer could otherwise free
  after upload (within PERF-02 on the reference phone with mip skipping).
- Recovery recompiles every pipeline: a pause of a few hundred milliseconds or more on phones.

## Alternatives considered

- **Reload the page.** Simple, but it loses state and the Room seat.
- **Re-create only the lost GPU objects in place.** three.js has no supported API to rebind
  existing objects to a new device; a partial patch would be fragile across three versions.
