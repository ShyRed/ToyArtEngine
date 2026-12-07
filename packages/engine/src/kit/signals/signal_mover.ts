/**
 * System `kitSignals.movers` (M16 contract §7; tick, before physics, so a `kinematicPosition` body
 * follows the transform it writes): a `signalMover` moves its Entity toward closed + `offset`
 * while its Signal (xor `invert`) is on, else back to closed, at `speedMps`. The closed position
 * is where the Entity was when first seen. It runs on every client for Entities that are not
 * networked (derived state) and only on the Owner for networked ones (`kitSimulatesHere`). A
 * Signal no source drives logs TAE9033 once per name. Allocation-free in steady state.
 *
 * @module
 */

import { defineSystem } from "@toyart/core";
import { kitSimulatesHere } from "../kit_simulates_here.ts";
import { signalsStateOf } from "./signals_resource.ts";
import { signalsRuntimeOf } from "./signals_state.ts";
import { warnIfSignalUndriven } from "./undriven_signal.ts";
import { checkLevel } from "./signal_sources.ts";

/** System `kitSignals.movers`. */
export const signalMoverSystem = defineSystem({
  phase: "tick",
  queries: { movers: { with: ["signalMover", "transform"] } },
  doc:
    "Moves each signalMover toward its open position (closed + offset) while its Signal xor invert is on, else back, at speedMps.",
  run(world, ctx) {
    const signals = signalsStateOf(world);
    const runtime = signalsRuntimeOf(world);
    checkLevel(world, signals, runtime); // before recording closed positions of a new Level
    const movers = ctx.queries.movers.entities;
    if (movers.length === 0) return;
    const dt = ctx.time.fixedDelta;
    for (let i = 0; i < movers.length; i++) {
      const entity = movers[i];
      if (!kitSimulatesHere(world, entity.id)) continue;
      const mover = entity.signalMover;
      const position = entity.transform.position;
      let closed = runtime.closed.get(entity.id);
      if (closed === undefined) {
        closed = { x: position.x, y: position.y, z: position.z };
        runtime.closed.set(entity.id, closed);
      }
      warnIfSignalUndriven(world, entity.id, mover.signal, signals);
      const open = (mover.signal !== "" && signals.get(mover.signal)) !== mover.invert;
      const dx = closed.x + (open ? mover.offset.x : 0) - position.x;
      const dy = closed.y + (open ? mover.offset.y : 0) - position.y;
      const dz = closed.z + (open ? mover.offset.z : 0) - position.z;
      const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (distance === 0) continue;
      const step = mover.speedMps * dt;
      const t = step >= distance ? 1 : step / distance;
      position.x += dx * t;
      position.y += dy * t;
      position.z += dz * t;
    }
  },
});
