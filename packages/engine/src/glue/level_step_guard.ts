/**
 * The headless Level step guard (D10, M04 §6.6, §14.5): `game.step()` ignores Tick holds by design
 * (core §4.6), so while a Level switch holds Ticks for its Assets (`level.phase === "loading"`) the
 * guard throws TAE7305 before the next Tick runs. The Ticks the same `step()` call already ran stay;
 * `game.stepAsync()` awaits `level.ready` and continues.
 *
 * Internal module.
 *
 * @module
 */

import type { Simulation } from "@toyart/core";
import { worldErrors } from "@toyart/world";

/** Install the guard on `simulation`; returns the function that removes it again. */
export function installLevelStepGuard(simulation: Simulation): () => void {
  const level = simulation.world.resource("level");
  simulation.setStepGuard(() => {
    if (level.phase === "loading") {
      throw worldErrors.levelStillLoading({ level: level.pending ?? "?" });
    }
  });
  return () => simulation.setStepGuard(null);
}
